jest.mock('../services/supabase', () => ({ supabase: { from: jest.fn(), rpc: jest.fn() } }));
import { fetchMessageInfo, markOpened } from '../services/chat';
import { infoRows } from '../services/messageInfo';
import { supabase } from '../services/supabase';
import type { ChatMessage } from '../types/chat';

const at = (min: number) => new Date(2026, 11, 21, 14, min).getTime();
const msg = (extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id: 'a', clientId: 'c', coupleId: 'p', senderId: 'yo', type: 'text', body: 'Hola', replyToId: null,
  createdAt: at(1), editedAt: null, deletedAt: null, status: 'sent', ...extra,
});
const photo = msg({ type: 'image', media: { type: 'image', path: 'x.jpg' } });
const text = (rows: ReturnType<typeof infoRows>) => Object.fromEntries(rows.map((r) => [r.key, r.text]));

test('muestra las horas registradas', () => {
  const rows = infoRows(msg({ editedAt: at(9) }), 'read', { deliveredAt: at(2), readAt: at(3), shared: true });
  expect(rows.map((r) => [r.key, r.at])).toEqual([['sent', at(1)], ['delivered', at(2)], ['read', at(3)], ['edited', at(9)]]);
  expect(rows[0].text).toBe('21 de diciembre de 2026, 14:01');
});
test('un mensaje pendiente no tiene horas', () => {
  expect(infoRows(msg({ status: 'pending' }), 'pending', undefined)).toEqual([
    { key: 'sent', label: 'Enviado', text: 'Todavía no se ha enviado' },
  ]);
});
test('sin registro no se inventa una hora', () => {
  const rows = infoRows(photo, 'read', { shared: true });
  expect(rows.filter((r) => r.at).map((r) => r.key)).toEqual(['sent']);
  expect(text(rows)).toMatchObject({ delivered: 'Información no disponible', read: 'Información no disponible', opened: 'Sin registro' });
  expect(text(infoRows(photo, 'sent', { shared: true }))).toMatchObject({ delivered: 'Aún no', read: 'Aún no', opened: 'Aún no' });
  expect(text(infoRows(photo, 'read', null)).read).toBe('No disponible sin conexión');
  expect(text(infoRows(photo, 'read', undefined)).read).toBe('Consultando…');
});
test('si la pareja no comparte, se dice sin afirmar que no lo leyó', () => {
  const r = text(infoRows(photo, 'delivered', { deliveredAt: at(2), readAt: at(3), openedAt: at(4), shared: false }));
  expect(r.delivered).toContain('14:02');
  expect([r.read, r.opened]).toEqual(Array(2).fill('Tu pareja no comparte esta información'));
});
test('una sola apertura usa la hora de su consumo', () => {
  const once = msg({ type: 'video', media: { type: 'video', path: 'x.mp4', once: true }, openedAt: at(5) });
  expect(infoRows(once, 'delivered', { shared: false }).find((r) => r.key === 'opened')?.at).toBe(at(5));
  expect(text(infoRows({ ...once, openedAt: null }, 'read', { shared: true })).opened).toBe('Aún no se ha abierto');
});
test('la apertura se avisa una vez y se puede repetir si falló', async () => {
  const rpc = supabase.rpc as jest.Mock;
  rpc.mockResolvedValueOnce({ error: { message: 'red' } }).mockResolvedValue({ error: null });
  await markOpened('m1');
  await markOpened('m1');
  await markOpened('m1');
  expect(rpc.mock.calls).toEqual(Array(2).fill(['chat_opened', { mid: 'm1' }]));
});
test('lee solo los eventos que entrega el servidor', async () => {
  const eq = jest.fn().mockResolvedValue({ data: [{ kind: 'delivered', at: '2026-12-21T10:00:00Z' }], error: null });
  (supabase.from as jest.Mock).mockReturnValue({ select: () => ({ eq }) });
  (supabase.rpc as jest.Mock).mockResolvedValue({ data: false, error: null });
  expect(await fetchMessageInfo('m', 'ella')).toEqual({
    deliveredAt: Date.parse('2026-12-21T10:00:00Z'), readAt: undefined, openedAt: undefined, shared: false,
  });
});
