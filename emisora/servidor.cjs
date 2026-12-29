// "Nuestra música": sirve las canciones de esta computadora y mantiene sincronizados los dos teléfonos.
// No guarda contraseñas. Quién entra lo decide el inicio de sesión de Nosotros (ver entrar()).
'use strict';
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { gzipSync } = require('node:zlib');
const { WebSocketServer } = require('ws');
const { createLibrary } = require('./biblioteca.cjs');
const { createRoom } = require('./sala.cjs');
const { createCopy } = require('./copia.cjs');

const env = (name, fallback) => {
  const v = process.env[name] ?? fallback;
  if (v === undefined) throw new Error(`Falta ${name} en la configuración`);
  return v;
};
const PORT = Number(env('PUERTO', '4600'));
const HOST = env('DIRECCION', '127.0.0.1');
const MUSIC = path.resolve(env('MUSICA', '/srv/musica'));
const STATE = path.resolve(env('ESTADO', '/var/lib/nosotros-musica'));
const SUPABASE_URL = env('SUPABASE_URL');
const SUPABASE_KEY = env('SUPABASE_KEY');
/** Id de la única pareja que puede entrar. Vacío: no entra nadie */
const COUPLE = env('PAREJA', '');
/** Copia de fotos y videos en este disco: si | no */
const COPY = env('COPIAR', 'si') === 'si';
/** Cámara de esta computadora (camara/camara.cjs), por su puerta de solo mirar. Vacío: no hay */
const CAMERA = env('CAMARA', 'http://127.0.0.1:4800');

const KEY_MS = 24 * 3_600_000;
const HELLO_MS = 8_000;
const BEAT_MS = 20_000;
const MAX_SOCKETS = 24;
const RECONNECT_MS = 30_000;

const say = (...a) => console.log(...a);
fs.mkdirSync(STATE, { recursive: true });

// ─── Entrada ─────────────────────────────────────────────────────────────────
/** llave de sesión -> { uid, until }. Solo en memoria: al reiniciar se vuelve a pedir la sesión */
const keys = new Map();
let checks = [];

