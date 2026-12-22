/**
 * El chat real (useChat, useGallery, cola y subidas) contra un Supabase falso con 5.000 mensajes
 * inventados: npm run test:integracion. No usa la red ni datos de verdad.
 */
import { spawn, type ChildProcess } from 'child_process';
import http from 'http';
import path from 'path';
import React from 'react';
import { AppState } from 'react-native';
// @ts-expect-error el paquete no trae tipos y solo se usa aquí
import renderer, { act } from 'react-test-renderer';

const PORT = 54801;
const ME = '11111111-1111-4111-8111-111111111111';
const PARTNER = '22222222-2222-4222-8222-222222222222';
const COUPLE = '33333333-3333-4333-8333-333333333333';
const mockNet = { back: new Set<() => void>() };

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../services/network', () => ({
  onBackOnline: (l: () => void) => {
    mockNet.back.add(l);
    return () => mockNet.back.delete(l);
  },
  networkKind: () => 'wifi',
}));
jest.mock('../services/mediaFiles', () => ({ forgetMedia: jest.fn() }));
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  manipulateAsync: async (uri: string) => ({ uri: uri + '.lista' }),
}));
jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  getInfoAsync: async (uri: string) => ({ exists: uri.startsWith('file:///galeria/'), size: 300_000 }),
  makeDirectoryAsync: async () => undefined,
  moveAsync: async () => undefined,
  copyAsync: async () => undefined,
  deleteAsync: async () => undefined,
  readDirectoryAsync: async () => [],
}));
/** fetch mínimo sobre http de Node, para que los cortes sean cortes de conexión de verdad */
const mockRequest = (url: string, init: any = {}): Promise<any> =>
  new Promise((ok, no) => {
    const h: Record<string, string> = {};
    new Headers(init.headers).forEach((v: string, k: string) => (h[k] = v));
    const req = http.request(url, { method: init.method ?? 'GET', headers: h, agent: false }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (c) => parts.push(c));
      res.on('error', no);
      res.on('end', () => {
        const text = Buffer.concat(parts).toString();
        const status = res.statusCode ?? 0;
        ok({
          ok: status < 300, status, statusText: '', text: async () => text, json: async () => JSON.parse(text),
          headers: { get: (k: string) => (res.headers[k.toLowerCase()] as string) ?? null },
        });
      });
    });
    req.on('error', () => no(new TypeError('Network request failed')));
    init.signal?.addEventListener('abort', () => (req.destroy(), no(new Error('Aborted'))));
    req.end(init.body);
  });
jest.mock('../services/supabase', () => {
  const { createClient } = require('@supabase/supabase-js');
  const { timedFetch } = require('../services/timedFetch');
  return {
    supabase: createClient('http://127.0.0.1:54801', 'prueba', {
      global: { fetch: timedFetch((u: string, i: unknown) => mockRequest(String(u), i)) },
      auth: { persistSession: false, autoRefreshToken: false },
      realtime: { transport: require('ws') },
    }),
  };
});
jest.mock('../services/chatMedia', () => ({
  MAX_BYTES: 50 * 1024 * 1024,
  upload: async (_uri: string, type: string, couple: string, uid: string, signal: AbortSignal, progress: (n: number) => void, _d: unknown, once: boolean, id: string) => {
    const file = `${couple}/${uid}/${id}.jpg`;
    const url = `http://127.0.0.1:54801/storage/v1/object/chat-private/${file}`;
    const r = await mockRequest(url, { method: 'POST', body: Buffer.alloc(300_000), signal });
    // Como en la app: si la respuesta anterior se perdió, el archivo ya está arriba
    if (!r.ok && !/Duplicate/.test(await r.text())) throw new Error('Network request failed');
    progress(100);
    return { media: { type, path: file, once }, clientId: id };
  },
}));

import { fetchGallery, messageNear, searchMessages } from '../services/chat';
import { saveOutbox } from '../services/chatStorage';
import { supabase } from '../services/supabase';
import { uploads } from '../services/uploads';
import { useChat } from '../hooks/useChat';
import { useGallery } from '../hooks/useGallery';

