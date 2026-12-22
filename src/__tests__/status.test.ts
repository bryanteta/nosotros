const mockRpc = jest.fn();
let event: () => void = () => undefined;
let joined: (s: string) => void = () => undefined;
const mockChannel: Record<string, jest.Mock> = {
  on: jest.fn((_: string, _f: object, cb: () => void) => ((event = cb), mockChannel)),
  subscribe: jest.fn((cb: (s: string) => void) => ((joined = cb), mockChannel)),
};
const mockRemove = jest.fn(async () => 'ok');
jest.mock('../services/supabase', () => ({
  supabase: { rpc: (...a: unknown[]) => mockRpc(...a), channel: () => mockChannel, removeChannel: () => mockRemove() },
}));
import { STATUS_DURATIONS, STATUS_EMOJIS, STATUS_PRESETS } from '../constants/status';
import { CUSTOM_MESSAGE_MAX } from '../constants/pokes';
import { redactNotification } from '../services/notificationPrivacy';
import { saveStatus, watchStatuses } from '../services/status';
import { type CoupleStatus, firstEmoji, leftLabel, nextExpiry, parseStatuses, presetFor, replyFor, statusProblem } from '../services/statusLogic';

const row = (o = {}) => ({ user_id: 'ella', rev: 3, preset: 'cuddles', emoji: '🥰', body: 'Quiero mimos', hidden: false, announce: true, set_at: null, left_ms: 60_000, ...o });
const one = (o = {}) => parseStatuses([row(o)], 1_000)[0];
const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

test('las 12 sugerencias caben y son emojis válidos', () => {
  expect(STATUS_PRESETS).toHaveLength(12);
  expect(new Set(STATUS_PRESETS.map((p) => p.key)).size).toBe(12);
  for (const p of STATUS_PRESETS) {
    expect(statusProblem(p.emoji, p.label)).toBeNull();
    expect(p.key).toMatch(/^[a-z_]{1,24}$/);
    if (p.reply?.kind === 'poke') expect(p.reply.message.length).toBeLessThanOrEqual(CUSTOM_MESSAGE_MAX);
  }
  for (const e of [...STATUS_EMOJIS, ...STATUS_PRESETS.map((p) => p.emoji)]) expect(firstEmoji(e)).toBe(e);
  expect(STATUS_DURATIONS.map((d) => d.minutes)).toEqual([30, 60, 240, 480, 1440, null]);
});

test('respuesta según el estado, y ninguna con texto propio', () => {
  const label = (o: object) => replyFor(one(o))?.label;
  expect(label({})).toBe('Enviar abrazo');
  expect(label({ preset: 'missing', body: 'Te extraño' })).toBe('Yo también');
  expect(label({ preset: 'talk', body: 'Necesito hablar' })).toBe('Estoy aquí');
  expect(label({ preset: 'sleep', body: 'Voy a dormir' })).toBe('Buenas noches');
  expect(replyFor(one({ preset: 'spark', body: 'Modo Chispa' }))?.kind).toBe('chispa');
  for (const o of [{ preset: 'busy', body: 'Estoy ocupado' }, { preset: null }, { body: 'Otra cosa' }, { preset: 'futuro' }]) expect(label(o)).toBeUndefined();
  expect(presetFor(' Quiero mimos ')).toBe('cuddles');
  expect(presetFor('Quiero mimos y pizza')).toBeNull();
});

test('el vencimiento sale de lo que falta según el servidor, no de la hora del teléfono', () => {
  expect(one().until).toBe(61_000);
  expect(one({ left_ms: null }).until).toBeNull();
  expect(parseStatuses([row({ left_ms: 0 }), row({ left_ms: -5 }), row({ left_ms: 'x' }), row({ emoji: null }), null], 0)).toEqual([]);
  expect(parseStatuses(null, 0)).toEqual([]);
  const list = [one(), one({ left_ms: null }), one({ left_ms: 5_000 })];
  expect(nextExpiry(list, 2_000)).toBe(4_000);
  expect(nextExpiry(list, 99_000)).toBe(0);
  expect(nextExpiry([one({ left_ms: null })], 0)).toBeNull();
  expect([leftLabel(null, 0), leftLabel(1, 0), leftLabel(45 * 60_000, 0), leftLabel(60 * 60_000, 0), leftLabel(200 * 60_000, 0)]).toEqual([
    'Hasta que lo quite', 'Termina en 1 min', 'Termina en 45 min', 'Termina en 1 h', 'Termina en 3 h 20 min',
  ]);
});

test('emoji completo y límite de 60', () => {
  expect(firstEmoji('hola 👩🏽‍💻 y 🍕')).toBe('👩🏽‍💻');
  expect(firstEmoji('🇲🇽🇪🇸')).toBe('🇲🇽');
  expect(firstEmoji('❤️‍🔥x')).toBe('❤️‍🔥');
  expect([firstEmoji('hola 1'), firstEmoji(''), firstEmoji('\ufe0f\u200d')]).toEqual(['', '', '']);
  expect(statusProblem('🥰', 'a'.repeat(60))).toBeNull();
  for (const [e, t] of [['🥰', 'a'.repeat(61)], ['🥰', '  '], ['', 'hola']]) expect(statusProblem(e, t)).toBeTruthy();
});

test('la privacidad oculta el estado en los avisos', () => {
  const c = { title: 'Ana compartió cómo está', body: '🥺 Necesito hablar' };
  for (const level of ['sender', 'generic'] as const) expect(JSON.stringify(redactNotification(c, level, 'Ana'))).not.toMatch(/hablar|🥺|compartió/);
});

test('guardar envía minutos, nunca una hora de este teléfono', async () => {
  mockRpc.mockResolvedValueOnce({ error: null });
  await saveStatus({ preset: null, emoji: '🍕', text: '  Pizza  ', minutes: 30, hidden: true, announce: false });
  expect(mockRpc).toHaveBeenLastCalledWith('status_set', { preset: null, emoji: '🍕', body: 'Pizza', minutes: 30, hidden: true, announce: false });
  mockRpc.mockResolvedValueOnce({ error: { code: 'PGRST202', message: 'x' } });
  await expect(saveStatus({ preset: null, emoji: '🍕', text: 'a', minutes: 30, hidden: false, announce: false })).rejects.toThrow(/base de datos/);
});

test('cada señal vuelve a pedir lo vigente; al salir no queda nada activo', async () => {
  jest.useFakeTimers();
  mockRpc.mockReset().mockResolvedValue({ data: [row()], error: null });
  const seen: CoupleStatus[][] = [];
  const w = watchStatuses('p', (s) => seen.push(s));
  await flush();
  joined('SUBSCRIBED');
  event();
  await flush();
  expect(seen.length).toBeGreaterThanOrEqual(2);
  mockRpc.mockResolvedValue({ data: [], error: null });
  event();
  await flush();
  expect(seen[seen.length - 1]).toEqual([]);
  // Sin red: reintenta un número limitado de veces y conserva lo que había
  mockRpc.mockReset().mockResolvedValue({ data: null, error: { message: 'Network request failed' } });
  const shown = seen.length;
  event();
  for (let i = 0; i < 12; i += 1) {
    await flush();
    jest.advanceTimersByTime(60_000);
  }
  expect(mockRpc).toHaveBeenCalledTimes(5);
  expect(seen).toHaveLength(shown);
  w.stop();
  await flush();
  expect(mockRemove).toHaveBeenCalledTimes(1);
  event();
  await flush();
  expect(seen).toHaveLength(shown);
  jest.useRealTimers();
});
