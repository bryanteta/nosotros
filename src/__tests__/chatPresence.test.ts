import { visibleRead, lastSeenLabel, parseActivity } from '../services/chatPresence';
import { buildRows, outboxToMessage } from '../services/chatLogic';
test('solo avanza al mensaje recibido visible y confirmado', () => {
  const pending = outboxToMessage(
    { clientId: 'k', coupleId: 'c', senderId: 'b', body: 'hola', createdAt: 3000, attempts: 0, replyToId: null },
    false,
  );
  const received = { ...pending, status: 'sent' as const, id: 'm', createdAt: 1000 };
  const rows = buildRows([
    pending,
    { ...received, createdAt: 2500, senderId: 'me' },
    { ...received, createdAt: 2000, deletedAt: 2600 },
    received,
  ]);
  expect(visibleRead(rows, 'me')).toBe(1000);
  expect(visibleRead([], 'me')).toBe(0);
});
test('actividad limitada a estados conocidos', () => {
  expect(parseActivity('recording')).toBe('recording');
  for (const value of [null, {}, 'constructor', 'texto privado']) expect(parseActivity(value)).toBeNull();
});
test('formato de hora local al cruzar un mes', () => {
  const now = new Date(2026, 2, 1, 0, 15).getTime();
  expect(lastSeenLabel(0, now)).toBe('');
  expect(lastSeenLabel(now - 100, now)).toBe('Hace un momento');
  expect(lastSeenLabel(now - 120000, now)).toContain('hoy');
  expect(lastSeenLabel(now - 3600000, now)).toContain('ayer');
});

import { openRoom } from '../services/roomLifetime';
test('volver rápido espera el cierre anterior y omite pantallas descartadas', async () => {
  let resolve!: () => void;
  const closing = new Promise<void>((done) => {
    resolve = done;
  });
  const enter = jest.fn(() => () => closing);
  const leave = openRoom('app:test', enter);
  leave();
  openRoom('app:test', enter)();
  const exit = openRoom('app:test', enter);
  expect(enter).toHaveBeenCalledTimes(1);
  resolve();
  await new Promise((done) => setTimeout(done, 0));
  expect(enter).toHaveBeenCalledTimes(2);
  exit();
});
