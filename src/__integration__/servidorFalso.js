// Supabase falso, solo para pruebas locales con datos inventados. Escucha solo en 127.0.0.1.
// Uso: node servidorFalso.js [mensajes] [avatar] [puerto]
const http = require('http'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { encode } = require('fast-png');
const N = +(process.argv[2] || 5000), PORT = +(process.argv[4] || 54777);
const ME = '11111111-1111-4111-8111-111111111111', PA = '22222222-2222-4222-8222-222222222222', CO = '33333333-3333-4333-8333-333333333333';
const iso = (ms) => new Date(ms).toISOString();
const uuid = (n) => 'aaaaaaaa-0000-4000-8000-' + String(n).padStart(12, '0');
const words = 'hola amor cómo vas hoy te mando un abrazo enorme nos vemos al rato cuando salga del trabajo qué quieres cenar'.split(' ');
const files = new Map();
const pics = Array.from({ length: 12 }, (_, k) => {
  const w = 480, h = 360, d = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 3; d[i] = (x / 2 + k * 40) & 255; d[i + 1] = (y / 2 + k * 70) & 255; d[i + 2] = 120 + ((x ^ y) & 63); }
  return Buffer.from(encode({ width: w, height: h, data: d, channels: 3 }));
});
const now = Date.now(), msgs = [];
for (let i = 1; i <= N; i++) {
  const at = now - 60_000 - (N - i) * 13 * 60_000; const mine = (i * 7) % 5 < 2; const sender = mine ? ME : PA;
  const m = { id: uuid(i), client_message_id: 'seed' + i, couple_id: CO, sender_id: sender, message_type: 'text', body: `#${i} ` + words.slice(i % 9, (i % 9) + 3 + (i % 8)).join(' '), media_path: null, media_meta: null, reply_to_id: null, once_only: false, created_at: iso(at), updated_at: iso(at), edited_at: null, deleted_at: null, opened_at: null, expires_at: null };
  if (i % 11 === 0) Object.assign(m, { message_type: 'image', body: '📷 Foto', media_path: `${CO}/${sender}/seed${i}.jpg`, media_meta: { mini: true } });
  else if (i % 37 === 0) Object.assign(m, { message_type: 'video', body: '🎥 Video', media_path: `${CO}/${sender}/seed${i}.mp4`, media_meta: { duration: 14 } });
  else if (i % 23 === 0) Object.assign(m, { message_type: 'voice', body: '🎙 Nota de voz', media_path: `${CO}/${sender}/seed${i}.m4a`, media_meta: { duration: 7 } });
  else if (i % 41 === 0) m.body = `#${i} mira https://ejemplo.com/receta/${i} qué rico`;
  else if (i % 53 === 0) { m.deleted_at = m.created_at; m.body = null; }
  else if (i % 17 === 0 && i > 60) m.reply_to_id = uuid(i - 45);
  if (i === N - 22) Object.assign(m, { once_only: true, body: '① Foto', message_type: 'image', media_path: `${CO}/${sender}/seed${i}.jpg`, media_meta: null, expires_at: iso(now + 864e5) });
  msgs.push(m);
}
const profile = (id, name, avatar) => ({ id, display_name: name, email: name + '@ejemplo.test', photo_url: null, couple_id: CO, avatar_id: avatar, current_mood: 'happy', mood_text: '', mood_updated_at: iso(now), push_token: null, notification_privacy: 'full', capture_protection: 'off', created_at: iso(now) });
const T = {
  profiles: [profile(ME, 'Prueba', process.argv[3] || 'luna'), profile(PA, 'Pareja', process.argv[3] || 'luna')],
  couples: [{ id: CO, invite_code: 'X', user1_id: ME, user2_id: PA, anniversary_date: '2024-02-14', created_at: iso(now) }],
  chat_messages: msgs, chat_reactions: [], chat_hidden_messages: [], chat_favorites: [], chat_preferences: [],
  chat_read_state: [{ user_id: ME, couple_id: CO, last_read_at: iso(now), last_delivered_at: iso(now) }, { user_id: PA, couple_id: CO, last_read_at: iso(now - 36e5), last_delivered_at: iso(now) }],
};
for (let i = 5; i <= N; i += 29) T.chat_reactions.push({ message_id: uuid(i), user_id: i % 2 ? ME : PA, couple_id: CO, emoji: '❤️' });
const st = { requests: 0, down: false, delay: 0, kbps: 0, log: {}, uploads: 0, maxParallel: 0, dup: 0, failUploads: 0 };
let nowUp = 0;
const socks = new Set();
// ── PostgREST mínimo
const val = (v) => (v === 'null' ? null : v === 'true' ? true : v === 'false' ? false : v);
const cmp = (a, b) => { const t = Date.parse(b); if (typeof a === 'string' && /^\d{4}-\d\d-\d\dT/.test(a) && t) { const x = Date.parse(a); return x < t ? -1 : x > t ? 1 : 0; } return a < b ? -1 : a > b ? 1 : 0; };
function test(row, col, expr) {
  let not = false; if (expr.startsWith('not.')) { not = true; expr = expr.slice(4); }
  const i = expr.indexOf('.'), op = expr.slice(0, i), raw = expr.slice(i + 1), a = row[col]; let r;
  if (op === 'eq') r = String(a) === raw || (typeof a === 'string' && cmp(a, raw) === 0); else if (op === 'neq') r = String(a) !== raw; else if (op === 'is') r = (a ?? null) === val(raw);
  else if (op === 'in') r = raw.slice(1, -1).split(',').map((s) => s.replace(/"/g, '')).includes(String(a));
  else if (op === 'ilike') r = new RegExp('^' + raw.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/[%*]/g, '[\\s\\S]*') + '$', 'i').test(a ?? '');
  else if (a == null) r = false; else { const c = cmp(a, raw); r = { lt: c < 0, lte: c <= 0, gt: c > 0, gte: c >= 0 }[op]; }
  if (r === undefined) throw Error('op ' + op); return not ? !r : r;
}
const split = (s) => { const o = []; let d = 0, c = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { o.push(c); c = ''; } else c += ch; } o.push(c); return o; };
const logic = (row, kind, s) => split(s.replace(/^\(|\)$/g, '')).map((p) => { const m = /^(and|or)(\(.*\))$/.exec(p); if (m) return logic(row, m[1], m[2]); const i = p.indexOf('.'); return test(row, p.slice(0, i), p.slice(i + 1)); })[kind === 'or' ? 'some' : 'every'](Boolean);
function rows(table, q) {
  let r = T[table] ?? []; const lim = +(q.get('limit') ?? 1000), off = +(q.get('offset') ?? 0);
  for (const [k, v] of q) { if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(k)) continue; r = r.filter((x) => (k === 'or' || k === 'and' ? logic(x, k, v) : test(x, k, v))); }
  if (table === 'chat_messages') r = r.filter((x) => !x.expires_at || Date.parse(x.expires_at) > Date.now());
  const o = (q.get('order') ?? '').split(',').filter(Boolean).map((s) => s.split('.'));
  if (o.length) r = [...r].sort((a, b) => { for (const [c, d] of o) { const n = cmp(a[c], b[c]); if (n) return d === 'desc' ? -n : n; } return 0; });
  return r.slice(off, off + lim);
}
function emit(table, type, record) {
  for (const s of socks) for (const [topic, j] of s.joins) { const ids = j.filter((c) => c.table === table && (c.event === '*' || c.event === type)).map((c) => c.id); if (ids.length) s.send(JSON.stringify([null, null, topic, 'postgres_changes', { ids, data: { schema: 'public', table, commit_timestamp: iso(Date.now()), type, columns: Object.keys(record).map((name) => ({ name, type: 'text' })), record, old_record: {}, errors: null } }])); }
}
let seq = N;
const add = (m) => { const at = iso(Date.now()); const row = { id: uuid(++seq), message_type: 'text', media_path: null, media_meta: null, reply_to_id: null, once_only: !!m.media_meta?.once, edited_at: null, deleted_at: null, opened_at: null, expires_at: null, ...m, created_at: at, updated_at: at }; T.chat_messages.push(row); emit('chat_messages', 'INSERT', row); return row; };
const session = () => { const exp = Math.floor(Date.now() / 1000) + 3600; const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'); return { access_token: `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ sub: ME, exp, role: 'authenticated' })}.x`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user: { id: ME, aud: 'authenticated', role: 'authenticated', email: 'prueba@ejemplo.test', app_metadata: {}, user_metadata: {}, created_at: iso(now) } }; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function body(req, slow) { const parts = []; let n = 0; for await (const c of req) { parts.push(c); n += c.length; if (slow && st.kbps) await wait(c.length / 1024 / st.kbps * 1000); } return Buffer.concat(parts); }
const tus = new Map();
const srv = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'); const p = u.pathname; const q = u.searchParams;
  const out = (code, data, h = {}) => { const b = Buffer.isBuffer(data) ? data : Buffer.from(data === undefined ? '' : JSON.stringify(data)); res.writeHead(code, { 'content-type': Buffer.isBuffer(data) ? 'image/png' : 'application/json', 'content-length': b.length, ...h }); res.end(b); };
  try {
    if (p === '/__ctl') {
      const c = JSON.parse((await body(req)).toString() || '{}');
      if (c.reset) Object.assign(st, { requests: 0, log: {}, uploads: 0, maxParallel: 0, dup: 0 });
      for (const k of ['down', 'delay', 'kbps', 'failUploads']) if (k in c) st[k] = c[k];
      if (c.down) for (const s of socks) s.terminate();
      if (c.partner) for (let i = 0; i < c.partner; i++) { add({ couple_id: CO, sender_id: PA, client_message_id: 'live' + ++seq, body: 'en vivo ' + (i + 1) }); if (c.gap) await wait(c.gap); }
      if (c.read) { const r = T.chat_read_state[1]; r[c.read === 'read' ? 'last_read_at' : 'last_delivered_at'] = iso(Date.now()); r.last_delivered_at = iso(Date.now()); emit('chat_read_state', 'UPDATE', r); }
      if (c.react) { const m = T.chat_messages[T.chat_messages.length - c.react]; const r = { message_id: m.id, user_id: PA, couple_id: CO, emoji: '😍' }; T.chat_reactions.push(r); emit('chat_reactions', 'INSERT', r); }
      const last = T.chat_messages.slice(-(c.last || 0)).filter((m) => c.last && m.sender_id === ME).map((m) => [m.client_message_id.slice(-6), m.message_type, m.once_only, (m.body || '').slice(0, 24), m.reply_to_id && +m.reply_to_id.slice(-12)]);
      return out(200, { ...st, total: T.chat_messages.length, socks: socks.size, last });
    }
    if (st.down) return void req.socket.destroy();
    st.requests++; const key = req.method + ' ' + p.split('/').slice(1, 5).join('/').slice(0, 60); st.log[key] = (st.log[key] || 0) + 1;
    if (st.delay) await wait(st.delay);
    if (p.startsWith('/auth/v1/token')) return out(200, session());
    if (p.startsWith('/auth/v1/user')) return out(200, session().user);
    if (p.startsWith('/rest/v1/rpc/')) {
      const f = p.slice(13), a = JSON.parse((await body(req)).toString() || '{}'), mine = T.chat_read_state[0];
      if (f === 'chat_sync_time') return out(200, iso(Date.now()));
      if (f === 'chat_my_read_at') return out(200, mine.last_read_at);
      if (f === 'chat_unread_count') return out(200, T.chat_messages.filter((m) => m.sender_id === PA && !m.deleted_at && Date.parse(m.created_at) > Date.parse(mine.last_read_at)).length);
      if (f === 'chat_mark') { if (a.read_until && Date.parse(a.read_until) > Date.parse(mine.last_read_at)) { mine.last_read_at = a.read_until; emit('chat_read_state', 'UPDATE', mine); } return out(204); }
      if (f === 'chat_delete_message') { const m = T.chat_messages.find((x) => x.id === a.message_id); Object.assign(m, { body: null, media_path: null, media_meta: null, deleted_at: iso(Date.now()), updated_at: iso(Date.now()) }); emit('chat_messages', 'UPDATE', m); return out(200, null); }
      if (f === 'chat_edit_message') { const m = T.chat_messages.find((x) => x.id === a.message_id); Object.assign(m, { body: a.new_body, edited_at: iso(Date.now()), updated_at: iso(Date.now()) }); emit('chat_messages', 'UPDATE', m); return out(200, null); }
      return out(200, null);
    }
    if (p.startsWith('/rest/v1/')) {
      const t = p.slice(9), one = /vnd\.pgrst\.object/.test(req.headers.accept || '');
      if (req.method === 'GET' || req.method === 'HEAD') { const r = rows(t, q); return one ? (r.length ? out(200, r[0]) : out(406, { code: 'PGRST116', message: '0 rows' })) : out(200, r); }
      const b = JSON.parse((await body(req)).toString() || '{}'); T[t] ??= [];
      if (req.method === 'POST') {
        if (t === 'chat_messages') { if (T[t].some((m) => m.client_message_id === b.client_message_id && m.sender_id === b.sender_id)) { st.dup++; return out(409, { code: '23505', message: 'duplicate key' }); } if (b.media_path && !files.has(b.media_path)) return out(400, { code: 'P0001', message: 'Archivo de chat inválido' }); const m = add(b); return out(201, one ? m : [m]); }
        const r = { created_at: iso(Date.now()), ...b }; T[t].push(r); if (t === 'chat_reactions') emit(t, 'INSERT', r); return out(201, one ? r : [r]);
      }
      const r = rows(t, q); if (req.method === 'PATCH') { r.forEach((x) => { Object.assign(x, b); if (t === 'chat_reactions') emit(t, 'UPDATE', x); }); return out(200, one ? r[0] : r); }
      T[t] = T[t].filter((x) => !r.includes(x)); return out(200, r);
    }
    if (p === '/storage/v1/upload/resumable') { if (st.failUploads) return void req.socket.destroy(); const id = crypto.randomUUID(); const name = Buffer.from(/objectName ([^,]+)/.exec(req.headers['upload-metadata'])[1], 'base64').toString(); tus.set(id, { name, size: +req.headers['upload-length'], off: 0 }); await body(req); return out(201, undefined, { location: `http://127.0.0.1:${PORT}/storage/v1/upload/resumable/${id}` }); }
    if (p.startsWith('/storage/v1/upload/resumable/')) { const f = tus.get(p.split('/').pop()); if (req.method === 'PATCH') { nowUp++; st.maxParallel = Math.max(st.maxParallel, nowUp); try { f.off += (await body(req, true)).length; } finally { nowUp--; } if (f.off >= f.size) { files.set(f.name, pics[0]); st.uploads++; } } return out(204, undefined, { 'upload-offset': String(f.off) }); }
    if (p.startsWith('/storage/v1/object/sign/')) { if (req.method === 'GET') { const name = p.split('/').slice(6).join('/'); const n = +(/seed(\d+)/.exec(name)?.[1] ?? 0); return /\.(mp4|m4a)$/.test(name) ? out(404, {}) : out(200, files.get(name) ?? files.get(name.replace('-mini', '')) ?? pics[n % 12]); } const b = JSON.parse((await body(req)).toString()); return out(200, b.paths.map((path) => ({ path, error: null, signedURL: `/object/sign/chat-private/${path}?token=x` }))); }
    if (p.startsWith('/storage/v1/object/') && req.method === 'POST') {
      if (st.failUploads) return void req.socket.destroy();
      const name = p.split('/').slice(5).join('/'); nowUp++; st.maxParallel = Math.max(st.maxParallel, nowUp); let b; try { b = await body(req, true); } finally { nowUp--; }
      if (files.has(name)) return out(400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
      files.set(name, b); if (!name.includes('-mini')) st.uploads++; return out(200, { Key: name });
    }
    out(404, { message: 'no ' + p });
  } catch (e) { console.log('ERR', req.method, req.url.slice(0, 200), e.message); try { out(500, { message: e.message }); } catch {} }
});
const wss = new WebSocketServer({ server: srv });
wss.on('connection', (s) => {
  if (st.down) return s.terminate(); s.joins = new Map(); socks.add(s); s.on('close', () => socks.delete(s)); s.on('error', () => {});
  let id = 1;
  s.on('message', (raw) => {
    let m; try { m = JSON.parse(raw.toString()); } catch { return; } const [jr, ref, topic, ev, pl] = Array.isArray(m) ? m : [m.join_ref, m.ref, m.topic, m.event, m.payload]; const say = (r, e, x) => s.send(JSON.stringify([jr, r, topic, e, x]));
    if (ev === 'phx_join') { const pc = (pl.config?.postgres_changes ?? []).map((c) => ({ ...c, id: id++ })); s.joins.set(topic, pc); say(ref, 'phx_reply', { status: 'ok', response: { postgres_changes: pc } }); if (pc.length) say(null, 'system', { channel: topic, extension: 'postgres_changes', message: 'Subscribed to PostgreSQL', status: 'ok' }); say(null, 'presence_state', {}); }
    else { if (ev === 'phx_leave') s.joins.delete(topic); say(ref, 'phx_reply', { status: 'ok', response: {} }); }
  });
});
srv.listen(PORT, '127.0.0.1', () => console.log('listo', msgs.length));
