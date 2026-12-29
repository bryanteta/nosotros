// En vivo: la app entra con la sesión, se recupera si la emisora se reinicia y nunca enseña un enlace sin permiso.
const mockAuth = { token: 'sesion' as string | null };
jest.mock('../config/emisora', () => ({ EMISORA: { url: 'https://emisora.test' } }));
jest.mock('../services/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: mockAuth.token ? { access_token: mockAuth.token } : null } }) } },
}));

type Reply = number | object | 'falla';
let entries: number[];
let states: Reply[];
let asked: string[];
let camera: typeof import('../services/camera');
beforeEach(() => {
  jest.resetModules();
  mockAuth.token = 'sesion';
  entries = [];
  states = [];
  asked = [];
  let n = 0;
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    asked.push(url);
    if (url.endsWith('/entrar')) {
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer sesion');
      const status = entries.shift() ?? 200;
      n += 1;
      return { status, ok: status === 200, json: async () => ({ key: 'llave' + n }) };
    }
    const r = states.shift() ?? { on: true, ready: true, dark: '', problem: '' };
    if (r === 'falla') throw new Error('sin red');
    return typeof r === 'number' ? { status: r, ok: false } : { status: 200, ok: true, json: async () => r };
  }) as never;
  camera = require('../services/camera');
});

test('entra una sola vez y da el enlace del video', async () => {
  const view = await camera.lookCamera();
  expect(view).toEqual({ kind: 'on', ready: true, dark: '', problem: '', live: 'https://emisora.test/camara/vivo.ts?k=llave1', chunks: 'https://emisora.test/camara/vivo.m3u8?k=llave1' });
  await camera.lookCamera();
  expect(asked.filter((u) => u.endsWith('/entrar'))).toHaveLength(1);
});

test('si la emisora se reinició, entra otra vez', async () => {
  await camera.lookCamera();
  states = [401];
  expect(await camera.lookCamera()).toMatchObject({ kind: 'on', live: expect.stringContaining('llave2') });
  states = [401, 401];
  expect(await camera.lookCamera()).toEqual({ kind: 'down' });
});

test('apagada, sin respuesta, sin cámara y rechazada', async () => {
  states = [{ on: false }, 'falla', 503, 404, { raro: 1 }];
  for (const kind of ['off', 'down', 'down', 'down', 'off']) expect(await camera.lookCamera()).toEqual({ kind });
  camera.clearCamera();
  entries = [403];
  expect(await camera.lookCamera()).toEqual({ kind: 'denied' });
  mockAuth.token = null;
  expect(await camera.lookCamera()).toEqual({ kind: 'down' });
});

test('si se atrasa, acelera un poco; si es mucho, vuelve a empezar', () => {
  expect([0.3, 1, 1.5, 3, 6, 8].map(camera.catchUp)).toEqual([1, 1, 1.1, 1.25, 1.25, 'restart']);
});

test('al cerrar sesión se olvida la llave', async () => {
  await camera.lookCamera();
  camera.clearCamera();
  mockAuth.token = null;
  const before = asked.length;
  expect(await camera.lookCamera()).toEqual({ kind: 'down' });
  expect(asked).toHaveLength(before);
});
