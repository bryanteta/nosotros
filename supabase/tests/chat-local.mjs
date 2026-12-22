import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
const exec = (s) => db.exec(s);
const id = (n) => "'00000000-0000-0000-0000-00000000000" + n + "'";
try {
  await exec(`create role authenticated; create role anon; create schema auth;
grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql as $$ select current_setting('app.uid')::uuid $$;
create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
create schema realtime; create table realtime.messages(extension text); create function realtime.topic() returns text language sql as $$ select null::text $$;create publication supabase_realtime;`);
  for (const f of ['schema', 'migrations/20261220_001_chat', 'migrations/20261221_001_notification_privacy'])
    await exec(
      readFileSync('supabase/' + f + '.sql', 'utf8')
        .replace('create extension if not exists pg_net with schema extensions;', '')
        .replace('create extension if not exists pgcrypto;', ''),
    );
  await exec(`create role service_role;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text,created_at timestamptz default now());
grant usage on schema storage to authenticated;
grant insert,select on storage.objects to authenticated;
alter table storage.objects enable row level security;
create schema cron;create function cron.schedule(text,text,text) returns int language sql as $$ select 1 $$;`);
  const sql = readFileSync('supabase/migrations/20261221_002_multimedia.sql', 'utf8').replace(
    'create extension if not exists pg_cron;',
    '',
  );
  await exec(sql);
  await exec(sql);
  const privacy = readFileSync('supabase/migrations/20261221_003_ephemeral.sql', 'utf8');
  await exec(privacy);
  await exec(privacy);
  const stickers = readFileSync('supabase/migrations/20261222_004_stickers.sql','utf8');
  await exec(stickers);
  await exec(stickers);
  const presence=readFileSync('supabase/migrations/20261223_006_presence.sql','utf8');
  await exec(presence);
  await exec(presence);
  const minis=readFileSync('supabase/migrations/20261224_007_miniatures.sql','utf8');
  await exec(minis);
  await exec(minis);
  const info=readFileSync('supabase/migrations/20261225_008_message_info.sql','utf8');
  await exec(info);
  await exec(info);
  await exec(`create schema vault;create table vault.secrets(name text,decrypted_secret text);
create view vault.decrypted_secrets as select * from vault.secrets;
create function vault.create_secret(secret text,label text) returns void language sql as $$ insert into vault.secrets values(label,secret) $$;`);
  const activate = readFileSync('supabase/activate-cleanup.sql', 'utf8');
  await exec(activate);
  await exec(activate);
  assert.equal((await db.query('select * from vault.secrets')).rows.length, 1);
  assert.equal((await db.query("select chat_cleanup_authorized('invalid') as ok")).rows[0].ok, false);
  await exec(`insert into auth.users(id) values (${id(1)}),(${id(2)}),(${id(3)});
insert into couples(id,user1_id,user2_id) values (${id(4)},${id(1)},${id(2)});
update profiles set couple_id=${id(4)} where id!=${id(3)};set role authenticated;`);
  const login = (n) => exec('set app.uid=' + id(n));
  const send = (body) =>
    exec(
      `insert into chat_messages(sender_id,client_message_id,couple_id,body) values (auth.uid(),gen_random_uuid()::text,${id(4)},'${body}') returning id,sender_id,body,created_at`,
    );
  const count = async (n) => assert.equal((await db.query('select * from chat_messages')).rows.length, n);
  await login(1);
  const seenCount = async () => (await db.query('select * from chat_presence where seen_at is not null')).rows.length;
  await exec(`select chat_sync_time(),chat_presence_update(${id(4)})`);
  assert.equal(await seenCount(),0);
  await exec(`select chat_presence_update(${id(4)},true)`);
  await login(2);
  assert.equal(await seenCount(),1);
  await assert.rejects(exec('update chat_presence set seen_at=now()'));
  await login(3);
  assert.equal(await seenCount(),0);
  await assert.rejects(exec(`select chat_presence_update(${id(4)},true)`));
  await login(1);
  await exec(`select chat_presence_update(${id(4)},false);select chat_presence_update(${id(4)})`);
  assert.equal(await seenCount(),0);
  await send('Hola');
  await assert.rejects(send('   '));
  await assert.rejects(send('x'.repeat(2001)));
  await login(2);
  await count(1);
  await send('Hola ❤️');
  await count(2);
  await login(3);
  await count(0);
  await assert.rejects(send('hola'));
  await login(1);
  const path = id(4).slice(1, -1) + '/' + id(1).slice(1, -1) + '/abcdefgh.mp4';
  await exec(`insert into storage.objects(bucket_id,name) values('chat-private','${path}');
insert into chat_messages(sender_id,client_message_id,couple_id,body,message_type,media_path) values(auth.uid(),'abcdefgh',${id(4)},'video','video','${path}');
insert into chat_scheduled(couple_id,body,due_at) values(${id(4)},'test',now()+interval '1 hour');`);
  await login(2);
  assert.equal((await db.query('select * from chat_scheduled')).rows.length, 0);
  assert.equal((await db.query('select * from storage.objects')).rows.length, 1);
  await login(3);
  assert.equal((await db.query('select * from storage.objects')).rows.length, 0);
  await exec('reset role; update chat_scheduled set due_at=now()');
  await exec(sql.split('$job$')[1]);
  await exec(sql.split('$job$')[1]);
  await count(4);
  await exec('set role authenticated');
  await login(1);
  const cid = id(4);
  const single = path.replace('abcdefgh', 'ijklmnop');
  await exec(`select chat_set_timer(${cid},1);insert into storage.objects(bucket_id,name) values('chat-once','${single}');
insert into chat_messages(sender_id,client_message_id,couple_id,body,message_type,media_path,media_meta)
values(auth.uid(),'ijklmnop',${cid},'test','video','${single}','{"once":true}')`);
  const mid = (await db.query('select id from chat_messages where once_only and expires_at is not null')).rows[0]
    .id;
  const claim = async (who) => (await db.query("select chat_claim('" + mid + "'," + id(who) + ') as p')).rows[0].p;
  await assert.rejects(claim(2));
  await login(2);
  assert.equal((await db.query("select * from storage.objects where bucket_id='chat-once'")).rows.length, 0);
  await exec('reset role');
  assert.equal(await claim(1), null);
  assert.equal(await claim(3), null);
  assert.ok(await claim(2));
  assert.equal(await claim(2), null);
  await exec("update chat_messages set expires_at=now()-interval '1 minute' where once_only");
  await exec(minis.split('$expire$')[1]);
  assert.equal((await db.query('select * from chat_purge')).rows.length, 1);
  await exec('set role authenticated');
  await login(1);
  const file = path.replace('abcdefgh.mp4','stickers/example.webp');
  await exec(`insert into storage.objects(bucket_id,name) values('chat-private','${file}');
    insert into chat_stickers(couple_id,path,pack,color) values(${cid},'${file}','Viaje','#FFFFFF');`);
  await exec(`reset role; update storage.objects set created_at=now()-interval '2 days' where name='${file}'`);
  await exec(minis.split('$expire$')[1]);
  assert.equal((await db.query('select * from chat_purge')).rows.length,1);
  await exec('set role authenticated');
  await login(2);
  await exec('delete from chat_stickers');
  assert.equal((await db.query('select * from chat_stickers')).rows.length,1);
  assert.equal((await db.query(`select * from storage.objects where name='${file}'`)).rows.length,1);
  await login(3);
  assert.equal((await db.query('select * from chat_stickers')).rows.length,0);
  assert.equal((await db.query(`select * from storage.objects where name='${file}'`)).rows.length,0);
  await login(1);
  await exec('delete from chat_stickers; reset role');
  assert.equal((await db.query('select * from chat_purge')).rows.length,2);
  await exec('set role authenticated');
  // Miniatura: se lee como su foto, sobrevive a la limpieza y se borra con ella
  const photo = path.replace('abcdefgh.mp4','photo12345.jpg');
  const mini = photo.replace('.jpg','-mini.jpg');
  const visibleMini = async () => (await db.query(`select * from storage.objects where name='${mini}'`)).rows.length;
  await exec(`select chat_set_timer(${cid},0); insert into storage.objects(bucket_id,name) values('chat-private','${photo}'),('chat-private','${mini}')`);
  assert.equal(await visibleMini(),0);
  await exec(`insert into chat_messages(sender_id,client_message_id,couple_id,message_type,media_path,media_meta,body)
    values(auth.uid(),'photo12345',${cid},'image','${photo}','{"mini":true}','Foto')`);
  assert.equal(await visibleMini(),1);
  await login(3);
  assert.equal(await visibleMini(),0);
  await login(2);
  assert.equal(await visibleMini(),1);
  await exec(`reset role; update storage.objects set created_at=now()-interval '2 days' where name in ('${photo}','${mini}')`);
  await exec(minis.split('$expire$')[1]);
  const queued = async () => (await db.query(`select * from chat_purge where path in ('${photo}','${mini}')`)).rows.length;
  assert.equal(await queued(),0);
  await exec('set role authenticated');
  await login(1);
  await exec("select chat_delete_message((select id from chat_messages where client_message_id='photo12345'))");
  assert.equal(await visibleMini(),0);
  await exec('reset role');
  assert.equal(await queued(),2);
  await exec('set role authenticated');
  await exec('select unlink_couple(); reset role');
  await count(0);
  console.log('OK · permisos, apertura única, temporizador, programación, cola y desvinculación');
} catch (e) {
  console.error(e.message, e.detail, e.position);
  process.exitCode = 1;
} finally {
  await db.close();
}
