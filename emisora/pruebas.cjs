// node emisora/pruebas.cjs — con audio inventado, un Supabase falso y una carpeta temporal.
'use strict';
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { WebSocket } = require('ws');
const { createRoom, EMPTY_MS, LEAD } = require('./sala.cjs');
const { createCopy } = require('./copia.cjs');
const { fromName } = require('./biblioteca.cjs');

const flush = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
};

/** Reloj inventado: los temporizadores corren cuando se les dice */
function clock() {
  let t = 1_000_000;
  let id = 0;
  const jobs = new Map();
  return {
    now: () => t,
    later: (f, ms) => (jobs.set((id += 1), { f, at: t + Math.max(0, ms) }), id),
    cancel: (x) => jobs.delete(x),
    async go(ms) {
      const end = t + ms;
      for (;;) {
        const due = [...jobs].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        jobs.delete(due[0]);
        t = Math.max(t, due[1].at);
        due[1].f();
        await flush();
      }
      t = end;
    },
  };
}

async function roomTests() {
  const c = clock();
  const gone = new Set();
  const make = (saved) =>
    createRoom({
      ...c, saved, has: (id) => !gone.has(id) && /^[a-e]$/.test(id), onChange: () => undefined,
      prepare: async (id) => (id === 'e' ? Promise.reject(new Error('dañada')) : { seconds: { a: 100, b: 50, c: 30, d: 20 }[id] }),
    });
  const r = make();
  const now = () => r.snapshot();
  const send = async (name, o, by = 'ana') => (assert.ok(r.command(name, o, by)), flush());
  r.audience(1);

  // Lo primero que se agrega empieza, con margen para que llegue a los dos
  await send('add', { ids: ['a', 'b', 'zzz', 5, 'c'] });
  assert.equal(now().current.id, 'a');
  assert.equal(now().current.by, 'ana');
  assert.deepEqual(now().queue.map((x) => x.id), ['b', 'c']);
  assert.equal(now().at, c.now() + LEAD.song);
  assert.equal(r.position(), 0);
  await c.go(LEAD.song);
  await c.go(10_000);
  assert.equal(r.position(), 10);

  // Pausar conserva el punto; seguir continúa desde ahí
  await send('pause', {});
  await c.go(60_000);
  assert.equal(r.position(), 10);
  await send('play', {});
  await c.go(LEAD.play + 2_000);
  assert.equal(r.position(), 12);

  // Adelantar: con límites y sin aceptar basura
  await send('seek', { pos: 1e9 });
  assert.equal(now().pos, 99.5);
  for (const pos of [NaN, 'x', undefined, null]) await send('seek', { pos });
  assert.equal(now().pos, 99.5);
  await send('seek', { pos: -5 });
  assert.equal(now().pos, 0);

  // Al terminar pasa sola a la siguiente, y al final se detiene
  await c.go(LEAD.seek + 100_000 + 1);
  assert.equal(now().current.id, 'b');
  await c.go(LEAD.song + 50_000 + 1);
  assert.equal(now().current.id, 'c');
  await c.go(LEAD.song + 30_000 + 1);
  assert.equal(now().current, null);
  assert.equal(now().playing, false);

  // Anterior: recupera la última; si va avanzada, reinicia
  await send('prev', {});
  assert.equal(now().current.id, 'c');
  await c.go(LEAD.song + 10_000);
  await send('prev', {});
  assert.equal(now().current.id, 'c');
  assert.equal(now().pos, 0);
  await send('prev', {});
  assert.equal(now().current.id, 'b');
  assert.deepEqual(now().queue.map((x) => x.id), ['c'], 'la que sonaba queda como siguiente');

  // Cola: saltar, quitar, subir, vaciar
  await send('add', { ids: ['a', 'd'] }, 'luis');
  const q = (id) => now().queue.find((x) => x.id === id).q;
  await send('top', { q: q('d') });
  assert.deepEqual(now().queue.map((x) => x.id), ['d', 'c', 'a']);
  await send('remove', { q: q('c') });
  await send('remove', { q: 9999 });
  await send('jump', { q: q('a') });
  assert.equal(now().current.id, 'a');
  assert.deepEqual(now().queue.map((x) => [x.id, x.by]), [['d', 'luis']]);
  await send('now', { id: 'b' });
  assert.equal(now().current.id, 'b');
  assert.equal(now().queue.length, 1, 'poner una ya no borra la cola');

  // Archivo dañado o borrado: se salta
  await send('clear', {});
  await send('add', { ids: ['e', 'd', 'c'] });
  gone.add('d');
  await send('next', {});
  assert.equal(now().current.id, 'c');

  // Pedir dos canciones seguidas: solo gana la última
  void r.command('now', { id: 'a' }, 'ana');
  void r.command('now', { id: 'b' }, 'luis');
  await flush();
  assert.equal(now().current.id, 'b');
  assert.equal(now().current.seconds, 50);

  // Nadie escuchando: se pausa donde iba; si alguien vuelve antes, no
  await c.go(LEAD.song);
  r.audience(0);
  await c.go(EMPTY_MS / 2);
  r.audience(1);
  assert.equal(now().playing, true);
  await send('seek', { pos: 0 });
  await send('now', { id: 'a' });
  await c.go(LEAD.song);
  r.audience(0);
  await c.go(EMPTY_MS + 1);
  assert.equal(now().playing, false);
  assert.equal(now().pos, EMPTY_MS / 1000);

  // Reinicio: vuelve en pausa, en el mismo punto
  const again = make(JSON.parse(JSON.stringify(r.persist())));
  assert.equal(again.snapshot().current.id, 'a');
  assert.equal(again.snapshot().pos, EMPTY_MS / 1000);
  assert.equal(again.snapshot().playing, false);

  // Órdenes inventadas
  for (const bad of ['constructor', '__proto__', 'toString', 'stop', 'x']) assert.equal(r.command(bad, {}, 'ana'), false);
  await send('add', { ids: Array(2000).fill('a') });
  assert.ok(now().queue.length <= 500);

  assert.deepEqual(fromName('x/03 - Luna_Nueva - Mi canción.mp3'), { artist: 'Luna Nueva', title: 'Mi canción' });
  assert.deepEqual(fromName('99 globos.mp3'), { artist: '', title: 'globos' });
}