type Chat = ReturnType<typeof useChat>;
let server: ChildProcess;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ctl = async (body: object) => (await mockRequest(`http://127.0.0.1:${PORT}/__ctl`, { method: 'POST', body: JSON.stringify(body) })).json();
async function until(ok: () => boolean, what: string, ms = 9000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('No ocurrió: ' + what);
    await act(async () => void (await sleep(25)));
  }
}
let appState: ((s: string) => void)[] = [];
function open() {
  const box = { chat: null as unknown as Chat, renders: 0, close: () => undefined as void };
  function Probe() {
    box.chat = useChat({ coupleId: COUPLE, uid: ME, partnerId: PARTNER, focused: true, readThrough: 0 });
    box.renders += 1;
    return null;
  }
  let tree: { unmount: () => void };
  act(() => void (tree = renderer.create(<Probe />)));
  box.close = () => act(() => tree.unmount());
  return box;
}
const report = (name: string, value: unknown) => process.stdout.write(`  · ${name}: ${JSON.stringify(value)}\n`);
const file = (n: number) => ({ body: '📷 Foto', upload: { uri: `file:///galeria/${n}.jpg`, type: 'image' as const, once: false } });

beforeAll(async () => {
  // Lo que llega por la red cambia el estado fuera de act(): aquí es lo esperado
  const print = console.error;
  jest.spyOn(console, 'error').mockImplementation((...a) => /not wrapped in act/.test(String(a[0])) || print(...a));
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(AppState, 'currentState', { value: 'active', writable: true });
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, l: (s: string) => void) => {
    appState.push(l);
    return { remove: () => (appState = appState.filter((x) => x !== l)) };
  }) as never);
  server = spawn(process.execPath, [path.join(__dirname, 'servidorFalso.js'), '5000', 'luna', String(PORT)]);
  await new Promise<void>((ok, no) => {
    server.stdout!.on('data', () => ok());
    server.stderr!.on('data', (d) => no(new Error(String(d))));
  });
}, 20_000);
afterAll(async () => {
  await supabase.removeAllChannels();
  supabase.realtime.disconnect();
  server.kill();
});
beforeEach(() => ctl({ reset: true, down: false, delay: 0, kbps: 0, failUploads: 0 }));

