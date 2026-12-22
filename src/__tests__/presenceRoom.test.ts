jest.mock('../services/supabase', () => ({ supabase: { channel: jest.fn(), removeChannel: jest.fn(async () => 'ok') } }));
import { joinChatRoom } from '../services/chat';
import { limiter } from '../services/chatHeart';
import { headerState, type HeaderInput } from '../services/chatPresence';
import { supabase } from '../services/supabase';
import { createTyping } from '../services/typingSignal';

const base: HeaderInput = { connection: 'online', pending: 0, activity: null, here: false, online: false, seen: 0, now: 0 };

test('prioridad del encabezado', () => {
  const all = { ...base, pending: 2, activity: 'typing' as const, here: true, online: true, seen: 5 };
  expect(headerState({ ...all, connection: 'offline' })).toMatchObject({ label: 'Sin conexión · 2 por enviar', dot: false });
  expect(headerState({ ...all, connection: 'connecting' })).toMatchObject({ key: 'connecting', dot: false });
  for (const a of ['typing', 'reply', 'recording', 'image', 'video', 'voice'] as const)
    expect(headerState({ ...all, activity: a }).key).toBe(a);
  expect(headerState({ ...all, activity: null }).key).toBe('here');
  expect(headerState({ ...all, activity: null, here: false })).toMatchObject({ key: 'online', dot: true });
  expect(headerState({ ...base, pending: 1, seen: 5 })).toMatchObject({ key: 'pending', dot: false });
  expect(headerState({ ...base, seen: 5, now: 10 }).key).toBe('seen');
  // Nunca queda vacío: el encabezado no cambia de alto
  expect(headerState(base).label).not.toBe('');
});

test('escribir muchas letras manda pocos eventos y nunca el texto', () => {
  jest.useFakeTimers();
  const send = jest.fn();
  const typing = createTyping(send);
  for (let i = 0; i < 100; i += 1) {
    typing.change(true, false);
    jest.advanceTimersByTime(50);
  }
  expect(send.mock.calls).toEqual([['typing'], ['typing']]);
  jest.advanceTimersByTime(3000);
  expect(send).toHaveBeenLastCalledWith(null);
  typing.stop();
  expect(send).toHaveBeenCalledTimes(3);
  typing.change(true, true);
  typing.change(false, true);
  expect(send.mock.calls.slice(3)).toEqual([['reply'], [null]]);
  jest.useRealTimers();
});

test('límite de tres segundos', () => {
  let now = 0;
  const go = limiter(3000, () => now);
  expect([go(), go()]).toEqual([true, false]);
  now = 2999;
  expect(go()).toBe(false);
  now = 3000;
  expect(go()).toBe(true);
  now = 100;
  expect(go()).toBe(true);
});

describe('sala privada', () => {
  function enter(mine = { visible: true, heart: true }) {
    const on: Record<string, (x: any) => void> = {};
    let state: Record<string, unknown[]> = {};
    let status!: (s: string) => Promise<void>;
    const channel: any = {
      on: jest.fn((_t: string, f: { event: string }, cb) => ((on[f.event] = cb), channel)),
      subscribe: jest.fn((cb) => ((status = cb), channel)),
      track: jest.fn(async () => 'ok'),
      untrack: jest.fn(async () => 'ok'),
      send: jest.fn(async () => 'ok'),
      presenceState: () => state,
    };
    (supabase.channel as jest.Mock).mockReturnValue(channel);
    const h = { onActivity: jest.fn(), onHere: jest.fn(), onSpark: jest.fn(), onHeartReady: jest.fn(), onHeart: jest.fn() };
    const room = joinChatRoom('p', 'yo', 'ella', h, mine);
    const peer = (p: object | null) => {
      state = p ? { ella: [p] } : {};
      on.sync({});
    };
    return { room, h, channel, peer, status: (s: string) => status(s), get: (e: string, payload: unknown) => on[e]({ payload }) };
  }
  let now = 1_000_000;
  beforeEach(() => {
    now += 60_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
  });
  afterEach(() => jest.restoreAllMocks());

  test('el corazón necesita a los dos dentro y con permiso', async () => {
    const r = enter();
    await r.status('SUBSCRIBED');
    expect(await r.room.heart()).toBe(false);
    r.peer({ at: 1 });
    expect(await r.room.heart()).toBe(false);
    r.peer({ at: 1, heart: true });
    expect(await r.room.heart()).toBe(true);
    expect(r.channel.send).toHaveBeenCalledWith({ type: 'broadcast', event: 'heart', payload: { uid: 'yo' } });
    expect(await r.room.heart()).toBe(false);
    now += 3000;
    expect(await r.room.heart()).toBe(true);
    now += 3000;
    r.room.allow({ visible: true, heart: false });
    expect(await r.room.heart()).toBe(false);
  });

  test('solo se recibe de la pareja, con permiso y sin ráfagas', async () => {
    const r = enter();
    await r.status('SUBSCRIBED');
    r.get('heart', { uid: 'ella' });
    r.peer({ heart: true });
    r.get('heart', { uid: 'otro' });
    expect(r.h.onHeart).not.toHaveBeenCalled();
    r.get('heart', { uid: 'ella' });
    r.get('heart', { uid: 'ella' });
    expect(r.h.onHeart).toHaveBeenCalledTimes(1);
    now += 3000;
    r.room.allow({ visible: true, heart: false });
    r.get('heart', { uid: 'ella' });
    expect(r.h.onHeart).toHaveBeenCalledTimes(1);
  });

  test('cambiar el permiso o reconectar no borra la partida de Chispa', async () => {
    const r = enter();
    const spark = { level: 1, seed: 2, step: 0 };
    await r.status('SUBSCRIBED');
    await r.room.spark(spark);
    r.room.allow({ visible: true, heart: false });
    expect(r.channel.track).toHaveBeenLastCalledWith({ at: now, spark });
    await r.status('CHANNEL_ERROR');
    await r.status('SUBSCRIBED');
    expect(r.channel.track).toHaveBeenLastCalledWith({ at: now, spark });
    await r.room.spark(null);
    expect(r.channel.track).toHaveBeenLastCalledWith({ at: now });
  });

  test('al perder la conexión no queda ningún estado viejo', async () => {
    const r = enter();
    await r.status('SUBSCRIBED');
    r.peer({ heart: true });
    r.get('typing', { uid: 'ella', activity: 'recording' });
    expect(r.h.onActivity).toHaveBeenLastCalledWith('recording');
    await r.status('TIMED_OUT');
    expect(r.h.onActivity).toHaveBeenLastCalledWith(null);
    expect(r.h.onHere).toHaveBeenLastCalledWith(false);
    expect(r.h.onHeartReady).toHaveBeenLastCalledWith(false);
    expect(await r.room.heart()).toBe(false);
  });

  test('con la presencia oculta no se anuncia nada', async () => {
    const r = enter({ visible: false, heart: false });
    await r.status('SUBSCRIBED');
    r.room.signal('typing');
    expect(r.channel.track).not.toHaveBeenCalled();
    expect(r.channel.send).not.toHaveBeenCalled();
  });
});
