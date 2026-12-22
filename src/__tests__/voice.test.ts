jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined) },
}));
jest.mock('expo-audio', () => ({ createAudioPlayer: jest.fn() }));
jest.mock('../services/chat', () => ({ markOpened: jest.fn(async () => undefined) }));
jest.mock('../services/mediaFiles', () => ({
  original: jest.fn(async (p: string) => 'file://' + p),
  peekOriginal: jest.fn(() => null),
  streamUrl: jest.fn(async (p: string) => 'https://x/' + p),
}));
import { createAudioPlayer } from 'expo-audio';
import { markOpened } from '../services/chat';
import { clock } from '../services/clock';
import { original, streamUrl } from '../services/mediaFiles';
import * as V from '../services/voicePlayer';
import { changeVoice, isNew, parseVoice, voiceReady, voiceSettings } from '../services/voiceSettings';
import { BARS, dragAction, encodeWave, level, parseWave, waveLevels, wavePath } from '../services/voiceWave';
import type { ChatMessage } from '../types/chat';

type Fake = ReturnType<typeof fake>;
const made: Fake[] = [];
function fake() {
  let cb: (s: object) => void = () => undefined;
  const p = {
    playing: false,
    currentStatus: { playbackState: 'ready' },
    addListener: (_: string, f: typeof cb) => ((cb = f), { remove: () => (cb = () => undefined) }),
    play: jest.fn(() => void (p.playing = true)),
    pause: jest.fn(() => void (p.playing = false)),
    seekTo: jest.fn(async () => undefined),
    setPlaybackRate: jest.fn(),
    remove: jest.fn(),
    release: jest.fn(),
    say: (s: object) => cb({ playbackState: 'ready', playing: p.playing, currentTime: 0, duration: 10, ...s }),
  };
  return p;
}
const flush = async () => {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
};
const track = (id: string, extra = {}): V.VoiceTrack => ({ id, path: id + '.m4a', duration: 10, receivedId: 'srv-' + id, ...extra });
const alive = () => made.filter((p) => !p.release.mock.calls.length).length;
const last = () => made[made.length - 1];

beforeAll(() => voiceReady);
beforeEach(() => {
  jest.useFakeTimers();
  V.stopVoice();
  V.setFollowing(null);
  changeVoice({ auto: false, rate: 1 });
  made.length = 0;
  jest.clearAllMocks();
  (createAudioPlayer as jest.Mock).mockImplementation(() => (made.push(fake()), last()));
});
afterEach(() => jest.useRealTimers());

describe('ondas y gesto', () => {
  test('cualquier duración cabe en 40 niveles válidos', () => {
    expect(encodeWave([])).toBeUndefined();
    for (const n of [1, 7, 40, 3000]) {
      const w = encodeWave(Array.from({ length: n }, (_, i) => (i % 10) / 10))!;
      expect(parseWave(w)).toBe(w);
    }
    expect(encodeWave([0, 0])).toBe('0'.repeat(BARS));
    expect(level(-160)).toBe(0);
    expect(level(undefined)).toBe(0);
    expect(level(0)).toBe(1);
  });
  test('ignora ondas con forma inesperada', () => {
    for (const bad of [null, 5, '', 'f'.repeat(39), 'z'.repeat(40), 'f'.repeat(4000)]) expect(parseWave(bad)).toBeUndefined();
    expect(waveLevels()).toHaveLength(BARS);
    expect(wavePath(waveLevels(), 100, 30).match(/M/g)).toHaveLength(BARS);
    expect(wavePath(waveLevels('f'.repeat(BARS)), 100, 30)).not.toMatch(/NaN/);
  });
  test('izquierda cancela, arriba bloquea y lo demás no hace nada', () => {
    expect([dragAction(-95, -10), dragAction(-10, -75), dragAction(-40, -40), dragAction(200, 200), dragAction(-95, -120)]).toEqual([
      'cancel', 'lock', null, null, 'lock',
    ]);
  });
  test('reloj', () => expect([clock(0), clock(65.9), clock(-1), clock(NaN)]).toEqual(['0:00', '1:05', '0:00', '0:00']));
});

test('preferencias dañadas usan valores seguros y lo antiguo no se marca como nuevo', () => {
  expect(parseVoice('{mal', 5)).toEqual({ rate: 1, auto: false, since: 5, heard: [] });
  expect(parseVoice('{"rate":9,"auto":1,"heard":[1,"a"]}', 5)).toEqual({ rate: 1, auto: false, since: 5, heard: ['a'] });
  expect(parseVoice('{"rate":1.5,"auto":true,"since":2}', 5)).toMatchObject({ rate: 1.5, auto: true, since: 2 });
  expect(isNew('viejo', voiceSettings().since - 1)).toBe(false);
  expect(isNew('reciente', voiceSettings().since + 1)).toBe(true);
});

