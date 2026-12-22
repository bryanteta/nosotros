/**
 * Medición con conversaciones extensas: npm run bench
 * Para comparar con otra versión: BENCH_OLD=<ruta a otro chatLogic.ts> npm run bench
 */
jest.mock('../services/supabase', () => ({ supabase: {} }));
import * as current from '../services/chatLogic';
import { buildGallery } from '../services/galleryLogic';
import { createSigner } from '../services/signedUrls';
import type { ChatMessage } from '../types/chat';

type Logic = Pick<typeof current, 'mergeMessages' | 'buildRows'>;
const versions: [string, Logic][] = [['actual', current]];
if (process.env.BENCH_OLD) versions.unshift(['anterior', require(process.env.BENCH_OLD)]);

const talk = (n: number): ChatMessage[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `m${String(n - i).padStart(7, '0')}`, clientId: `c${n - i}`, coupleId: 'p', senderId: (n - i) % 3 ? 'a' : 'b',
    type: 'text', body: 'hola ' + (n - i), replyToId: null, createdAt: 1_700_000_000_000 + (n - i) * 600_000,
    editedAt: null, deletedAt: null, status: 'sent',
  }));
const time = (run: () => unknown) => {
  const out: number[] = [];
  for (let i = 0; i < 60; i += 1) {
    const t = process.hrtime.bigint();
    run();
    if (i >= 20) out.push(Number(process.hrtime.bigint() - t) / 1e6);
  }
  return +out.sort((a, b) => a - b)[20].toFixed(2);
};

test('mensajes', () => {
  const table: Record<string, unknown>[] = [];
  for (const size of [1000, 5000, 10000]) {
    const all = talk(size + 1);
    const list = all.slice(1);
    const older = list.slice(-50);
    const head = list.slice(0, -50);
    for (const [version, l] of versions) {
      const rows = l.buildRows(list);
      const seen = new Set(rows);
      const synced = l.mergeMessages(list, list.slice(0, 50).map((m) => ({ ...m })));
      const syncedRows = synced === list ? rows : l.buildRows(synced, { previous: rows } as never);
      const received = l.buildRows(l.mergeMessages(list, [all[0]]), { previous: rows } as never);
      table.push({
        mensajes: size,
        version,
        'nuevo ms': time(() => l.buildRows(l.mergeMessages(list, [all[0]]), { previous: rows } as never)),
        'página vieja ms': time(() => l.buildRows(l.mergeMessages(head, older), { previous: rows } as never)),
        'burbujas repintadas al sincronizar': synced.filter((m, i) => m !== list[i]).length,
        'filas nuevas al sincronizar': syncedRows.filter((r) => !seen.has(r)).length,
        'filas nuevas al recibir': received.filter((r) => !seen.has(r)).length,
      });
    }
  }
  process.stdout.write(table.map((r) => JSON.stringify(r)).join('\n') + '\n');
});

test('galería y contador', () => {
  const now = 1_700_000_000_000 + 5001 * 600_000;
  const photos = talk(5000).map((m): ChatMessage => ({ ...m, type: 'image', media: { type: 'image', path: m.id } }));
  process.stdout.write(
    `5.000 fotos → filas de galería: ${time(() => buildGallery(photos, 'image', new Set(), 3, now))} ms · contador de nuevos: ${time(() => current.unseenCount(photos, 'a', 0))} ms\n`,
  );
});

test('enlaces', async () => {
  let calls = 0;
  const signer = createSigner(async (paths) => (calls++, paths.map((p) => p)));
  // 200 fotos en pantallas de 17 (visibles + cercanas), recorridas de ida y vuelta
  for (let pass = 0; pass < 2; pass += 1)
    for (let i = 0; i < 200; i += 17)
      await Promise.all(Array.from({ length: Math.min(17, 200 - i) }, (_, k) => signer.get(`f${i + k}`)));
  process.stdout.write(`enlaces: 200 fotos, ida y vuelta → ${calls} peticiones\n`);
});