const COUPLE = '44444444-4444-4444-4444-444444444444';
const token = (n, exp) => `x.${Buffer.from(JSON.stringify({ sub: 'user-' + n, exp })).toString('base64url')}.y`;
const inAnHour = () => Math.floor(Date.now() / 1000) + 3_600;

/** Tablas y archivos de una nube falsa. Se niega a todo lo que no sea leer. */
function fakeCloud() {
  const ana = '11111111-1111-1111-1111-111111111111';
  const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  const cloud = { tables: { chat_messages: [], chat_stickers: [], instant_photos: [] }, files: new Map(), asked: [], writes: 0, broken: '', page: 2 };
  cloud.path = (n, ext = 'jpg') => `${COUPLE}/${ana}/${id(n)}.${ext}`;
  cloud.message = (n, type, more = {}) => {
    const ext = { image: 'jpg', video: 'mp4', voice: 'm4a' }[type];
    const m = { id: id(n), message_type: type, media_path: cloud.path(n, ext), media_meta: {}, deleted_at: null, expires_at: null, once_only: false, ...more };
    cloud.tables.chat_messages.push(m);
    cloud.files.set(m.media_path, Buffer.from(`archivo ${n} `.repeat(200)));
    return m;
  };
  cloud.serve = (q, r) => {
    const u = new URL(q.url, 'http://x');
    if (q.method !== 'GET') {
      cloud.writes += 1;
      return r.writeHead(405).end();
    }
    const table = u.pathname.replace('/rest/v1/', '');
    if (cloud.tables[table]) {
      if (cloud.broken === table) return r.writeHead(500).end();
      let rows = [...cloud.tables[table]].sort((a, b) => a.id.localeCompare(b.id));
      for (const [k, v] of u.searchParams) {
        if (['select', 'order', 'limit'].includes(k)) continue;
        const test = { 'is.null': (x) => x === null, 'not.is.null': (x) => x !== null, 'is.false': (x) => x === false }[v] ?? ((x) => x > v.slice(3));
        rows = rows.filter((x) => test(x[k]));
      }
      return r.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(rows.slice(0, cloud.page)));
    }
    const name = u.pathname.replace('/storage/v1/object/authenticated/chat-private/', '').replace(/^\/img\//, 'img/');
    cloud.asked.push(name);
    if (name.startsWith('img/') && q.headers.authorization) return r.writeHead(400).end();
    const file = cloud.files.get(name);
    if (!file) return r.writeHead(404).end();
    if (cloud.broken === name) {
      r.writeHead(200, { 'Content-Length': file.length }).write(file.subarray(0, 50));
      return setTimeout(() => r.destroy(), 20);
    }
    return r.writeHead(200, { 'Content-Length': file.length }).end(file);
  };
  return cloud;
}

