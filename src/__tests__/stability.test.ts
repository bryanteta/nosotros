jest.mock('../services/supabase', () => ({ supabase: {} }));
import { growWindow, joinFirstPage, nextToSend, unseenCount, buildRows, outboxToMessage, windowStart, withinLoaded } from '../services/chatLogic';
import { recallPlace, rememberPlace } from '../services/chatPosition';
import { markFresh, takeFresh } from '../services/freshMessages';
import { belongs, buildGallery, groupLabel, siteOf } from '../services/galleryLogic';
import { FILE_TIMEOUT_MS, REQUEST_TIMEOUT_MS, timedFetch, timeoutFor } from '../services/timedFetch';
import type { ChatMessage, ChatOutboxItem } from '../types/chat';
import { friendly } from '../utils/errors';

const msg = (n: number, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id: 'm' + String(n).padStart(6, '0'), clientId: 'c' + n, coupleId: 'p', senderId: n % 2 ? 'a' : 'b', type: 'text',
  body: 'hola ' + n, replyToId: null, createdAt: 1_760_000_000_000 + n * 60_000, editedAt: null, deletedAt: null, status: 'sent', ...extra,
});
const talk = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => msg(to - i));
const queued = (id: string, at: number, extra: Partial<ChatOutboxItem> = {}): ChatOutboxItem => ({
  clientId: id, coupleId: 'p', senderId: 'a', body: id, replyToId: null, createdAt: at, attempts: 0, ...extra,
});
const file = { uri: 'file:///x', type: 'image' as const, once: false };