describe('reproductor', () => {
  test('solo existe uno a la vez y se descarga al tocar', async () => {
    expect(original).not.toHaveBeenCalled();
    V.toggleVoice(track('a'));
    await flush();
    V.toggleVoice(track('b'));
    await flush();
    expect(made).toHaveLength(2);
    expect(alive()).toBe(1);
    expect(V.currentVoice()?.id).toBe('b');
  });
  test('si se cambia de audio durante la descarga, el primero no suena', async () => {
    let done!: (v: string) => void;
    (original as jest.Mock).mockImplementationOnce(() => new Promise((r) => (done = r)));
    V.toggleVoice(track('a'));
    V.toggleVoice(track('b'));
    await flush();
    done('file://a');
    await flush();
    expect(made).toHaveLength(1);
  });
  test('un audio temporal no pasa por la caché', async () => {
    V.toggleVoice(track('t', { temporary: true }));
    await flush();
    expect(streamUrl).toHaveBeenCalledWith('t.m4a', true);
    expect(original).not.toHaveBeenCalled();
  });
  test('registra la reproducción una vez, cuando suena de verdad', async () => {
    V.toggleVoice(track('h'));
    await flush();
    expect(markOpened).not.toHaveBeenCalled();
    last().say({});
    last().say({ currentTime: 1 });
    expect((markOpened as jest.Mock).mock.calls).toEqual([['srv-h']]);
    expect(voiceSettings().heard).toContain('srv-h');
  });
  test('una llamada lo libera; al volver sigue donde iba y solo si lo tocas', async () => {
    V.toggleVoice(track('a'));
    await flush();
    last().say({ currentTime: 4 });
    last().playing = false;
    last().say({ currentTime: 4 });
    expect(alive()).toBe(1);
    jest.advanceTimersByTime(400);
    expect(alive()).toBe(0);
    V.toggleVoice(track('a'));
    await flush();
    expect(last().seekTo).toHaveBeenCalledWith(4);
    expect(alive()).toBe(1);
  });
  test('una parada breve al buscar no cuenta como llamada', async () => {
    V.toggleVoice(track('a'));
    await flush();
    last().say({ currentTime: 1 });
    last().playing = false;
    last().say({});
    last().playing = true;
    last().say({ currentTime: 6 });
    jest.advanceTimersByTime(1000);
    expect(alive()).toBe(1);
  });
  test('en pausa se libera a los 30 segundos', async () => {
    V.toggleVoice(track('a'));
    await flush();
    last().say({});
    V.toggleVoice(track('a'));
    jest.advanceTimersByTime(29_000);
    expect(alive()).toBe(1);
    jest.advanceTimersByTime(2_000);
    expect(alive()).toBe(0);
    expect(V.currentVoice()?.id).toBe('a');
  });
  test('ir a un punto sin haber empezado, y nunca pasado el final', async () => {
    V.seekVoice(track('a'), 0.5);
    await flush();
    expect(last().seekTo).toHaveBeenCalledWith(5);
    last().say({ currentTime: 5 });
    V.seekVoice(track('a'), 5);
    expect(last().seekTo).toHaveBeenLastCalledWith(9.7);
  });
  test('la velocidad cambia al momento y se recuerda', async () => {
    V.toggleVoice(track('a'));
    await flush();
    V.nextRate();
    expect(last().setPlaybackRate).toHaveBeenLastCalledWith(1.5);
    V.toggleVoice(track('b'));
    await flush();
    expect(last().setPlaybackRate).toHaveBeenLastCalledWith(1.5);
    V.nextRate();
    V.nextRate();
    expect(voiceSettings().rate).toBe(1);
  });
  test('el siguiente suena solo si está activado', async () => {
    V.setFollowing(() => track('b'));
    const end = async () => {
      V.toggleVoice(track('a'));
      await flush();
      last().say({});
      last().say({ playbackState: 'ended', playing: false });
      await flush();
    };
    await end();
    expect(V.currentVoice()).toBeNull();
    expect(alive()).toBe(0);
    changeVoice({ auto: true });
    await end();
    expect(V.currentVoice()?.id).toBe('b');
    expect(alive()).toBe(1);
  });
  test('si no se puede descargar, muestra el error y no deja nada abierto', async () => {
    (original as jest.Mock).mockRejectedValueOnce(new Error('red'));
    V.toggleVoice(track('a'));
    await flush();
    expect(alive()).toBe(0);
    V.toggleVoice(track('a'));
    await flush();
    expect(alive()).toBe(1);
  });
});

test('solo sigue con el mensaje inmediato, y nunca con uno de una sola apertura', () => {
  const m = (clientId: string, type: string, extra = {}) =>
    ({ id: 's' + clientId, clientId, type, senderId: 'ella', media: { type, path: clientId }, ...extra }) as unknown as ChatMessage;
  const list = [m('5', 'voice'), m('4', 'text'), m('3', 'voice', { media: { path: '3', once: true } }), m('2', 'voice'), m('1', 'voice')];
  expect(V.followingVoice(list, '1', 'yo')).toMatchObject({ id: '2', receivedId: 's2' });
  for (const id of ['2', '3', '4', '5', 'x']) {
    const next = V.followingVoice(list, id, 'yo');
    expect(next?.id).toBe(id === '4' ? '5' : undefined);
  }
});