async function copyTests() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nosotros-copia-'));
  const cloud = fakeCloud();
  const web = http.createServer(cloud.serve);
  await new Promise((ok) => web.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${web.address().port}`;
  const log = [];
  const make = (more) => createCopy({ state: dir, url, apikey: 'x', photos: url + '/img/', reserve: 0, grace: 0, say: (...a) => log.push(a.join(' ')), ...more });
  let copy = make();
  const has = (name) => copy.find(name) !== null;
  try {
    const photo = cloud.message(1, 'image', { media_meta: { mini: true } });
    const mini = photo.media_path.replace('.jpg', '-mini.jpg');
    cloud.files.set(mini, Buffer.from('mini'));
    const video = cloud.message(2, 'video');
    const voice = cloud.message(3, 'voice');
    const soon = cloud.message(4, 'image', { expires_at: '2030-01-01' });
    const once = cloud.message(5, 'image', { once_only: true });
    const sticker = cloud.path(6, 'webp').replace(/([^/]+)$/, 'stickers/$1');
    cloud.tables.chat_stickers.push({ id: 's1', path: sticker });
    cloud.files.set(sticker, Buffer.from('sticker'));
    cloud.tables.instant_photos.push({ id: '00000000-0000-0000-0000-0000000000aa', image_url: url + '/img/a.jpg' });
    cloud.tables.instant_photos.push({ id: '00000000-0000-0000-0000-0000000000bb', image_url: 'http://127.0.0.1:1/ajena.jpg' });
    cloud.files.set('img/a.jpg', Buffer.from('instantánea'));
    // Rutas inventadas nunca llegan al disco
    cloud.tables.chat_messages.push({ ...photo, id: '99999999-0000-0000-0000-000000000000', media_path: '../../fuera.jpg' });

    // Sin sesión no se pide nada
    await copy.run();
    assert.equal(cloud.asked.length, 0);

    // Copia todo lo permanente, idéntico, aunque una descarga se corte a la mitad
    cloud.broken = video.media_path;
    copy.offer(token(1, inAnHour()));
    await copy.run();
    assert.equal(copy.status().failed, 1);
    assert.equal(has(video.media_path), false, 'una descarga cortada no cuenta');
    cloud.broken = '';
    await copy.run();
    const all = [photo.media_path, mini, video.media_path, voice.media_path, sticker];
    for (const name of all) assert.deepEqual(fs.readFileSync(copy.find(name).file), cloud.files.get(name), name);
    assert.equal(fs.readFileSync(copy.find('fotos/00000000-0000-0000-0000-0000000000aa.jpg').file, 'utf8'), 'instantánea');
    assert.equal(copy.status().files, 6);
    assert.equal(copy.status().pending, 0);
    for (const m of [soon, once]) assert.ok(!cloud.asked.includes(m.media_path), 'lo temporal ni se pide');
    assert.equal(fs.existsSync(path.join(dir, '..', 'fuera.jpg')), false);
    for (const bad of ['../copia.json', 'fotos/../../copia.json', '', 'fotos/x.exe', '/etc/passwd']) assert.equal(copy.find(bad), null);

    // La siguiente vuelta no baja nada otra vez; un archivo dañado se repone
    const before = cloud.asked.length;
    await copy.run();
    assert.equal(cloud.asked.length, before);
    fs.writeFileSync(copy.find(voice.media_path).file, 'roto');
    assert.equal(has(voice.media_path), false);
    await copy.run();
    assert.ok(has(voice.media_path));

    // Reinicio: conserva lo copiado
    copy.stop();
    copy = make({ grace: 300 });
    assert.equal(copy.status().files, 6);
    copy.offer(token(2, inAnHour()));
    await copy.run();

    // Una lista que falla no borra nada
    cloud.broken = 'chat_stickers';
    cloud.tables.chat_messages.splice(0, 1);
    await copy.run();
    assert.ok(has(photo.media_path));
    cloud.broken = '';
    // Borrado en la app: deja de servirse enseguida, y del disco se va tras el margen
    const { file } = copy.find(photo.media_path);
    await copy.run();
    assert.equal(has(photo.media_path) || has(mini), false);
    assert.ok(fs.existsSync(file));
    await new Promise((ok) => setTimeout(ok, 320));
    await copy.run();
    assert.equal(fs.existsSync(file), false);
    assert.ok(has(video.media_path));

    // Si de golpe desaparece casi todo, no se borra
    for (let n = 100; n < 130; n += 1) cloud.message(n, 'image');
    cloud.page = 500;
    await copy.run();
    const kept = copy.find(cloud.path(110)).file;
    const rows = cloud.tables.chat_messages;
    cloud.tables.chat_messages = [];
    await copy.run();
    await new Promise((ok) => setTimeout(ok, 320));
    await copy.run();
    assert.ok(copy.status().held > 20 && fs.existsSync(kept));
    cloud.tables.chat_messages = rows;
    await copy.run();
    assert.ok(has(cloud.path(110)) && copy.status().held === 0);

    // Sin espacio se detiene
    copy.stop();
    copy = make({ reserve: 1e18 });
    cloud.message(200, 'image');
    copy.offer(token(1, inAnHour()));
    await copy.run();
    assert.equal(copy.status().full, true);
    assert.equal(has(cloud.path(200)), false);

    assert.equal(cloud.writes, 0, 'en la nube no se escribe ni se borra nada');
    assert.ok(!log.join().includes(COUPLE), 'los registros no llevan rutas');
  } finally {
    copy.stop();
    web.closeAllConnections();
    web.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

async function serverTests() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nosotros-musica-'));
  const music = path.join(dir, 'musica');
  fs.mkdirSync(path.join(music, 'Álbum'), { recursive: true });
  const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
  const tone = (hz, s) => ['-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=${s}`];
  ff(...tone(440, 12), '-metadata', 'title=Canción ñ', '-metadata', 'artist=Ana', '-q:a', '9', path.join(music, 'uno.mp3'));
  ff(...tone(660, 8), path.join(music, 'Álbum', 'Luis - Sin etiquetas.flac'));
  ff('-f', 'lavfi', '-i', 'color=c=teal:s=900x900', '-frames:v', '1', path.join(music, 'Álbum', 'cover.jpg'));
  fs.writeFileSync(path.join(music, 'roto.mp3'), 'esto no es audio');
  fs.writeFileSync(path.join(music, 'secreto.txt'), 'no');

  // Supabase falso: 1 y 2 son la pareja; 3 es de otra; 9 tiene la sesión vencida
  const cloud = fakeCloud();
  const picture = cloud.message(1, 'image').media_path;
  const fake = http.createServer((q, r) => {
    if (q.method === 'GET') return cloud.serve(q, r);
    const raw = (q.headers.authorization ?? '').split('.')[1] ?? '';
    const n = JSON.parse(Buffer.from(raw, 'base64url').toString() || '{}').sub;
    if (!n || n === 'user-9') return r.writeHead(401).end();
    return r.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(n === 'user-3' ? 'otra' : COUPLE));
  });
  await new Promise((ok) => fake.listen(0, '127.0.0.1', ok));
  // Cámara falsa: apunta qué le piden
  const looked = [];
  let filming = true;
  let onAir = null;
  const webcam = http.createServer((q, r) => {
    looked.push(q.url);
    if (q.url === '/estado') return r.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ on: filming }));
    if (!filming) return r.writeHead(409).end();
    if (q.url === '/vivo.ts') {
      r.writeHead(200, { 'Content-Type': 'video/mp2t' }).write('uno');
      onAir = r;
      return r.on('close', () => (onAir = null));
    }
    if (q.url === '/vivo.m3u8') return r.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' }).end('#EXTM3U\n#EXTINF:2.000,\n41.ts\n#EXTINF:2.000,\n42.ts\n');
    return q.url === '/42.ts' ? r.writeHead(200, { 'Content-Type': 'video/mp2t' }).end('tramo') : r.writeHead(404).end();
  });
  await new Promise((ok) => webcam.listen(0, '127.0.0.1', ok));
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const child = spawn(process.execPath, [path.join(__dirname, 'servidor.cjs')], {
    env: { ...process.env, PUERTO: String(port), MUSICA: music, ESTADO: path.join(dir, 'estado'), PAREJA: COUPLE, CAMARA: `http://127.0.0.1:${webcam.address().port}`, SUPABASE_KEY: 'x', SUPABASE_URL: `http://127.0.0.1:${fake.address().port}` },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  const base = `http://127.0.0.1:${port}`;
  const until = async (f, what) => {
    for (let i = 0; i < 300; i += 1) {
      const v = await f();
      if (v) return v;
      await new Promise((ok) => setTimeout(ok, 30));
    }
    throw new Error('No llegó: ' + what + '\n' + output);
  };
  const open = [];
  const connect = (hello) =>
    new Promise((ok) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/sala`);
      open.push(ws);
      const c = { ws, got: [], code: 0, send: (o) => ws.send(JSON.stringify(o)), last: (t) => c.got.filter((m) => m.t === t).at(-1) };
      ws.on('open', () => hello && c.send(hello));
      ws.on('message', (d) => {
        c.got.push(JSON.parse(d));
        if (c.last('room')) ok(c);
      });
      ws.on('close', (code) => ((c.code = code), ok(c)));
      ws.on('error', () => undefined);
      if (!hello) ws.on('open', () => ok(c));
    });

  try {
    await until(() => /Canciones: 2/.test(output), 'lectura de 2 canciones (la rota se ignora)');

    // Entrada
    assert.equal((await connect({ t: 'hello', token: token(3) })).code, 4403, 'otra pareja no entra');
    assert.equal((await connect({ t: 'hello', token: token(9) })).code, 4403, 'sesión vencida no entra');
    assert.equal((await connect({ t: 'hello', key: 'inventada' })).code, 4401);
    assert.equal((await connect({ t: 'hello' })).code, 4401);
    const mute = await connect();
    mute.send({ t: 'play' });
    mute.send({ t: 'ping', c: 1 });
    for (const p of ['/canciones', '/canciones?k=x', '/audio/0123456789abcdef', '/portada/0123456789abcdef?k='])
      assert.equal((await fetch(base + p)).status, 401, p);
    assert.equal(await (await fetch(base + '/salud')).text(), 'ok');
    assert.equal((await fetch(base + '/salud', { method: 'POST' })).status, 405);

    // Copia de fotos: solo con una entrada válida
    const enter = (t) => fetch(base + '/entrar', { method: 'POST', headers: t ? { Authorization: `Bearer ${t}` } : {} });
    for (const t of [null, 'x', token(3), token(9)]) assert.equal((await enter(t)).status, 403, 'entrada rechazada');
    const pass = (await (await enter(token(1, inAnHour()))).json()).key;
    const shot = await until(async () => {
      const r = await fetch(`${base}/copia/${picture}?k=${pass}`);
      return r.status === 200 && r;
    }, 'copia de la foto');
    assert.equal(shot.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(Buffer.from(await shot.arrayBuffer()), cloud.files.get(picture));
    assert.equal((await fetch(`${base}/copia/${picture}?k=${pass}`, { headers: { Range: 'bytes=0-9' } })).status, 206);
    for (const p of [`/copia/${picture}`, `/copia/${picture}?k=x`, '/copia']) assert.equal((await fetch(base + p)).status, 401, p);
    for (const p of ['..%2Fcopia.json', 'copia.json', picture.replace('.jpg', '.mp4')]) assert.equal((await fetch(`${base}/copia/${p}?k=${pass}`)).status, 404, p);
    assert.equal((await (await fetch(`${base}/copia?k=${pass}`)).json()).files, 1);

    // Cámara: sin una entrada válida no se le pregunta nada; con ella, solo mirar
    for (const p of ['estado', 'vivo.m3u8', 'vivo.ts', '42.ts']) for (const k of ['', '?k=x']) assert.equal((await fetch(`${base}/camara/${p}${k}`)).status, 401, p);
    assert.equal(looked.length, 0, 'nadie sin sesión llega a la cámara');
    const film = (p, o) => fetch(`${base}/camara/${p}?k=${pass}`, o);
    assert.deepEqual(await (await film('estado')).json(), { on: true });
    const lines = (await (await film('vivo.m3u8')).text()).split('\n');
    assert.deepEqual(lines.filter((l) => l.includes('.ts')), [`41.ts?k=${pass}`, `42.ts?k=${pass}`]);
    assert.equal(await (await fetch(`${base}/camara/${lines[4]}`)).text(), 'tramo');
    assert.equal((await film('41.ts')).status, 404);
    // Seguido: cada parte llega en cuanto sale, y al colgar la app se suelta la cámara
    const stop = new AbortController();
    const reader = (await film('vivo.ts', { signal: stop.signal })).body.getReader();
    const next = async () => Buffer.from((await reader.read()).value).toString();
    assert.equal(await next(), 'uno');
    onAir.write('dos');
    assert.equal(await next(), 'dos');
    stop.abort();
    await until(() => onAir === null, 'fin de la transmisión');
    looked.length = 0;
    for (const p of ['encender', 'apagar', 'v/x.mp4', 'ahora', '..%2Festado', '42.ts%3Fx', '']) assert.equal((await film(p)).status, 404, p);
    assert.equal((await film('apagar', { method: 'POST' })).status, 405);
    assert.equal(looked.length, 0, 'solo pasa lo permitido');
    filming = false;
    for (const p of ['vivo.m3u8', 'vivo.ts']) assert.equal((await film(p)).status, 409, 'apagada');
    webcam.closeAllConnections();
    webcam.close();
    for (const p of ['estado', 'vivo.ts']) assert.equal((await film(p)).status, 503, 'sin cámara');

    const ana = await connect({ t: 'hello', token: token(1), listening: true });
    const luis = await connect({ t: 'hello', token: token(2), listening: true });
    assert.equal(mute.got.length, 0, 'sin entrar no recibe nada');
    const { key, uid } = ana.last('welcome');
    assert.equal(uid, 'user-1');
    await until(() => ana.last('room').listening.length === 2, 'los dos escuchando');

    // Lista
    const list = await (await fetch(`${base}/canciones?k=${key}`)).json();
    const one = list.songs.find((s) => s.artist === 'Ana');
    const two = list.songs.find((s) => s.artist === 'Luis');
    assert.equal(one.title, 'Canción ñ');
    assert.equal(two.title, 'Sin etiquetas');
    assert.deepEqual(Object.keys(one).sort(), ['album', 'artist', 'id', 'seconds', 'title'], 'sin rutas del disco');

    // Audio por partes y sin salir de la carpeta
    const whole = Buffer.from(await (await fetch(`${base}/audio/${one.id}?k=${key}`)).arrayBuffer());
    const part = await fetch(`${base}/audio/${one.id}?k=${key}`, { headers: { Range: 'bytes=100-199' } });
    assert.equal(part.status, 206);
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), whole.subarray(100, 200));
    const tail = await fetch(`${base}/audio/${one.id}?k=${key}`, { headers: { Range: 'bytes=-50' } });
    assert.deepEqual(Buffer.from(await tail.arrayBuffer()), whole.subarray(-50));
    assert.equal((await fetch(`${base}/audio/${one.id}?k=${key}`, { headers: { Range: 'bytes=999999999-' } })).status, 416);
    for (const p of ['../secreto.txt', '..%2Fsecreto.txt', 'secreto.txt', '0123456789abcdef'])
      assert.equal((await fetch(`${base}/audio/${p}?k=${key}`)).status, 404, p);
    const codec = (data) => {
      const file = path.join(dir, 'copia.m4a');
      fs.writeFileSync(file, data);
      return execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', file]).toString().trim();
    };
    assert.equal(codec(whole), 'mp3', 'el mp3 no se vuelve a comprimir');
    const other = Buffer.from(await (await fetch(`${base}/audio/${two.id}?k=${key}`)).arrayBuffer());
    assert.equal(codec(other), 'aac');

    // Portadas
    const cover = await fetch(`${base}/portada/${two.id}?k=${key}`);
    assert.equal(cover.headers.get('content-type'), 'image/jpeg');
    assert.ok((await cover.arrayBuffer()).byteLength < 60_000);
    assert.equal((await fetch(`${base}/portada/${one.id}?k=${key}`)).status, 404);

    // Órdenes: llegan a los dos con la misma hora
    ana.send({ t: 'add', ids: [one.id, two.id] });
    const playing = (c) => until(() => c.last('room').room.playing && c.last('room'), 'sonando');
    const [a, b] = await Promise.all([playing(ana), playing(luis)]);
    assert.equal(a.room.at, b.room.at);
    assert.equal(a.room.current.id, one.id);
    assert.equal(a.room.current.title, 'Canción ñ');
    assert.ok(Math.abs(a.room.current.seconds - 12) < 0.2);
    // El segundo aviso le llega a cada uno con su propia anticipación
    const cued = (c) => until(() => c.got.find((x) => x.why === 'start'), 'segundo aviso');
    luis.send({ t: 'lag', ms: 100 });
    luis.send({ t: 'seek', pos: 1 });
    await until(() => ana.last('room').room.pos === 1, 'salto');
    const luisKey = luis.last('welcome').key;
    ana.got.length = luis.got.length = 0;
    const [early, late] = await Promise.all([cued(ana), cued(luis)]);
    assert.ok(late.s - early.s > 90 && late.room.at - late.s > 50, `anticipación ${late.s - early.s} ms`);
    luis.send({ t: 'pause' });
    await until(() => ana.last('room').room.playing === false, 'pausa de Luis en el teléfono de Ana');
    ana.send({ t: 'ping', c: 7 });
    assert.equal((await until(() => ana.last('pong'), 'pong')).c, 7);

    // Corte breve: sigue contando como presente y vuelve con su llave, sin pedir la sesión otra vez
    luis.ws.terminate();
    await until(() => luis.code, 'corte');
    const back = await connect({ t: 'hello', key: luisKey, listening: true });
    assert.equal(back.last('welcome').uid, 'user-2');
    assert.equal(back.last('room').listening.length, 2);
    back.send({ t: 'listen', on: false });
    await until(() => ana.last('room').listening.length === 1, 'Luis dejó de escuchar');

    // Basura: cierra esa conexión y el servicio sigue vivo
    const junk = await connect({ t: 'hello', token: token(2) });
    junk.ws.send('{no');
    await until(() => junk.code === 1003, 'cierre por basura');
    const huge = await connect({ t: 'hello', token: token(2) });
    huge.ws.send('x'.repeat(50_000));
    await until(() => huge.code === 1009, 'cierre por tamaño');
    assert.equal(await (await fetch(base + '/salud')).text(), 'ok');

    // Canción nueva: aparece sola
    ff(...tone(880, 3), path.join(music, 'Eva - Nueva.mp3'));
    await until(() => ana.last('library'), 'aviso de canción nueva');
    assert.ok(!output.includes(key) && !output.includes(pass) && !output.includes(token(1).slice(0, 20)), 'los registros no llevan llaves ni sesiones');
  } finally {
    open.forEach((w) => w.terminate());
    const over = new Promise((ok) => child.on('exit', ok));
    child.kill();
    await over;
    webcam.closeAllConnections();
    webcam.close();
    fake.closeAllConnections();
    fake.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

Promise.all([roomTests(), copyTests(), serverTests()]).then(
  () => console.log('OK · emisora: sala, cola, reloj, entrada, archivos, conexiones y copia de fotos'),
  (e) => {
    console.error(e);
    process.exitCode = 1;
  },
);
