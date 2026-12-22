const mockDisk = new Map<string, string>();
jest.mock('expo-file-system/legacy', () => {
  const under = (dir: string) => [...mockDisk.keys()].filter((k) => k.startsWith(dir.replace(/\/?$/, '/')));
  return {
    cacheDirectory: 'file:///cache/',
    deleteAsync: async (u: string) => {
      mockDisk.delete(u);
      under(u).forEach((k) => mockDisk.delete(k));
    },
    makeDirectoryAsync: async () => undefined,
    readDirectoryAsync: async (d: string) => {
      const all = under(d);
      if (!all.length) throw Error('no existe');
      return [...new Set(all.map((k) => k.slice(d.length).split('/')[0]))];
    },
    getInfoAsync: async (u: string) => {
      const files = mockDisk.has(u) ? [u] : under(u);
      const size = files.reduce((n, k) => n + mockDisk.get(k)!.length, 0);
      return files.length ? { exists: true, size, modificationTime: 1 } : { exists: false };
    },
    moveAsync: async ({ from, to }: { from: string; to: string }) => {
      if (!mockDisk.has(from)) throw Error('no existe');
      mockDisk.set(to, mockDisk.get(from)!);
      mockDisk.delete(from);
    },
    copyAsync: async ({ from, to }: { from: string; to: string }) => void mockDisk.set(to, mockDisk.get(from)!),
    writeAsStringAsync: async (u: string, v: string) => void mockDisk.set(u, v),
    readAsStringAsync: async (u: string) => mockDisk.get(u)!,
  };
});

import * as cache from '../services/fileCache';

const put = (size: number) => async (target: string) => void mockDisk.set(target, 'x'.repeat(size));
const stored = (text: string) => [...mockDisk.keys()].some((k) => k.includes(text));

beforeEach(async () => {
  await cache.closeCache();
  mockDisk.clear();
  await cache.setCacheLimit(1000);
  await cache.openCache('ana', 'pareja');
});

test('descarga una sola vez aunque lo pidan varios a la vez y después usa el disco', async () => {
  const get = jest.fn(put(10));
  const all = await Promise.all([1, 2, 3].map(() => cache.cachedFile('c/u/a.jpg', get)));
  await cache.cachedFile('c/u/a.jpg', get);
  expect(new Set(all).size).toBe(1);
  expect(get).toHaveBeenCalledTimes(1);
  expect(cache.peek('c/u/a.jpg')).toBe(all[0]);
});

test('al pasar el límite borra lo menos usado y conserva lo recién visto', async () => {
  const now = jest.spyOn(Date, 'now');
  for (const [i, k] of ['a', 'b', 'c'].entries()) {
    now.mockReturnValue(1000 + i);
    await cache.cachedFile(k, put(300));
  }
  now.mockReturnValue(2000);
  cache.peek('a');
  now.mockReturnValue(3000);
  await cache.cachedFile('d', put(300));
  now.mockRestore();
  expect(['a', 'b', 'c', 'd'].map((k) => !!cache.peek(k))).toEqual([true, false, true, true]);
  expect(await cache.cacheUsage()).toBe(900);
});

test('lo temporal no entra en la caché persistente y desaparece al salir del chat', async () => {
  const uri = await cache.cachedFile('t.jpg', put(10), { temporary: true });
  expect(uri).toContain('chat-temp/');
  expect(cache.peek('t.jpg')).toBeUndefined();
  await cache.clearTemp();
  expect(cache.peek('t.jpg', true)).toBeUndefined();
  expect(stored('t.jpg')).toBe(false);
});

test('lo enviado espera en la carpeta temporal y pasa a la caché sin descargar', async () => {
  mockDisk.set('file:///foto.jpg', 'abc');
  await cache.adopt('mia.jpg', 'file:///foto.jpg', true);
  const get = jest.fn(put(3));
  expect(await cache.cachedFile('mia.jpg', get)).toContain('chat-media/ana_pareja/');
  expect(get).not.toHaveBeenCalled();
});

test('cerrar sesión o cambiar de pareja no deja archivos de la anterior', async () => {
  await cache.cachedFile('secreto.jpg', put(10));
  await cache.openCache('ana', 'otra');
  expect(cache.peek('secreto.jpg')).toBeUndefined();
  expect(stored('secreto')).toBe(false);
  await cache.cachedFile('nuevo.jpg', put(10));
  await cache.closeCache();
  expect(stored('nuevo')).toBe(false);
  await expect(cache.cachedFile('x', put(1))).rejects.toThrow('cerrada');
});

test('una descarga que termina después de cerrar sesión no deja rastro', async () => {
  let finish!: () => void;
  const wait = new Promise<void>((r) => (finish = r));
  const slow = cache.cachedFile('tarde.jpg', async (t) => {
    await wait;
    mockDisk.set(t, 'abc');
  });
  slow.catch(() => undefined);
  await new Promise((r) => setTimeout(r, 5));
  await cache.closeCache();
  finish();
  await expect(slow).rejects.toThrow();
  expect(stored('tarde')).toBe(false);
});

test('limpiar vacía el espacio y se puede volver a usar', async () => {
  await cache.cachedFile('a', put(50));
  mockDisk.set('file:///cache/image_cache/v2/x.cnt', '12345');
  expect(await cache.cacheUsage()).toBe(55);
  await cache.clearCache();
  expect(await cache.cacheUsage()).toBe(0);
  await cache.cachedFile('a', put(20));
  expect(await cache.cacheUsage()).toBe(20);
});

test('eliminar un mensaje borra su original y su miniatura', async () => {
  await cache.cachedFile('c/u/id1.jpg', put(5));
  await cache.cachedFile('c/u/id1-mini.jpg', put(2));
  await cache.cachedFile('c/u/id2.jpg', put(5));
  await cache.dropFiles('id1');
  expect(await cache.cacheUsage()).toBe(5);
});

test('como mucho 3 descargas a la vez, y lo que salió de la pantalla no se descarga', async () => {
  let now = 0;
  let most = 0;
  let far = false;
  const get = jest.fn(async (t: string) => {
    most = Math.max(most, ++now);
    await new Promise((r) => setTimeout(r, 5));
    now -= 1;
    mockDisk.set(t, 'x');
  });
  const all = [...Array(10)].map((_, i) => cache.cachedFile(`f${i}`, get, { wanted: () => !far }));
  const settled = Promise.allSettled(all);
  await new Promise((r) => setTimeout(r, 2));
  far = true;
  const done = await settled;
  expect(most).toBe(3);
  expect(get).toHaveBeenCalledTimes(3);
  expect(done.filter((d) => d.status === 'rejected')).toHaveLength(7);
});

test('al reabrir la app reconoce los archivos aunque falte el índice', async () => {
  await cache.cachedFile('a', put(40));
  jest.resetModules();
  const again = require('../services/fileCache') as typeof cache;
  await again.openCache('ana', 'pareja');
  expect(again.peek('a')).toContain('/a');
  expect(await again.cacheUsage()).toBe(40);
});