test('abre 5.000 mensajes por páginas y llega al primero de todos', async () => {
  const c = open();
  const t = Date.now();
  await until(() => c.chat.messages.length === 50, 'primera página');
  const first = Date.now() - t;
  const oldest = 'aaaaaaaa-0000-4000-8000-000000000001';
  const j = Date.now();
  let result = '';
  await act(async () => void (result = await c.chat.ensureLoaded(oldest)));
  const jump = Date.now() - j;
  expect(result).toBe('ready');
  await until(() => c.chat.messages.length > 4900, 'historial');
  const ids = c.chat.messages.map((m) => m.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toHaveLength(5000);
  report('abrir ms', first);
  report('saltar al mensaje 1 ms', jump);
  report('consultas', (await ctl({})).log['GET rest/v1/chat_messages']);
  c.close();
});

test('entrar y salir rápido 25 veces no deja suscripciones, temporizadores ni oyentes', async () => {
  const c0 = open();
  await until(() => c0.chat.connection === 'online' && c0.chat.messages.length > 0, 'conexión');
  c0.close();
  await act(async () => void (await sleep(300)));
  const listeners = [appState.length, mockNet.back.size, supabase.getChannels().length];
  const warn = jest.spyOn(console, 'warn');
  for (let i = 0; i < 25; i += 1) {
    const c = open();
    await act(async () => void (await sleep(i % 5 === 0 ? 60 : 4)));
    c.close();
  }
  await act(async () => void (await sleep(500)));
  expect([appState.length, mockNet.back.size, supabase.getChannels().length]).toEqual(listeners);
  expect(warn).not.toHaveBeenCalled();
  warn.mockRestore();
  report('oyentes de app, de red y canales al final', listeners);
});

test('modo avión: lo escrito espera, sale en orden al volver y sin duplicados', async () => {
  const c = open();
  await until(() => c.chat.connection === 'online' && c.chat.messages.length > 0, 'conexión');
  const before = (await ctl({ down: true })).total;
  act(() => ['uno', 'dos', 'tres'].forEach((x) => c.chat.send(x, null)));
  await until(() => c.chat.connection === 'offline', 'aviso de sin conexión');
  expect(c.chat.messages.slice(0, 3).map((m) => m.status)).toEqual(['pending', 'pending', 'pending']);
  // Mientras tanto la pareja escribe
  await ctl({ down: false, partner: 2 });
  act(() => mockNet.back.forEach((l) => l()));
  await until(() => c.chat.messages.slice(0, 5).every((m) => m.status === 'sent'), 'envío al volver');
  const s = await ctl({ last: 5 });
  expect(s.last.map((x: string[]) => x[3])).toEqual(['uno', 'dos', 'tres']);
  expect(s.total).toBe(before + 5);
  c.close();
});

test('una conexión que se queda muda (WiFi → datos) no bloquea la cola', async () => {
  const c = open();
  await until(() => c.chat.connection === 'online' && c.chat.messages.length > 0, 'conexión');
  await ctl({ delay: 3000 });
  act(() => void c.chat.send('lento', null));
  await act(async () => void (await sleep(100)));
  // Lo escrito mientras el anterior sigue en vuelo también sale
  act(() => void c.chat.send('detrás', null));
  await ctl({ delay: 0 });
  await until(() => c.chat.messages.slice(0, 2).every((m) => m.status === 'sent'), 'los dos enviados');
  expect(c.chat.messages.slice(0, 2).map((m) => m.body)).toEqual(['detrás', 'lento']);
  c.close();
});

test('seis archivos a la vez: máximo dos subiendo, en orden y sin repetir', async () => {
  const c = open();
  await until(() => c.chat.connection === 'online' && c.chat.messages.length > 0, 'conexión');
  await ctl({ kbps: 900 });
  act(() => c.chat.sendFiles([1, 2, 3, 4, 5, 6].map(file), null));
  expect(c.chat.messages.filter((m) => m.upload)).toHaveLength(6);
  act(() => void c.chat.send('texto entre fotos', null));
  await until(() => c.chat.messages[0].status === 'sent' && c.chat.messages.slice(0, 7).every((m) => m.status === 'sent'), 'seis archivos', 15_000);
  const s = await ctl({});
  expect(s.maxParallel).toBe(2);
  expect(s.uploads).toBe(6);
  report('subidas simultáneas máximas', s.maxParallel);
  c.close();
}, 20_000);

test('cancelar una subida no envía nada; una fallida se reintenta sin volver a elegirla', async () => {
  const c = open();
  await until(() => c.chat.connection === 'online' && c.chat.messages.length > 0, 'conexión');
  const total = (await ctl({ kbps: 100 })).total;
  act(() => c.chat.sendFiles([file(7)], null));
  const id = c.chat.messages.find((m) => m.upload)!.clientId;
  await until(() => uploads.state(id)?.stage === 'uploading', 'subiendo');
  act(() => c.chat.discard(id));
  expect(c.chat.messages.some((m) => m.clientId === id)).toBe(false);
  await act(async () => void (await sleep(400)));
  expect((await ctl({ kbps: 0, failUploads: 1 })).total).toBe(total);
  act(() => c.chat.sendFiles([file(8)], null));
  const other = c.chat.messages.find((m) => m.upload)!.clientId;
  await until(() => ['retrying', 'failed'].includes(uploads.state(other)?.stage ?? ''), 'fallo');
  await ctl({ failUploads: 0 });
  act(() => c.chat.retry(other));
  await until(() => c.chat.messages.find((m) => m.clientId === other)?.status === 'sent', 'reintento');
  c.close();
}, 20_000);

test('de tres fotos fallidas se reintenta solo la última: sale sin esperar a las otras', async () => {
  const c = open();
  await until(() => c.chat.connection === 'online' && c.chat.messages.length > 0, 'conexión');
  const total = (await ctl({ failUploads: 1 })).total;
  act(() => c.chat.sendFiles([11, 12, 13].map((n) => ({ ...file(n), upload: { ...file(n).upload, batch: 'g' } })), null));
  const ids = c.chat.messages.filter((m) => m.upload).map((m) => m.clientId);
  // Se saltan las esperas entre intentos, sin tocar las que ya se rindieron
  for (let i = 0; i < 60 && !ids.every((id) => uploads.state(id)?.stage === 'failed'); i += 1) {
    await act(async () => void (await sleep(40)));
    ids.forEach((id) => uploads.state(id)?.stage === 'retrying' && uploads.retry({ clientId: id } as never));
  }
  await until(() => ids.every((id) => uploads.state(id)?.stage === 'failed'), 'las tres fallidas');
  await ctl({ failUploads: 0 });
  act(() => c.chat.retry(ids[0]));
  await until(() => c.chat.messages.find((m) => m.clientId === ids[0])?.status === 'sent', 'la reintentada');
  expect((await ctl({})).total).toBe(total + 1);
  act(() => ids.slice(1).forEach((id) => c.chat.discard(id)));
  c.close();
}, 20_000);

test('salir del chat con una subida en marcha: el mensaje llega una sola vez', async () => {
  const c = open();
  await until(() => c.chat.connection === 'online' && c.chat.messages.length > 0, 'conexión');
  const total = (await ctl({ kbps: 500 })).total;
  act(() => c.chat.sendFiles([file(9)], null));
  const id = c.chat.messages.find((m) => m.upload)!.clientId;
  await until(() => uploads.state(id)?.stage === 'uploading', 'subiendo');
  c.close();
  await act(async () => void (await sleep(1500)));
  expect((await ctl({})).total).toBe(total + 1);
  const back = open();
  await until(() => back.chat.messages.find((m) => m.clientId === id)?.status === 'sent', 'ya enviado al volver');
  expect(back.chat.messages.filter((m) => m.clientId === id)).toHaveLength(1);
  expect((await ctl({})).total).toBe(total + 1);
  back.close();
}, 20_000);

test('la app se cerró con una foto en cola: al abrir se envía', async () => {
  await saveOutbox(ME, COUPLE, [
    { clientId: 'pendiente-1', coupleId: COUPLE, senderId: ME, ...file(10), replyToId: null, createdAt: Date.now(), attempts: 0 },
  ]);
  const c = open();
  await until(() => c.chat.messages.find((m) => m.clientId === 'pendiente-1')?.status === 'sent', 'foto en cola');
  c.close();
});

test('en segundo plano llegan 80 mensajes: al volver no falta ninguno', async () => {
  const c = open();
  await until(() => c.chat.connection === 'online' && c.chat.messages.length > 0, 'conexión');
  const newest = c.chat.messages[0].createdAt;
  await ctl({ down: true });
  await until(() => c.chat.connection === 'offline', 'corte');
  await ctl({ down: false, partner: 80 });
  act(() => appState.forEach((l) => l('active')));
  await until(() => c.chat.messages.filter((m) => m.createdAt > newest).length === 80, 'los 80');
  c.close();
});

test('búsqueda por fecha', async () => {
  const c = open();
  await until(() => c.chat.messages.length >= 50, 'mensajes');
  const d = new Date(Date.now() - 10 * 864e5);
  const day = { from: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), to: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() };
  const hit = await messageNear(COUPLE, day, () => true);
  expect(hit?.exact).toBe(true);
  expect(hit!.message.createdAt).toBeGreaterThanOrEqual(day.from);
  const list = await searchMessages(COUPLE, 'amor', undefined, false, day);
  expect(list.length).toBeGreaterThan(0);
  expect(list.every((m) => m.createdAt >= day.from && m.createdAt < day.to && /amor/.test(m.body ?? ''))).toBe(true);
  const far = await messageNear(COUPLE, { from: 1_000_000_000_000, to: 1_000_086_400_000 }, () => true);
  expect(far).toMatchObject({ exact: false, message: { id: 'aaaaaaaa-0000-4000-8000-000000000001' } });
  c.close();
});

