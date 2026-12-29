/** El motor completo con una emisora y un reproductor inventados */
const mockApp = { state: 'active', change: (_: string) => undefined as void };
jest.mock('react-native', () => ({
  AppState: {
    get currentState() { return mockApp.state; },
    addEventListener: (_: string, f: (s: string) => void) => { mockApp.change = f; return { remove: () => undefined }; },
  },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: async () => null, setItem: async () => undefined }));
jest.mock('../config/emisora', () => ({ EMISORA: { url: 'https://emisora.test' } }));
jest.mock('../services/network', () => ({ onBackOnline: () => () => undefined }));
const mockSession = { token: 'sesion' as string | undefined };
jest.mock('../services/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: mockSession.token ? { access_token: mockSession.token } : null } }) } },
}));
const mockFiles = { local: new Set<string>(), asked: [] as string[] };
jest.mock('../services/musicFiles', () => ({
  localSong: (id: string) => (mockFiles.local.has(id) ? 'file:///' + id : null),
  fetchSong: async (id: string) => void mockFiles.asked.push(id),
  clearSongs: async () => undefined,
}));
const mockAudio = { modes: [] as any[], players: [] as any[] };
jest.mock('expo-audio', () => ({
  setAudioModeAsync: async (m: unknown) => void mockAudio.modes.push(m),
  createAudioPlayer: () => {
    let base = 0;
    let since = 0;
    const p: any = {
      playing: false, uri: null, rate: 1, seeks: [] as number[], removed: false, listener: null, plays: 0, pauses: 0, lock: null,
      get currentTime() { return base + (p.playing ? ((Date.now() - since) / 1000) * p.rate : 0); },
      hold() { base = p.currentTime; since = Date.now(); },
      get currentStatus() { return { playbackState: p.uri ? 'ready' : 'idle', playing: p.playing, currentTime: p.currentTime, duration: 100 }; },
      addListener: (_: string, f: unknown) => ((p.listener = f), { remove: () => (p.listener = null) }),
      setActiveForLockScreen: (on: boolean) => (p.lock = on), updateLockScreenMetadata: (m: unknown) => (p.meta = m),
      play() { p.hold(); p.playing = true; p.plays += 1; },
      pause() { p.hold(); p.playing = false; p.pauses += 1; },
      replace(s: { uri: string }) { p.uri = s.uri; base = 0; since = Date.now(); },
      seekTo: async (to: number) => { p.seeks.push(to); base = to; since = Date.now(); },
      setPlaybackRate(r: number) { p.hold(); p.rate = r; },
      remove: () => (p.removed = true), release: () => undefined,
      tick: (extra = {}) => p.listener?.({ ...p.currentStatus, ...extra }),
    };
    mockAudio.players.push(p);
    return p;
  },
}));

class FakeSocket {
  static OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: any[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number }) => void;
  closed = false;
  constructor(public url: string) { FakeSocket.all.push(this); }
  send(s: string) { this.sent.push(JSON.parse(s)); }
  close() { this.closed = true; this.readyState = 3; }
  open() { this.readyState = 1; this.onopen?.(); }
  get(o: object) { this.onmessage?.({ data: JSON.stringify(o) }); }
  end(code: number) { this.readyState = 3; this.onclose?.({ code }); }
  orders() { return this.sent.filter((m) => m.t !== 'ping' && m.t !== 'hello'); }
}
(globalThis as any).WebSocket = FakeSocket;
(globalThis as any).fetch = jest.fn(async () => ({ ok: true, json: async () => ({ rev: 'r1', songs: [{ id: 'a', title: 'A', seconds: 100 }] }) }));

import { audioBusy } from '../services/audioMode';
import { clearMusic, joinMusic, leaveMusic, musicOrder, musicState, viewMusic } from '../services/music';

const flush = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };
const go = async (ms: number) => { jest.advanceTimersByTime(ms); await flush(); };
const sock = () => FakeSocket.all[FakeSocket.all.length - 1];
const player = () => mockAudio.players[mockAudio.players.length - 1];
const AHEAD = 7_000; // el reloj de la emisora va 7 s adelantado
const item = (id: string, q: number) => ({ id, q, by: 'ella', title: id.toUpperCase(), artist: '', album: '', seconds: 100 });
const room = (o: object, why = 'change') => ({
  t: 'room', why, s: Date.now() + AHEAD, listening: ['yo'],
  room: { current: item('a', 1), playing: false, pos: 0, at: Date.now() + AHEAD, queue: [], loading: false, ...o },
});
const pongs = () => sock().sent.filter((m) => m.t === 'ping').forEach((m) => sock().get({ t: 'pong', c: m.c, s: m.c + AHEAD }));
async function enter() {
  await flush();
  sock().open();
  sock().get({ t: 'welcome', key: 'llave', uid: 'yo', rev: 'r1' });
  pongs();
  await flush();
}

