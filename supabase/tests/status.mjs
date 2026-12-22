// Estados temporales (009): permisos, hora del servidor, ocultar, un solo estado y avisos.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
const exec = (s) => db.exec(s);
const rows = async (s) => (await db.query(s)).rows;
const uid = (n) => `'00000000-0000-0000-0000-00000000000${n}'`;
const read = (f) => readFileSync('supabase/' + f + '.sql', 'utf8').replace(/create extension if not exists [^;]+;/g, '');
try {
  await exec(`create role authenticated; create role anon; create role service_role; create schema auth;
grant usage on schema auth to authenticated,anon;
create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('app.uid'),'')::uuid $$;
create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
create schema realtime; create table realtime.messages(extension text);
create function realtime.topic() returns text language sql as $$ select null::text $$; create publication supabase_realtime;
create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text,created_at timestamptz default now());
create schema cron; create function cron.schedule(text,text,text) returns int language sql as $$ select 1 $$;
create schema net; create table net.sent(id serial,body jsonb);
create function net.http_post(url text,headers jsonb,body jsonb) returns int language sql as $$ insert into net.sent(body) values(body) returning id $$;`);
  for (const f of ['schema', 'migrations/20261220_001_chat', 'migrations/20261221_001_notification_privacy', 'migrations/20261221_002_multimedia',
    'migrations/20261221_003_ephemeral', 'migrations/20261222_004_stickers', 'migrations/20261222_005_capture_shared', 'migrations/20261223_006_presence',
    'migrations/20261224_007_miniatures', 'migrations/20261225_008_message_info'])
    await exec(read(f));
  await exec(`insert into auth.users(id) values (${uid(1)}),(${uid(2)}),(${uid(3)}),(${uid(5)});
insert into couples(id,user1_id,user2_id) values (${uid(4)},${uid(1)},${uid(2)}),(${uid(6)},${uid(3)},${uid(5)});
update profiles set couple_id=${uid(4)},push_token='ExponentPushToken[x'||right(id::text,1)||']',display_name='Ana Paz' where id in (${uid(1)},${uid(2)});
update profiles set couple_id=${uid(6)} where id in (${uid(3)},${uid(5)});`);
  const migration = read('migrations/20261226_009_status');
  await exec(migration);
  await exec(migration);
  await exec(`set app.uid=''; set role authenticated`);
  const login = (n) => exec(`set app.uid=${uid(n)}`);
  const admin = async (s) => {
    await exec('reset role');
    const r = await rows(s);
    await exec('set role authenticated');
    return r;
  };
  const set = (minutes, o = {}) =>
    db.query('select status_set($1,$2,$3,$4,$5,$6)', [o.preset ?? null, o.emoji ?? '🥰', o.body ?? 'Quiero mimos', minutes, !!o.hidden, !!o.announce]);
  const see = async () => (await rows('select * from status_get()')).map((r) => r.body);
  const sent = () => admin('select body from net.sent order by id');
  const freeAlerts = () => admin('update couple_status set notified_at=null returning 1 x');

  // Compartir y duración con la hora del servidor
  await login(1);
  for (const m of [30, 60, 240, 480, 1440]) {
    await set(m, { preset: 'cuddles' });
    const [r] = await rows('select left_ms from status_get()');
    assert.ok(Math.abs(r.left_ms - m * 60_000) < 5_000, String(m));
  }
  await set(null);
  assert.equal((await rows('select left_ms from status_get()'))[0].left_ms, null);
  assert.equal((await admin('select count(*)::int n from couple_status'))[0].n, 1, 'solo lo vigente');
  await login(2);
  assert.deepEqual(await see(), ['Quiero mimos']);

  // Validación
  await login(1);
  await set(60, { emoji: '👩🏽‍❤️‍💋‍👨🏻', body: 'ñ'.repeat(60) });
  await set(60, { emoji: '1️⃣' });
  for (const [m, o] of [[60, { body: 'x'.repeat(61) }], [60, { body: '   ' }], [60, { emoji: 'hola' }], [60, { emoji: '' }], [45, {}], [-30, {}], [60, { preset: 'NO VALE' }]])
    await assert.rejects(set(m, o));
  assert.deepEqual(await see(), ['Quiero mimos'], 'un intento no válido conserva el anterior');

  // Editar conservando el vencimiento
  await admin(`update couple_status set expires_at=now()+interval '7 minutes' returning 1`);
  await set(0, { body: 'Editado' });
  const [kept] = await rows('select left_ms,body from status_get()');
  assert.ok(kept.body === 'Editado' && kept.left_ms <= 420_000 && kept.left_ms > 400_000);

  // Ocultar: lo sigue viendo su autor, nunca la pareja
  await set(60, { hidden: true, body: 'Secreto', announce: true });
  assert.deepEqual(await see(), ['Secreto']);
  await login(2);
  assert.deepEqual(await see(), []);
  assert.equal((await sent()).length, 0, 'lo oculto no avisa');

  // Contenido inaccesible sin la función; nadie escribe directamente
  for (const s of ['select * from couple_status', 'select body from couple_status', 'select hidden from couple_status', 'update couple_status set rev=9',
    'delete from couple_status', `insert into couple_status(user_id,couple_id) values(${uid(2)},${uid(4)})`, 'select status_sweep()'])
    await assert.rejects(exec(s), /permission denied/, s);
  assert.equal((await rows('select user_id,couple_id,rev from couple_status')).length, 1);
  await login(3);
  assert.equal((await rows('select user_id,couple_id,rev from couple_status')).length, 0, 'otra pareja no ve ni la señal');
  assert.deepEqual(await see(), []);
  await exec(`reset role; set role anon`);
  await assert.rejects(exec('select * from status_get()'), /permission denied/);
  await assert.rejects(exec('select status_clear()'), /permission denied/);
  await exec('reset role; set role authenticated');

  // Caducidad
  await login(1);
  await set(30);
  await login(3);
  await set(30, { body: 'Otra pareja' });
  await admin(`update couple_status set expires_at=now()-interval '1 second' where user_id=${uid(1)} returning 1`);
  await login(2);
  assert.deepEqual(await see(), []);
  await login(1);
  assert.deepEqual(await see(), []);
  await assert.rejects(set(0), /ya terminó/);
  await admin('select status_sweep()');
  const [empty] = await admin(`select emoji,body,preset,set_at,expires_at from couple_status where user_id=${uid(1)}`);
  assert.deepEqual(Object.values(empty), [null, null, null, null, null]);
  await login(3);
  assert.deepEqual(await see(), ['Otra pareja']);

  // Quitarlo borra solo el mío y avisa del cambio
  await login(1);
  await set(null);
  const rev = async () => Number((await rows(`select rev from couple_status where user_id=${uid(1)}`))[0].rev);
  const r0 = await rev();
  await login(2);
  await exec('select status_clear()');
  assert.deepEqual(await see(), ['Quiero mimos']);
  await login(1);
  await exec('select status_clear()');
  assert.deepEqual(await see(), []);
  assert.equal(await rev(), r0 + 1);
  assert.equal((await admin('select count(*)::int n from mood_history'))[0].n, 0, 'no crea historial emocional');

  // Avisos: opcionales, con privacidad y sin repetirse
  await set(60);
  assert.equal((await sent()).length, 0, 'sin pedirlo no avisa');
  await set(60, { announce: true });
  await set(60, { announce: true });
  let all = await sent();
  assert.equal(all.length, 1, 'como mucho uno por minuto');
  assert.equal(all[0].body.title, 'Ana compartió cómo está');
  assert.equal(all[0].body.body, '🥰 Quiero mimos');
  assert.equal(all[0].body.to, 'ExponentPushToken[x2]');
  for (const [level, title] of [['sender', 'Ana'], ['generic', 'Nosotros']]) {
    await freeAlerts();
    await admin(`update profiles set notification_privacy='${level}' where id=${uid(2)} returning 1`);
    await set(60, { announce: true });
    all = await sent();
    const last = all[all.length - 1].body;
    assert.equal(last.title, title);
    assert.ok(!JSON.stringify(last).includes('mimos') && !JSON.stringify(last).includes('🥰'), level);
  }
  const n = all.length;
  await login(2);
  assert.equal((await rows('select announce from status_get()'))[0].announce, true);
  await exec(`insert into chat_preferences(user_id,status_notify) values(auth.uid(),false)`);
  assert.equal((await rows('select announce from status_get()'))[0].announce, false);
  await login(1);
  await freeAlerts();
  await set(60, { announce: true });
  await admin(`update chat_preferences set status_notify=true,muted_until='infinity' returning 1`);
  await set(60, { announce: true });
  assert.equal((await sent()).length, n, 'desactivado o silenciado no avisa');
  await admin(`update chat_preferences set muted_until=null,quiet_start='00:00',quiet_end='23:59:59.9' returning 1`);
  await set(60, { announce: true });
  all = await sent();
  assert.equal(all.at(-1).body.channelId, 'chat_silent');

  // Desvincularse borra los dos
  await exec('select unlink_couple()');
  assert.equal((await admin(`select count(*)::int n from couple_status where couple_id=${uid(4)}`))[0].n, 0);
  await assert.rejects(set(60), /Sin pareja/);
  console.log('OK · estados: permisos, hora del servidor, ocultar, sin historial y avisos');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
}