/** Supabase valida la firma del token y responde a qué pareja pertenece; aquí no se guarda */
async function identify(token) {
  if (typeof token !== 'string' || token.length > 5_000) return null;
  const t = Date.now();
  checks = checks.filter((x) => t - x < 60_000);
  if (checks.length >= 60) return null;
  checks.push(t);
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/my_couple_id`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(8_000),
  });
  if (r.status === 401 || r.status === 403) return null;
  if (!r.ok) throw new Error(`Supabase respondió ${r.status}`);
  const couple = await r.json();
  // Sin pareja configurada también se rechaza; el registro dice cuál es, para poder configurarla
  if (!COUPLE || couple !== COUPLE) {
    say(`Entrada rechazada: la pareja ${String(couple).slice(0, 40)} no es la configurada`);
    return null;
  }
  const { sub } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
  if (typeof sub !== 'string') return null;
  copy?.offer(token);
  return sub;
}
function newKey(uid) {
  const key = randomBytes(24).toString('base64url');
  keys.set(key, { uid, until: Date.now() + KEY_MS });
  return key;
}
function owner(key) {
  const k = typeof key === 'string' ? keys.get(key) : undefined;
  if (!k) return null;
  if (k.until > Date.now()) return k.uid;
  keys.delete(key);
  return null;
}

const copy = COPY
  ? createCopy({ state: STATE, url: SUPABASE_URL, apikey: SUPABASE_KEY, photos: process.env.COPIAR_FOTOS_DE, say })
  : null;

// ─── Sala ────────────────────────────────────────────────────────────────────
const roomFile = path.join(STATE, 'sala.json');
let saved;
try {
  saved = JSON.parse(fs.readFileSync(roomFile, 'utf8'));
} catch {
  // primera vez
}
const people = new Set(); // { socket, uid, key, listening, lag, cue }
const leaving = new Map(); // uid -> temporizador: quien se corta un momento sigue contando

const library = createLibrary({ music: MUSIC, state: STATE, onChange: () => cast({ t: 'library', rev: library.rev }) });
const room = createRoom({
  prepare: library.prepare,
  has: library.has,
  saved,
  onChange: () => {
    sendRoom('change');
    for (const p of people) cue(p);
    saveSoon();
  },
});

function send(socket, o) {
  if (socket.readyState === 1) socket.send(JSON.stringify(o));
}
function cast(o) {
  const text = JSON.stringify(o);
  for (const p of people) if (p.socket.readyState === 1) p.socket.send(text);
}
const listeners = () => [...new Set([...[...people].filter((p) => p.listening).map((p) => p.uid), ...leaving.keys()])];
const roomMessage = (why) => {
  const now = room.snapshot();
  // La que suena lleva su título: el teléfono la muestra aunque no tenga la lista
  const current = now.current && { ...library.get(now.current.id), ...now.current };
  return { t: 'room', why, s: Date.now(), room: { ...now, current }, listening: listeners() };
};
const sendRoom = (why) => cast(roomMessage(why));
/**
 * Segundo aviso, un poco antes de la hora de empezar: con la pantalla apagada el teléfono no puede
 * esperar por su cuenta. La anticipación es lo que ese teléfono tarda en recibirlo y en oírse.
 */
function cue(person) {
  clearTimeout(person.cue);
  const { playing, at } = room.snapshot();
  const wait = at - Date.now();
  if (playing && person.listening && wait > 0) person.cue = setTimeout(() => send(person.socket, roomMessage('start')), Math.max(0, wait - person.lag));
}
const lagOf = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(400, v)) : 250);
function audience() {
  room.audience(listeners().length);
  sendRoom('people');
}
let saving;
function saveNow() {
  clearTimeout(saving);
  saving = undefined;
  fs.writeFileSync(roomFile + '.tmp', JSON.stringify(room.persist()));
  fs.renameSync(roomFile + '.tmp', roomFile);
}
function saveSoon() {
  saving ??= setTimeout(() => {
    try {
      saveNow();
    } catch (e) {
      say('No se pudo guardar la sala:', e.message);
    }
  }, 1_000);
}

// ─── Archivos ────────────────────────────────────────────────────────────────
function sendFile(req, res, file, type) {
  const size = fs.statSync(file).size;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  let from = 0;
  let to = size - 1;
  if (m && (m[1] || m[2])) {
    if (m[1]) {
      from = Number(m[1]);
      if (m[2]) to = Math.min(to, Number(m[2]));
    } else from = Math.max(0, size - Number(m[2]));
    if (from > to) return res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
    res.writeHead(206, { 'Content-Range': `bytes ${from}-${to}/${size}`, 'Content-Length': to - from + 1, 'Content-Type': type, 'Accept-Ranges': 'bytes' });
  } else res.writeHead(200, { 'Content-Length': size, 'Content-Type': type, 'Accept-Ranges': 'bytes' });
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(file, { start: from, end: to });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  return stream.pipe(res);
}

// ─── Cámara ──────────────────────────────────────────────────────────────────
/** Pasa el estado, la lista o un tramo de video. La lista lleva la llave de quien pregunta en cada enlace */
async function camera(res, what, key) {
  const r = await fetch(`${CAMERA}/${what}`, { signal: AbortSignal.timeout(5_000) }).catch(() => null);
  if (!r) return res.writeHead(503).end();
  if (!r.ok) return res.writeHead(r.status === 409 ? 409 : 404).end();
  let body = Buffer.from(await r.arrayBuffer());
  if (what === 'vivo.m3u8') body = Buffer.from(body.toString().replace(/^\d+\.ts$/gm, `$&?k=${encodeURIComponent(key)}`));
  return res.writeHead(200, { 'Content-Type': r.headers.get('content-type') ?? 'application/octet-stream', 'Content-Length': body.length }).end(body);
}

/** Video seguido: pasa tal cual va llegando, hasta que cuelgue cualquiera de los dos */
function cameraStream(res) {
  const ask = http.get(`${CAMERA}/vivo.ts`, { timeout: 10_000 }, (r) => {
    if (r.statusCode !== 200) {
      r.resume();
      return res.writeHead(r.statusCode === 409 ? 409 : 404).end();
    }
    res.socket?.setNoDelay(true);
    res.writeHead(200, { 'Content-Type': 'video/mp2t' });
    r.on('error', () => res.destroy());
    return r.pipe(res);
  });
  ask.on('timeout', () => ask.destroy());
  ask.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(503).end()));
  res.on('close', () => ask.destroy());
}

const server = http.createServer({ headersTimeout: 10_000, requestTimeout: 30_000 }, async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const deny = (code) => res.writeHead(code).end();
  try {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST' && url.pathname === '/entrar') {
      req.resume();
      const uid = await identify(/^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]);
      if (!uid) return deny(403);
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ key: newKey(uid) }));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return deny(405);
    if (url.pathname === '/salud') return res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
    if (!owner(url.searchParams.get('k'))) return deny(401);
    if (url.pathname === '/canciones') {
      const body = gzipSync(JSON.stringify({ rev: library.rev, songs: library.list() }));
      return res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Content-Length': body.length }).end(body);
    }
    if (url.pathname === '/copia') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(copy?.status() ?? null));
    if (url.pathname.startsWith('/copia/')) {
      const hit = copy?.find(url.pathname.slice('/copia/'.length));
      return hit ? sendFile(req, res, hit.file, hit.type) : deny(404);
    }
    if (CAMERA && url.pathname === '/camara/vivo.ts') return req.method === 'GET' ? cameraStream(res) : deny(405);
    const view = CAMERA && /^\/camara\/(estado|vivo\.m3u8|\d{1,8}\.ts)$/.exec(url.pathname)?.[1];
    if (view) return await camera(res, view, url.searchParams.get('k'));
    const [, kind, id] = /^\/(audio|portada)\/([0-9a-f]{16})$/.exec(url.pathname) ?? [];
    if (kind === 'audio') {
      const made = await library.prepare(id);
      return made ? sendFile(req, res, made.file, 'audio/mp4') : deny(404);
    }
    if (kind === 'portada') {
      const file = await library.cover(id);
      return file ? sendFile(req, res, file, 'image/jpeg') : deny(404);
    }
    return deny(404);
  } catch (e) {
    say('Error al atender:', e.message);
    if (!res.headersSent) return deny(500);
    return res.destroy();
  }
});

// ─── Conexiones ──────────────────────────────────────────────────────────────
const wss = new WebSocketServer({ server, path: '/sala', maxPayload: 32 * 1024, perMessageDeflate: false });
wss.on('error', () => undefined);
wss.on('connection', (socket) => {
  if (wss.clients.size > MAX_SOCKETS) return socket.close(1013);
  let person = null;
  let asking = false;
  let spent = 0;
  let since = Date.now();
  socket.alive = true;
  const hurry = setTimeout(() => socket.close(4408), HELLO_MS);
  socket.on('pong', () => (socket.alive = true));
  socket.on('error', () => undefined);

  const leave = () => {
    if (!person) return;
    people.delete(person);
    clearTimeout(person.cue);
    const { uid, listening } = person;
    person = null;
    if (!listening || [...people].some((p) => p.uid === uid && p.listening)) return;
    clearTimeout(leaving.get(uid));
    leaving.set(uid, setTimeout(() => {
      leaving.delete(uid);
      audience();
    }, RECONNECT_MS));
  };
  socket.on('close', () => {
    clearTimeout(hurry);
    leave();
  });

  socket.on('message', async (data) => {
    if (Date.now() - since > 10_000) {
      since = Date.now();
      spent = 0;
    }
    spent += 1;
    if (spent > 200) return socket.close(1008);
    let m;
    try {
      m = JSON.parse(data);
    } catch {
      return socket.close(1003);
    }
    if (m === null || typeof m !== 'object') return socket.close(1003);

    if (!person) {
      if (m.t !== 'hello' || asking) return undefined;
      asking = true;
      let uid = owner(m.key);
      let key = m.key;
      try {
        if (!uid && m.token) {
          uid = await identify(m.token);
          key = uid && newKey(uid);
        }
      } catch (e) {
        say('No se pudo comprobar la sesión:', e.message);
        return socket.close(1011);
      }
      clearTimeout(hurry);
      // 4401 con llave vencida: el teléfono vuelve a entrar con su sesión
      if (!uid) return socket.close(m.token ? 4403 : 4401);
      if (socket.readyState !== 1) return undefined;
      person = { socket, uid, key, listening: m.listening === true, lag: lagOf(m.lag) };
      people.add(person);
      if (person.listening) {
        clearTimeout(leaving.get(uid));
        leaving.delete(uid);
      }
      send(socket, { t: 'welcome', key, uid, rev: library.rev });
      return person.listening ? audience() : send(socket, roomMessage('hello'));
    }
    if (m.t === 'ping') return send(socket, { t: 'pong', c: m.c, s: Date.now() });
    if (m.t === 'lag') return void (person.lag = lagOf(m.ms));
    if (m.t === 'listen') {
      person.listening = m.on === true;
      cue(person);
      if (!person.listening) {
        clearTimeout(leaving.get(person.uid));
        leaving.delete(person.uid);
      }
      return audience();
    }
    if (typeof m.t === 'string') room.command(m.t, m, person.uid);
    return undefined;
  });
});

const beat = setInterval(() => {
  const t = Date.now();
  for (const [k, v] of keys) if (v.until < t) keys.delete(k);
  for (const p of people) if (keys.has(p.key)) keys.get(p.key).until = t + KEY_MS;
  for (const s of wss.clients) {
    if (!s.alive) {
      s.terminate();
      continue;
    }
    s.alive = false;
    s.ping();
  }
  // Despierta al teléfono aunque no suene nada: así nota si se cayó la conexión
  cast({ t: 'beat', s: t });
}, BEAT_MS);

// Canciones nuevas: al copiar varias se espera a que terminen
let rescan;
try {
  fs.watch(MUSIC, { recursive: true }, () => {
    clearTimeout(rescan);
    rescan = setTimeout(() => void library.scan().catch((e) => say('Lectura:', e.message)), 5_000);
  }).on('error', () => undefined);
} catch {
  // sin avisos del sistema queda la revisión periódica
}
const periodic = setInterval(() => void library.scan().catch(() => undefined), 10 * 60_000);

function quit() {
  clearInterval(beat);
  clearInterval(periodic);
  try {
    saveNow();
  } catch {
    // se pierde solo la posición
  }
  room.stop();
  copy?.stop();
  process.exit(0);
}
process.on('SIGTERM', quit);
process.on('SIGINT', quit);

server.listen(PORT, HOST, () => say(`Escuchando en ${HOST}:${PORT}`));
library.scan().then(
  () => say(`Canciones: ${library.list().length}`),
  (e) => say('No se pudo leer la música:', e.message),
);