test('galería: todo el contenido, por páginas y sin lo que no debe estar', async () => {
  for (const kind of ['image', 'video', 'voice', 'link'] as const) {
    let g = null as unknown as ReturnType<typeof useGallery>;
    const Probe = () => ((g = useGallery(COUPLE, ME, kind, kind === 'image' || kind === 'video' ? 3 : 1)), null);
    let tree: { unmount: () => void };
    act(() => void (tree = renderer.create(<Probe />)));
    await until(() => !g.loading, 'primera página de ' + kind);
    expect(g.error).toBeNull();
    let pages = 1;
    while (g.more && pages < 40) {
      act(() => g.loadMore());
      await until(() => !g.loading, 'página de ' + kind);
      pages += 1;
    }
    const items = g.rows.flatMap((r) => (r.kind === 'tiles' ? r.items : r.kind === 'item' ? [r.item] : []));
    expect(new Set(items.map((i) => i.key)).size).toBe(items.length);
    expect(items.every((i) => !i.message.deletedAt && !i.message.media?.once)).toBe(true);
    report(kind, { elementos: items.length, páginas: pages });
    act(() => tree.unmount());
  }
  await ctl({ down: true });
  await expect(fetchGallery(COUPLE, 'image', null, 5)).rejects.toThrow();
}, 20_000);