let close: () => void;
beforeEach(async () => {
  jest.useFakeTimers({ now: 1_000_000 });
  FakeSocket.all = [];
  mockAudio.players = [];
  mockAudio.modes = [];
  mockFiles.local.clear();
  mockFiles.asked = [];
  mockApp.state = 'active';
  mockSession.token = 'sesion';
  close = viewMusic();
  await enter();
});
afterEach(async () => {
  close();
  await clearMusic();
  jest.useRealTimers();
});

test('entra con la sesión, y la sala abierta sin escuchar no suena', async () => {
  expect(sock().url).toBe('wss://emisora.test/sala');
  expect(sock().sent[0]).toMatchObject({ t: 'hello', token: 'sesion', listening: false });
  sock().get(room({ playing: true }));
  expect(musicState().room?.current?.title).toBe('A');
  expect(musicState().songs).toHaveLength(1);
  expect(mockAudio.players).toHaveLength(0);
  close();
  await flush();
  expect(sock().closed).toBe(true);
  close = viewMusic();
});

test('empieza a la hora indicada y en el punto exacto', async () => {
  sock().get(room({}));
  await joinMusic();
  expect(mockAudio.modes.at(-1)).toMatchObject({ shouldPlayInBackground: true });
  expect(player().lock).toBe(true);
  sock().get(room({ playing: true, pos: 30, at: Date.now() + AHEAD + 900, queue: [item('b', 2)] }));
  expect(player().uri).toBe('https://emisora.test/audio/a?k=llave');
  expect(player().playing).toBe(false);
  expect(player().seeks.at(-1)).toBe(30);
  expect(mockFiles.asked).toContain('b');
  await go(900);
  expect(player().playing).toBe(true);
  expect(player().currentTime).toBeCloseTo(30, 0);
});

test('con la pantalla apagada arranca con el aviso de la emisora', async () => {
  await joinMusic();
  const at = Date.now() + AHEAD + 900;
  sock().get(room({ playing: true, at }));
  expect(player().playing).toBe(false);
  mockApp.state = 'background';
  jest.setSystemTime(Date.now() + 850); // sin correr temporizadores
  sock().get({ ...room({ playing: true, at }, 'start') });
  expect(player().playing).toBe(true);
  // Aprende cuánto tardó y se lo dice a la emisora
  jest.setSystemTime(Date.now() + 700);
  player().tick();
  const { ms } = sock().orders().find((m) => m.t === 'lag');
  expect(ms).toBeLessThan(250);
});

test('si se perdió el aviso, arranca con el siguiente mensaje y no lo toma como pausa', async () => {
  await joinMusic();
  sock().get(room({ playing: true, at: Date.now() + AHEAD + 900 }));
  mockApp.state = 'background';
  jest.setSystemTime(Date.now() + 9_000);
  sock().get({ t: 'beat', s: 0 });
  expect(player().playing).toBe(true);
  expect(player().currentTime).toBeCloseTo(8.1, 0);
  expect(sock().orders().filter((m) => m.t === 'pause')).toHaveLength(0);
});

test('usa la copia descargada en la siguiente canción', async () => {
  await joinMusic();
  mockFiles.local.add('b');
  sock().get(room({ current: item('b', 2), playing: true }));
  expect(player().uri).toBe('file:///b');
  expect(player().meta.title).toBe('B');
});

test('corrige la diferencia sin saltos y salta si es grande', async () => {
  await joinMusic();
  sock().get(room({ playing: true, pos: 10 }));
  await go(2_000);
  const p = player();
  const seeks = p.seeks.length;
  await p.seekTo(p.currentTime - 0.2);
  p.seeks.length = seeks;
  p.tick();
  expect(p.rate).toBeGreaterThan(1);
  expect(p.seeks).toHaveLength(seeks);
  for (let i = 0; i < 40; i += 1) { await go(250); p.tick(); }
  expect(p.rate).toBe(1);
  expect(Math.abs(p.currentTime - (10 + 12))).toBeLessThan(0.05);
  p.seekTo(p.currentTime - 1.5);
  p.seeks.length = 0;
  p.tick();
  expect(p.seeks).toHaveLength(1);
});

