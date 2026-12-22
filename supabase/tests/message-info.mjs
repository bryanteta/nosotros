// Información de mensajes (008): entrega, lectura, reproducción, eliminación y privacidad.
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
grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql as $$ select current_setting('app.uid')::uuid $$;
create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
create schema realtime; create table realtime.messages(extension text);
create function realtime.topic() returns text language sql as $$ select null::text $$; create publication supabase_realtime;
create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text,created_at timestamptz default now());
grant usage on schema storage to authenticated; grant insert,select on storage.objects to authenticated;
alter table storage.objects enable row level security;
create schema cron; create function cron.schedule(text,text,text) returns int language sql as $$ select 1 $$;`);
  for (const f of ['schema', 'migrations/20261220_001_chat', 'migrations/20261221_001_notification_privacy', 'migrations/20261221_002_multimedia',
    'migrations/20261221_003_ephemeral', 'migrations/20261222_004_stickers', 'migrations/20261223_006_presence', 'migrations/20261224_007_miniatures'])
    await exec(read(f));
  await exec(`insert into auth.users(id) values (${uid(1)}),(${uid(2)}),(${uid(3)});
insert into couples(id,user1_id,user2_id) values (${uid(4)},${uid(1)},${uid(2)});
update profiles set couple_id=${uid(4)} where id!=${uid(3)}; set role authenticated;`);
  const login = (n) => exec(`set app.uid=${uid(n)}`);
  let k = 0;
  const send = async (type = 'text', once = false) => {
    const client = 'cliente' + String(++k).padStart(4, '0');
    const ext = { image: '.jpg', voice: '.m4a', video: '.mp4' }[type];
    const path = ext && `${uid(4).slice(1, -1)}/${(await rows('select auth.uid() u'))[0].u}/${client}${ext}`;
    if (path) await exec(`insert into storage.objects(bucket_id,name) values('${once ? 'chat-once' : 'chat-private'}','${path}')`);
    await exec(`insert into chat_messages(sender_id,client_message_id,couple_id,body,message_type,media_path,media_meta)
 values(auth.uid(),'${client}',${uid(4)},'x','${type}',${path ? `'${path}'` : 'null'},${once ? `'{"once":true}'` : 'null'})`);
    return (await rows(`select id from chat_messages where client_message_id='${client}'`))[0].id;
  };
  const events = async (id) => (await rows(`select kind from chat_message_events where message_id='${id}' order by kind`)).map((r) => r.kind);
  const all = async () => {
    await exec('reset role');
    const n = (await rows('select * from chat_message_events')).length;
    await exec('set role authenticated');
    return n;
  };
  const mark = (d, r) => exec(`select chat_mark(${d ? 'now()' : 'null'},${r ? 'now()' : 'null'})`);
  const unread = async () => (await rows('select chat_unread_count() n'))[0].n;
  const state = async () => (await rows(`select last_read_at,last_delivered_at from chat_read_state where user_id=${uid(2)}`))[0];

  // Historial: leído antes de la migración
  await login(1);
  const old = await send();
  const oldPhoto = await send('image');
  await login(2);
  await mark(true, true);
  await exec('reset role');
  const migration = read('migrations/20261225_008_message_info');
  await exec(migration);
  await exec(migration);
  await exec('set role authenticated');
  await login(2);
  assert.equal(await unread(), 0);
  await mark(true, true);
  await exec(`select chat_opened('${oldPhoto}')`);
  await login(1);
  assert.deepEqual([await events(old), await events(oldPhoto)], [[], []], 'no se inventan horas históricas');

  // Entrega, lectura y repetición
  const a = await send();
  const photo = await send('image');
  assert.deepEqual(await events(a), []);
  await login(2);
  await mark(true, false);
  await login(1);
  assert.deepEqual(await events(a), ['delivered']);
  await login(2);
  assert.equal(await unread(), 2);
  await mark(false, true);
  assert.equal(await unread(), 0);
  await login(1);
  assert.deepEqual(await events(a), ['delivered', 'read']);
  const [t] = await rows(`select e.at>=m.created_at and e.at<=now() ok, e.at from chat_message_events e join chat_messages m on m.id=e.message_id where m.id='${a}' and kind='read'`);
  assert.equal(t.ok, true);
  const before = await all();
  await login(2);
  await mark(true, true);
  await exec(`select chat_mark(now()+interval '1 year',now()+interval '1 year',60)`);
  assert.equal(await all(), before, 'repetir la marca no escribe eventos');
  assert.equal((await rows(`select last_read_at<=now() ok from chat_read_state where user_id=${uid(2)}`))[0].ok, true);

  // Reproducción
  await exec(`select chat_opened('${photo}');select chat_opened('${photo}');select chat_opened('${a}')`);
  await login(1);
  assert.deepEqual(await events(photo), ['delivered', 'opened', 'read']);
  assert.deepEqual(await events(a), ['delivered', 'read'], 'un texto no se abre');
  assert.equal((await rows(`select at from chat_message_events where message_id='${a}' and kind='read'`))[0].at.getTime(), t.at.getTime());
  const voice = await send('voice');
  await exec(`select chat_opened('${voice}')`);
  assert.deepEqual(await events(voice), [], 'el autor no cuenta como reproducción');
  await login(2);
  await exec(`select chat_opened('${voice}')`);
  assert.deepEqual(await events(voice), ['opened'], 'abrir antes de la marca de entrega también cuenta');

  // Permisos
  for (const s of [`insert into chat_message_events(message_id,kind,user_id,couple_id) values('${a}','opened',auth.uid(),${uid(4)})`,
    `update chat_message_events set at=now()`, `delete from chat_message_events`,
    `select own_read_at from chat_read_state`, `select active_until from chat_read_state`, `update chat_read_state set last_read_at=now()`])
    await assert.rejects(exec(s), /permission denied/, s);
  await login(3);
  assert.equal((await rows('select * from chat_message_events')).length, 0);
  assert.equal((await rows(`select chat_shares_receipts(${uid(2)}) s`))[0].s, false);
  await exec(`select chat_opened('${voice}')`);
  await assert.rejects(mark(true, true));
  await exec('reset role; set role anon');
  for (const s of ['select * from chat_message_events', `select chat_opened('${a}')`, 'select chat_my_read_at()', 'select chat_mark(now(),now())'])
    await assert.rejects(exec(s), /permission denied/, s);
  await exec('reset role; set role authenticated');

  // Privacidad: con las confirmaciones apagadas no se comparte lectura ni reproducción
  await login(2);
  await mark(true, true);
  const shared = await state();
  await exec(`insert into chat_preferences(user_id,share_receipts) values(auth.uid(),false)`);
  await login(1);
  const secret = await send('image');
  await login(2);
  await mark(true, true);
  await exec(`select chat_opened('${secret}')`);
  assert.equal(await unread(), 0, 'mis no leídos siguen funcionando');
  assert.deepEqual(await events(secret), ['delivered', 'opened', 'read'], 'yo sí veo lo mío');
  await login(1);
  assert.deepEqual(await events(secret), ['delivered']);
  assert.deepEqual(await events(a), ['delivered'], 'apagarlo oculta también lo anterior');
  const hidden = await state();
  assert.equal(hidden.last_read_at.getTime(), shared.last_read_at.getTime());
  assert.ok(hidden.last_delivered_at > shared.last_delivered_at);
  assert.equal((await rows('select * from chat_preferences')).length, 0, 'la preferencia ajena no se lee directamente');
  await login(2);
  await exec('update chat_preferences set share_receipts=true');
  await exec(`select chat_opened('${secret}')`);
  await login(1);
  assert.deepEqual(await events(secret), ['delivered'], 'lo leído en privado no se revela después');
  assert.deepEqual(await events(a), ['delivered', 'read']);

  // Eliminar para ambos
  await exec(`select chat_delete_message('${photo}')`);
  await exec('reset role');
  assert.equal((await rows(`select * from chat_message_events where message_id='${photo}'`)).length, 0);
  await exec('set role authenticated');

  // Temporales: ocultos al caducar y borrados por la limpieza
  await exec(`select chat_set_timer(${uid(4)},1)`);
  const temp = await send('voice');
  const once = await send('image', true);
  await login(2);
  await mark(true, true);
  await exec(`select chat_opened('${temp}');select chat_opened('${once}')`);
  await login(1);
  assert.deepEqual(await events(temp), ['delivered', 'opened', 'read']);
  assert.deepEqual(await events(once), ['delivered', 'read'], 'una sola apertura usa opened_at');
  await exec('reset role');
  await rows(`select chat_claim('${once}',${uid(2)})`);
  await exec('set role authenticated');
  assert.ok((await rows(`select opened_at from chat_messages where id='${once}'`))[0].opened_at);
  await exec(`reset role; update chat_messages set expires_at=now()-interval '1 second' where id in ('${temp}','${once}'); set role authenticated`);
  assert.deepEqual([await events(temp), await events(once)], [[], []]);
  await exec('reset role');
  await exec(read('migrations/20261224_007_miniatures').split('$expire$')[1]);
  assert.equal((await rows(`select * from chat_message_events where message_id in ('${temp}','${once}')`)).length, 0);
  await exec('set role authenticated');
  await exec('select unlink_couple()');
  assert.equal(await all(), 0);
  console.log('OK · entrega, lectura, reproducción, eliminación, caducidad y privacidad');
} catch (e) {
  console.error(e.message, e.detail ?? '', e.where ?? '', e.stack?.split('\n').find((l) => l.includes('message-info')));
  process.exitCode = 1;
} finally {
  await db.close();
}