describe('primera página sobre la copia local', () => {
  test('si faltan mensajes en medio no se unen: quedaría un hueco', () => {
    const joined = joinFirstPage(talk(1, 80), talk(151, 200), 50);
    expect(joined).toHaveLength(50);
    expect(joined[49].id).toBe(msg(151).id);
  });
  test('si se tocan se conserva lo viejo y lo que llegó en vivo', () => {
    const joined = joinFirstPage([msg(121), ...talk(1, 80)], talk(71, 120), 50);
    expect(joined.map((m) => m.id)).toEqual(talk(1, 121).map((m) => m.id));
  });
});
describe('cola de salida', () => {
  test('un archivo que sube no detiene los textos', () => {
    const q = [queued('foto', 1, { upload: file }), queued('texto', 2)];
    expect(nextToSend(q, new Set())?.clientId).toBe('texto');
    expect(nextToSend(q, new Set(['texto']))).toBeUndefined();
  });
  test('los elegidos juntos salen en orden', () => {
    const media = { type: 'image' as const, path: 'x' };
    const upload = { ...file, batch: '1' };
    const q = [queued('1', 1, { upload }), queued('2', 2, { upload, media })];
    expect(nextToSend(q, new Set())).toBeUndefined();
    expect(nextToSend([{ ...q[0], media }, q[1]], new Set())?.clientId).toBe('1');
    // Uno fallido no detiene a los demás
    expect(nextToSend([{ ...q[0], failed: true }, q[1]], new Set())?.clientId).toBe('2');
    expect(nextToSend(q, new Set(), (id) => id === '1')?.clientId).toBe('2');
  });
  test('la burbuja conserva su clave al confirmarse', () => {
    const local = outboxToMessage(queued('c9', 5), true);
    expect(buildRows([local])[0].key).toBe(buildRows([msg(9, { clientId: 'c9' })])[0].key);
  });
});
test('contador de nuevos: exacto aunque lleguen juntos, sin contar propios ni eliminados', () => {
  const list = [msg(10), msg(9), msg(8, { deletedAt: 1 }), msg(7), msg(6), msg(5), msg(4)];
  expect(unseenCount(list, 'a', msg(5).createdAt)).toBe(2);
  expect(unseenCount(list, 'a', msg(10).createdAt)).toBe(0);
});
test('la entrada se anima una vez y solo si es reciente', () => {
  markFresh('x', 1000);
  expect(takeFresh('x', 1500)).toBe(true);
  expect(takeFresh('x', 1600)).toBe(false);
  markFresh('y', 1000);
  expect(takeFresh('y', 9000)).toBe(false);
  expect(takeFresh('historial', 1000)).toBe(false);
});
test('posición: se recuerda por conversación y caduca', () => {
  rememberPlace('p1', { id: 'm1', createdAt: 5 }, 0);
  expect(recallPlace('p1', 1000)).toEqual({ id: 'm1', createdAt: 5 });
  expect(recallPlace('p2', 1000)).toBeNull();
  expect(recallPlace('p1', 2 * 60 * 60_000)).toBeNull();
  rememberPlace('p1', null, 0);
  expect(recallPlace('p1', 0)).toBeNull();
});
describe('galería', () => {
  const now = new Date(2026, 11, 21, 12).getTime();
  const photo = (n: number, extra: Partial<ChatMessage> = {}) => msg(n, { type: 'image', media: { type: 'image', path: 'f' + n }, createdAt: now - n * 60_000, ...extra });
  const none = new Set<string>();
  test('fuera eliminados, ocultos, de una sola vez y vencidos', () => {
    expect(belongs(photo(1), 'image', none, now)).toBe(true);
    expect(belongs(photo(1, { deletedAt: 1 }), 'image', none, now)).toBe(false);
    expect(belongs(photo(1), 'image', new Set([photo(1).id]), now)).toBe(false);
    expect(belongs(photo(1, { media: { type: 'image', path: 'x', once: true } }), 'image', none, now)).toBe(false);
    expect(belongs(photo(1, { expiresAt: now }), 'image', none, now)).toBe(false);
    expect(belongs(photo(1, { expiresAt: now + 1 }), 'image', none, now)).toBe(true);
    expect(belongs(photo(1, { status: 'pending' }), 'image', none, now)).toBe(false);
  });
  test('agrupa por fecha en filas de tres', () => {
    const list = [photo(1), photo(2), photo(3), photo(4), photo(24 * 60), photo(3 * 24 * 60), photo(60 * 24 * 60), photo(400 * 24 * 60)];
    const rows = buildGallery(list, 'image', none, 3, now);
    expect(rows.map((r) => (r.kind === 'title' ? r.label : r.kind === 'tiles' ? r.items.length : 0))).toEqual([
      'Hoy', 3, 1, 'Ayer', 1, 'Últimos 7 días', 1, 'Octubre', 1, 'Noviembre de 2025', 1,
    ]);
    expect(groupLabel(now, now)).toBe('Hoy');
  });
  test('enlaces: uno por dirección, sin mensajes que no tienen', () => {
    const rows = buildGallery(
      [msg(1, { body: 'mira https://a.com/x y www.b.org, https://a.com/x', createdAt: now }), msg(2, { body: 'http suelto', createdAt: now })],
      'link', none, 1, now,
    );
    expect(rows.flatMap((r) => (r.kind === 'item' ? [r.item.url] : []))).toEqual(['https://a.com/x', 'https://www.b.org']);
    expect(siteOf('https://www.b.org/algo?x=1')).toBe('b.org');
  });
});
describe('errores comprensibles', () => {
  test('nunca muestra textos técnicos', () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(friendly(new Error('cargar mensajes: TypeError: Network request failed'))).toMatch(/conexión a internet/);
    expect(friendly(new Error('AbortError: Aborted'))).toMatch(/conexión/);
    expect(friendly(new Error('duplicate key value violates unique constraint "x"'))).toBe('Algo no salió bien. Inténtalo otra vez.');
    expect(friendly(new Error('new row violates row-level security policy'))).toMatch(/permiso/);
    expect(friendly(new Error('JWT expired'))).toMatch(/sesión/);
  });
  test('conserva los mensajes propios', () => {
    expect(friendly(new Error('Ese código no existe.'))).toBe('Ese código no existe.');
    expect(friendly(new Error('Ya tienes pareja.'))).toBe('Ya tienes pareja.');
  });
});
describe('peticiones con límite de tiempo', () => {
  afterEach(() => jest.useRealTimers());
  const hang = ((_: unknown, init?: RequestInit) =>
    new Promise((_ok, no) => init?.signal?.addEventListener('abort', () => no(new Error('Aborted'))))) as typeof fetch;
  test('una conexión muerta se corta y se reconoce como problema de red', async () => {
    jest.useFakeTimers();
    const p = timedFetch(hang)('https://x/rest/v1/t').catch((e) => e);
    jest.advanceTimersByTime(REQUEST_TIMEOUT_MS + 1);
    expect(friendly(await p)).toMatch(/conexión/);
  });
  test('respeta la cancelación de quien pide', async () => {
    const c = new AbortController();
    const p = timedFetch(hang)('https://x', { signal: c.signal }).catch((e) => e);
    c.abort();
    expect((await p).message).toBe('Aborted');
  });
  test('los archivos tienen más tiempo, los enlaces firmados no', () => {
    expect(timeoutFor('https://x/storage/v1/object/chat-private/a.png', 'POST')).toBe(FILE_TIMEOUT_MS);
    expect(timeoutFor('https://x/storage/v1/object/sign/chat-private', 'POST')).toBe(REQUEST_TIMEOUT_MS);
  });
});
test('saltos lejanos: la lista empieza en el mensaje y crece hasta el último', () => {
  const rows = buildRows(talk(1, 5000));
  const old = msg(300).createdAt;
  const first = rows[windowStart(rows, old)];
  expect(first.kind === 'message' && first.message.id).toBe(msg(300).id);
  let at: number | null = old;
  let steps = 0;
  for (let before = windowStart(rows, at); at !== null && steps < 500; steps += 1) {
    at = growWindow(rows, at);
    const now = windowStart(rows, at);
    expect(now).toBeLessThan(before);
    before = now;
  }
  expect(at).toBeNull();
  // Eliminar u ocultar el primero no descoloca la lista
  const without = buildRows(talk(1, 5000).filter((m) => m.id !== msg(300).id));
  const next = without[windowStart(without, old)];
  expect(next.kind === 'message' && next.message.id).toBe(msg(299).id);
});

test('un cambio en un mensaje más viejo que lo cargado no deja huecos al subir', () => {
  const m = (id: string, createdAt: number) => ({ id, createdAt }) as ChatMessage;
  const loaded = [m('c', 300), m('b', 200)];
  expect(withinLoaded(loaded, [m('d', 400), m('b', 200), m('a', 100)], true).map((x) => x.id)).toEqual(['d', 'b']);
  // Con todo el historial cargado no hay nada que proteger
  expect(withinLoaded(loaded, [m('a', 100)], false)).toHaveLength(1);
  expect(withinLoaded([], [m('a', 100)], true)).toHaveLength(1);
});