test('pausar desde la notificación pausa a los dos; una pausa de la sala no se devuelve', async () => {
  await joinMusic();
  sock().get(room({ playing: true }));
  await go(4_000);
  player().pause();
  player().tick();
  expect(sock().orders().filter((m) => m.t === 'pause')).toHaveLength(1);
  sock().get(room({ playing: false, pos: 4 }));
  await go(3_000);
  player().tick();
  expect(sock().orders().filter((m) => m.t === 'pause' || m.t === 'play')).toHaveLength(1);
  player().play();
  player().tick();
  expect(sock().orders().filter((m) => m.t === 'play')).toHaveLength(1);
});

test('un atasco de red no pausa a nadie', async () => {
  await joinMusic();
  sock().get(room({ playing: true }));
  await go(4_000);
  player().playing = false;
  player().listener({ ...player().currentStatus, playbackState: 'buffering', playing: false });
  expect(sock().orders().filter((m) => m.t === 'pause')).toHaveLength(0);
});

test('mover la barra de la notificación mueve a los dos', async () => {
  await joinMusic();
  sock().get(room({ playing: true }));
  await go(4_000);
  player().tick();
  await go(250);
  void player().seekTo(60);
  player().tick();
  expect(sock().orders().filter((m) => m.t === 'seek')[0].pos).toBeCloseTo(60, 0);
});

test('una nota de voz detiene la música solo aquí y luego se reincorpora', async () => {
  await joinMusic();
  sock().get(room({ playing: true }));
  await go(4_000);
  audioBusy('voz', true);
  expect(player().playing).toBe(false);
  expect(musicState().held).toBe(true);
  player().tick();
  await go(6_000);
  audioBusy('voz', false);
  expect(player().playing).toBe(true);
  expect(player().currentTime).toBeCloseTo(10, 0);
  expect(sock().orders().filter((m) => m.t !== 'listen')).toHaveLength(0);
});

test('si se corta, sigue sonando y vuelve con su llave desde los avisos del reproductor', async () => {
  await joinMusic();
  sock().get(room({ playing: true }));
  await go(4_000);
  const before = FakeSocket.all.length;
  mockApp.state = 'background';
  sock().end(1006);
  expect(musicState().link).toBe('lost');
  expect(player().playing).toBe(true);
  jest.setSystemTime(Date.now() + 5_000);
  player().tick();
  await flush();
  expect(FakeSocket.all.length).toBe(before + 1);
  sock().open();
  expect(sock().sent[0]).toMatchObject({ t: 'hello', key: 'llave', listening: true });
});

test('pausa hecha sin conexión: se envía al volver', async () => {
  await joinMusic();
  sock().get(room({ playing: true }));
  await go(4_000);
  sock().end(1006);
  player().pause();
  player().tick();
  await go(2_000);
  await enter();
  expect(sock().orders().some((m) => m.t === 'pause')).toBe(true);
});

test('llave vencida: entra otra vez con la sesión; pareja desconocida: no insiste', async () => {
  sock().end(4401);
  await flush();
  sock().open();
  expect(sock().sent[0].token).toBe('sesion');
  sock().end(4403);
  expect(musicState().link).toBe('denied');
  const n = FakeSocket.all.length;
  await go(60_000);
  expect(FakeSocket.all.length).toBe(n);
});

test('conexión muda: se da por perdida', async () => {
  const n = FakeSocket.all.length;
  await go(60_000);
  await go(5_000);
  expect(FakeSocket.all.length).toBeGreaterThan(n);
});

test('una orden une a este teléfono; dejar de escuchar libera todo sin pausar al otro', async () => {
  expect(await musicOrder({ t: 'now', id: 'a' })).toBe(true);
  expect(sock().orders()).toEqual([{ t: 'listen', on: true }, { t: 'now', id: 'a' }]);
  const p = player();
  leaveMusic();
  expect(p.removed).toBe(true);
  expect(p.lock).toBe(false);
  expect(sock().orders().at(-1)).toEqual({ t: 'listen', on: false });
  await flush();
  expect(mockAudio.modes.at(-1).shouldPlayInBackground).toBeFalsy();
});

test('sin conexión una orden avisa que no salió', async () => {
  sock().end(1006);
  expect(await musicOrder({ t: 'next' })).toBe(false);
  expect(musicState().joined).toBe(false);
});
