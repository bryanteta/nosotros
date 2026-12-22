jest.mock('../services/supabase', () => ({ supabase: { channel: jest.fn(), removeChannel: jest.fn(), from: jest.fn(), rpc: jest.fn() } }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: async () => null, setItem: async () => undefined }));
import { retryDelay } from '../services/backoff';
import { subscribeChat } from '../services/chat';
import { buildRows, compareDesc, mediaNear, mergeMessages, mergeReactions } from '../services/chatLogic';
import { allowsAuto, parseSettings, DEFAULTS } from '../services/mediaSettings';
import { createSigner, LONG_TTL, SHORT_TTL } from '../services/signedUrls';
import { supabase } from '../services/supabase';
import type { ChatMessage } from '../types/chat';

const msg = (n: number, patch: Partial<ChatMessage> = {}): ChatMessage => ({
  id: `m${String(n).padStart(6, '0')}`, clientId: `c${n}`, coupleId: 'p', senderId: n % 3 ? 'a' : 'b', type: 'text',
  body: `hola ${n}`, replyToId: null, createdAt: 1_700_000_000_000 + n * 60_000, editedAt: null, deletedAt: null,
  status: 'sent', ...patch,
});
const talk = (n: number) => Array.from({ length: n }, (_, i) => msg(n - i));

describe('enlaces firmados', () => {
  test('una sola llamada para varias fotos, sin repetir archivos ni enlaces válidos', async () => {
    let now = 0;
    const sign = jest.fn(async (paths: string[]) => paths.map((p) => p + '?' + now));
    const s = createSigner(sign, () => now, 0);
    const [a, b, c] = await Promise.all([s.get('a'), s.get('a'), s.get('b')]);
    expect([a, b, c]).toEqual(['a?0', 'a?0', 'b?0']);
    expect(sign.mock.calls).toEqual([[['a', 'b'], LONG_TTL]]);
    now = (LONG_TTL - 20) * 1000;
    await s.get('a');
    expect(sign).toHaveBeenCalledTimes(1);
    now = LONG_TTL * 1000;
    expect(await s.get('a')).toBe('a?' + now);
    s.forget('a');
    await s.get('a');
    await s.get('a', SHORT_TTL);
    expect(sign).toHaveBeenCalledTimes(4);
  });
  test('un archivo que falta no estropea los demás y se puede reintentar', async () => {
    const s = createSigner(async (paths) => paths.map((p) => (p === 'x' ? null : p)), Date.now, 0);
    const [x, y] = await Promise.allSettled([s.get('x'), s.get('y')]);
    expect([x.status, y.status]).toEqual(['rejected', 'fulfilled']);
    await expect(s.get('x')).rejects.toThrow();
  });
});

test('la espera entre reintentos crece y tiene tope', () => {
  expect([1, 2, 3, 4, 20].map((n) => retryDelay(n, () => 0.5))).toEqual([2000, 4000, 8000, 16000, 300000]);
  expect(retryDelay(1, () => 0)).toBe(1500);
});

test('descarga automática por tipo de red y ajustes dañados', () => {
  const s = { ...DEFAULTS, mobile: false };
  expect(['wifi', 'mobile', 'unknown'].map((n) => allowsAuto(s, n as 'wifi'))).toEqual([true, false, false]);
  expect(parseSettings('{"limitMb":-4,"quality":"toString","wifi":false}')).toEqual({ ...DEFAULTS, wifi: false });
  expect(parseSettings('nada')).toEqual(DEFAULTS);
});

describe('conversación extensa', () => {
  const list = talk(5000);
  test('volver a recibir lo mismo no cambia nada', () => {
    expect(mergeMessages(list, list.slice(0, 50).map((m) => ({ ...m })))).toBe(list);
  });
  test('un mensaje nuevo solo cambia las filas de su grupo', () => {
    const rows = buildRows(list);
    const next = buildRows(mergeMessages(list, [msg(5001)]), { previous: rows });
    const before = new Set(rows);
    expect(next.filter((r) => !before.has(r)).length).toBeLessThanOrEqual(3);
  });
  test('mismo resultado que ordenar todo, en cualquier orden de llegada', () => {
    for (let i = 0; i < 200; i += 1) {
      const pick = () => talk(40).filter(() => Math.random() < 0.4);
      const [a, b] = [pick(), pick()];
      const all = new Map([...a, ...b].map((m) => [m.id, m]));
      expect(mergeMessages(a, b).map((m) => m.id)).toEqual([...all.values()].sort(compareDesc).map((m) => m.id));
    }
  });
  test('conserva ediciones, borrados y confirmaciones de la cola', () => {
    const local = msg(5001, { id: 'local:c5001', status: 'pending' });
    const withLocal = mergeMessages(list, [local]);
    const out = mergeMessages(withLocal, [msg(5001), { ...list[3], body: null, deletedAt: Date.now() }]);
    expect(out).toHaveLength(5001);
    expect(out[0].id).toBe('m005001');
    expect(out[4].deletedAt).not.toBeNull();
  });
  test('solo se preparan los archivos cercanos y nunca los de una sola vez', () => {
    const photos = talk(200).map((m, i) => ({ ...m, type: 'image' as const, media: { type: 'image' as const, path: `f${i}`, once: i === 100 } }));
    const near = mediaNear(buildRows(photos), 100, 104);
    expect(near.length).toBeGreaterThan(10);
    expect(near.length).toBeLessThanOrEqual(21);
    expect(near).not.toContain('f100');
  });
});

test('las reacciones iguales conservan el objeto', () => {
  const prev = { a: { u: '❤️' }, b: { u: '😂' } };
  expect(mergeReactions(prev, ['a', 'b', 'c'], { a: { u: '❤️' }, b: { u: '😂' } })).toBe(prev);
  const next = mergeReactions(prev, ['a', 'b'], { a: { u: '🔥' } });
  expect(next).toEqual({ a: { u: '🔥' } });
});

test('chat y contador comparten un solo canal de cambios', async () => {
  let status!: (s: string) => void;
  const channel: Record<string, jest.Mock> = {};
  channel.on = jest.fn(() => channel);
  channel.subscribe = jest.fn((cb) => ((status = cb), channel));
  (supabase.channel as jest.Mock).mockReturnValue(channel);
  const first = jest.fn();
  const late = jest.fn();
  const off1 = subscribeChat('p', { onConnected: first });
  status('SUBSCRIBED');
  const off2 = subscribeChat('p', { onConnected: late });
  await Promise.resolve();
  expect(supabase.channel).toHaveBeenCalledTimes(1);
  expect([first.mock.calls.length, late.mock.calls.length]).toEqual([1, 1]);
  off2();
  off2();
  expect(supabase.removeChannel).not.toHaveBeenCalled();
  off1();
  expect(supabase.removeChannel).toHaveBeenCalledTimes(1);
});
