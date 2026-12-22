import { createUploads, UploadRejected, type UploadIO } from '../services/uploadQueue';
import type { Media } from '../services/chatMedia';
import type { ChatOutboxItem } from '../types/chat';

const item = (id: string): ChatOutboxItem => ({
  clientId: id, coupleId: 'p', senderId: 'a', body: '📷 Foto', replyToId: null, createdAt: 1, attempts: 0,
  upload: { uri: 'file:///x/' + id, type: 'image', once: false },
});
const media = (id: string): Media => ({ type: 'image', path: `p/a/${id}.jpg` });
const settle = async () => {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
};
type Turn = { id: string; ok: () => void; no: (e: Error) => void; signal: AbortSignal; progress: (n: number) => void };
function setup(extra: Partial<UploadIO> = {}) {
  const turns: Turn[] = [];
  const cleaned: string[] = [];
  const orphans: string[] = [];
  const queue = createUploads({
    prepare: async (i) => i.upload!.uri,
    send: (i, _uri, signal, progress) =>
      new Promise<Media>((ok, no) => {
        turns.push({ id: i.clientId, ok: () => ok(media(i.clientId)), no, signal, progress });
        signal.addEventListener('abort', () => no(new Error('aborted')));
      }),
    clean: (i) => void cleaned.push(i.clientId),
    explain: (e) => (e as Error).message,
    delay: () => 1000,
    orphan: async (i) => void orphans.push(i.clientId),
    ...extra,
  });
  const done: string[] = [];
  const rejected: string[] = [];
  queue.setOwner({ done: (id) => void done.push(id), rejected: (id) => void rejected.push(id) });
  return { queue, turns, cleaned, orphans, done, rejected };
}
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('sube de dos en dos y todos terminan', async () => {
  const { queue, turns, done } = setup();
  ['1', '2', '3', '4', '5'].forEach((id) => queue.start(item(id)));
  await settle();
  expect(turns.map((t) => t.id)).toEqual(['1', '2']);
  expect(queue.state('3')?.stage).toBe('waiting');
  for (let i = 0; i < 5; i += 1) {
    turns[i].ok();
    await settle();
    expect(turns.length).toBeLessThanOrEqual(i + 3);
  }
  expect(done).toEqual(['1', '2', '3', '4', '5']);
});
test('el porcentaje no retrocede ni llega a 100 antes de tiempo', async () => {
  const { queue, turns } = setup();
  queue.start(item('1'));
  await settle();
  turns[0].progress(40);
  turns[0].progress(12);
  expect(queue.state('1')).toEqual({ stage: 'uploading', percent: 40 });
  turns[0].progress(100);
  expect(queue.state('1')?.percent).toBe(99);
});
test('cancelar corta la subida, borra la copia y no envía', async () => {
  const { queue, turns, cleaned, done } = setup();
  queue.start(item('1'));
  await settle();
  queue.drop(item('1'));
  await settle();
  expect(turns[0].signal.aborted).toBe(true);
  expect(queue.state('1')).toBeUndefined();
  expect(cleaned).toEqual(['1']);
  expect(done).toEqual([]);
});
test('sin red reintenta solo; al volver la red no espera', async () => {
  const { queue, turns, done } = setup();
  queue.start(item('1'));
  await settle();
  turns[0].no(new Error('Network request failed'));
  await settle();
  expect(queue.state('1')?.stage).toBe('retrying');
  expect(turns).toHaveLength(1);
  queue.wake();
  await settle();
  expect(turns).toHaveLength(2);
  turns[1].ok();
  await settle();
  expect(done).toEqual(['1']);
});
test('tras agotar los intentos queda fallido y se puede reintentar sin elegir otra vez', async () => {
  const { queue, turns, done, rejected } = setup();
  queue.start(item('1'));
  for (let i = 0; i < 5; i += 1) {
    await settle();
    turns[i].no(new Error('Network request failed'));
    await settle();
    jest.advanceTimersByTime(1000);
  }
  await settle();
  expect(queue.state('1')?.stage).toBe('failed');
  expect(rejected).toEqual([]);
  queue.retry(item('1'));
  await settle();
  turns[5].ok();
  await settle();
  expect(done).toEqual(['1']);
});
test('si el archivo ya no existe avisa y no insiste', async () => {
  const { queue, turns, rejected } = setup({ prepare: async () => { throw new UploadRejected('Ya no está'); } });
  queue.start(item('1'));
  await settle();
  queue.wake();
  await settle();
  expect(turns).toHaveLength(0);
  expect(rejected).toEqual(['1']);
  expect(queue.state('1')).toMatchObject({ stage: 'failed', error: 'Ya no está' });
});
test('si se sale del chat el mensaje se envía igual, y al volver no se sube dos veces', async () => {
  const { queue, turns, orphans, done } = setup();
  queue.start(item('1'));
  await settle();
  queue.setOwner(null);
  turns[0].ok();
  await settle();
  expect(orphans).toEqual(['1']);
  queue.setOwner({ done: (id) => void done.push(id), rejected: () => undefined });
  queue.start(item('1'));
  await settle();
  expect(done).toEqual(['1']);
  expect(turns).toHaveLength(1);
});
test('cerrar sesión detiene todo', async () => {
  const { queue, turns, done, orphans } = setup();
  ['1', '2', '3'].forEach((id) => queue.start(item(id)));
  await settle();
  queue.stopAll();
  await settle();
  expect(turns.every((t) => t.signal.aborted)).toBe(true);
  expect(turns).toHaveLength(2);
  expect([...done, ...orphans]).toEqual([]);
});
