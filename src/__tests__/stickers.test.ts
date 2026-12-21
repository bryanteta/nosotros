import { builtins, canMakeSticker, cutout, recent } from '../services/stickerLogic';
import { outboxToMessage, canEdit } from '../services/chatLogic';

test('referencias únicas y recientes sin duplicados', () => {
  const ids = builtins.map((s) => s.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(recent(ids, ids[1])).toEqual([ids[1], ids[0], ...ids.slice(2, 24)]);
});
test('solo las fotos normales confirmadas se pueden reutilizar', () => {
  const photo = { type: 'image', status: 'sent', media: { once: false } };
  expect(canMakeSticker(photo)).toBe(true);
  for (const patch of [
    { type: 'voice' },
    { status: 'failed' },
    { media: { once: true } },
    { expiresAt: 42 },
    { deletedAt: 42 },
  ])
    expect(canMakeSticker({ ...photo, ...patch })).toBe(false);
});
test('el recorte conserva el centro aislado y la foto original', () => {
  const data = new Uint8Array(100).fill(255);
  for (const i of [6, 7, 8, 11, 13, 16, 17, 18]) data[i * 4] = 0;
  const out = cutout(data, 5, 5);
  expect(out[3]).toBe(0);
  expect(out[51]).toBe(255);
  expect(data[3]).toBe(255);
});
test('al reintentar conserva sticker y respuesta sin adjuntar archivo', () => {
  const msg = outboxToMessage(
    {
      clientId: 'a',
      coupleId: 'b',
      senderId: 'c',
      sticker: 's0-1',
      attempts: 2,
      body: '💟 Sticker',
      replyToId: 'd',
      createdAt: Date.now(),
    },
    true,
  );
  expect(msg).toMatchObject({ sticker: 's0-1', replyToId: 'd' });
  expect(msg.media).toBeUndefined();
  expect(canEdit({ ...msg, status: 'sent' }, 'c')).toBe(false);
});
