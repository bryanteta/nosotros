// Copia de la emisora: es un atajo. Si falla o tarda, la foto tiene que salir de la nube sin hacer esperar.
type Reply = { status: number } | 'cuelga' | 'falla';
const mockNet = { replies: [] as Reply[], asked: [] as string[], cancelled: 0, cloud: 0, signedOut: false };
jest.mock('react-native', () => ({ AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) } }));
jest.mock('../config/emisora', () => ({ EMISORA: { url: 'https://emisora.test' } }));
jest.mock('../services/supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: mockNet.signedOut ? null : { access_token: 'sesion' } } }) },
    storage: { from: () => ({ createSignedUrls: async (paths: string[]) => ({ data: paths.map((path) => ({ path, signedUrl: 'https://nube.test/' + path })) }) }) },
  },
}));
jest.mock('../services/chatMedia', () => ({ bucket: 'chat-private', miniPath: (p: string) => p }));
jest.mock('../services/fileCache', () => ({}));
jest.mock('../services/mediaSettings', () => ({}));
jest.mock('../services/network', () => ({}));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: {} }));
jest.mock('expo-file-system/legacy', () => ({
  downloadAsync: async () => {
    mockNet.cloud += 1;
    return { status: 200 };
  },
  createDownloadResumable: (url: string) => {
    let stop: () => void = () => undefined;
    return {
      downloadAsync: () => {
        mockNet.asked.push(url);
        const r = mockNet.replies.shift() ?? { status: 200 };
        if (r === 'falla') return Promise.reject(new Error('sin red'));
        if (r !== 'cuelga') return Promise.resolve(r);
        return new Promise((ok) => (stop = () => ok(undefined)));
      },
      cancelAsync: async () => {
        mockNet.cancelled += 1;
        stop();
      },
    };
  },
}));

const enters: number[] = [];
let load: typeof import('../services/mediaFiles');
let copy: typeof import('../services/mediaCopy');
let head = 200;
beforeEach(() => {
  jest.useFakeTimers({ advanceTimers: true });
  jest.resetModules();
  Object.assign(mockNet, { replies: [], asked: [], cancelled: 0, cloud: 0, signedOut: false });
  enters.length = 0;
  head = 200;
  let n = 0;
  global.fetch = jest.fn(async (url: string, init: RequestInit) => {
    if (init.method === 'HEAD') return { status: head, ok: head === 200 };
    expect(url).toBe('https://emisora.test/entrar');
    const status = enters.shift() ?? 200;
    n += 1;
    return { status, ok: status === 200, json: async () => ({ key: 'llave' + n }) };
  }) as never;
  load = require('../services/mediaFiles');
  copy = require('../services/mediaCopy');
});
afterEach(() => jest.useRealTimers());

test('usa la copia y entra una sola vez aunque se pidan varias fotos juntas', async () => {
  await Promise.all([load.pull('a.jpg', 'x'), load.pull('b.jpg', 'y')]);
  expect(mockNet.asked).toEqual(['https://emisora.test/copia/a.jpg?k=llave1', 'https://emisora.test/copia/b.jpg?k=llave1']);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(mockNet.cloud).toBe(0);
});

test('lo temporal nunca pasa por la emisora', async () => {
  await load.pull('a.jpg', 'x', true);
  expect(await load.streamUrl('v.mp4', true)).toBe('https://nube.test/v.mp4');
  expect(fetch).not.toHaveBeenCalled();
  expect(mockNet.asked).toEqual([]);
  expect(mockNet.cloud).toBe(1);
});

test('si todavía no la tiene usa la nube, y sigue preguntando por las demás', async () => {
  mockNet.replies = [{ status: 404 }];
  await load.pull('a.jpg', 'x');
  await load.pull('b.jpg', 'x');
  expect(mockNet.asked).toHaveLength(2);
  expect(mockNet.cloud).toBe(1);
});

test('apagada o atascada: pasa a la nube y no vuelve a hacer esperar en cinco minutos', async () => {
  mockNet.replies = ['cuelga'];
  const first = load.pull('a.jpg', 'x');
  await jest.advanceTimersByTimeAsync(4_100);
  await first;
  expect(mockNet.cancelled).toBe(1);
  await load.pull('b.jpg', 'x');
  expect(mockNet.asked).toHaveLength(1);
  expect(mockNet.cloud).toBe(2);
  await jest.advanceTimersByTimeAsync(5 * 60_000);
  await load.pull('c.jpg', 'x');
  expect(mockNet.asked).toHaveLength(2);
  expect(mockNet.cloud).toBe(2);
});

test('si la emisora se reinició entra otra vez; si la rechaza, no insiste', async () => {
  mockNet.replies = [{ status: 401 }];
  await load.pull('a.jpg', 'x');
  expect(mockNet.asked[1]).toContain('k=llave2');
  expect(mockNet.cloud).toBe(0);
  copy.clearCopy();
  enters.push(403);
  await load.pull('b.jpg', 'x');
  await jest.advanceTimersByTimeAsync(30 * 60_000);
  await load.pull('c.jpg', 'x');
  expect(mockNet.asked).toHaveLength(2);
  expect(mockNet.cloud).toBe(2);
});

test('videos: enlace de la copia si la tiene, si no el de la nube', async () => {
  expect(await load.streamUrl('v.mp4', false)).toBe('https://emisora.test/copia/v.mp4?k=llave1');
  head = 404;
  expect(await load.streamUrl('v.mp4', false)).toBe('https://nube.test/v.mp4');
});

test('al cerrar sesión se olvida la llave', async () => {
  await load.pull('a.jpg', 'x');
  copy.clearCopy();
  mockNet.signedOut = true;
  await load.pull('b.jpg', 'x');
  expect(mockNet.asked).toHaveLength(1);
  expect(mockNet.cloud).toBe(1);
});
