-- Requiere 002 y 003. Reutiliza el bucket privado y su cola de limpieza.
begin;
update storage.buckets set allowed_mime_types=array['image/jpeg','video/mp4','video/quicktime','audio/mp4','image/webp','image/png']
 where id='chat-private' and not public;
create table if not exists public.chat_stickers (
 id uuid primary key default gen_random_uuid(),
 couple_id uuid not null references public.couples(id) on delete cascade,
 creator uuid not null default auth.uid() references public.profiles(id) on delete cascade,
 path text not null unique,
 pack text not null check(char_length(btrim(pack)) between 1 and 24),
 label text not null default '' check(char_length(label)<=32),
 color text not null check(color ~ '^#[A-Fa-f0-9]{6}$'),
 animated boolean not null default false,
 created_at timestamptz not null default now()
);
create index if not exists stickers_couple on public.chat_stickers(couple_id,created_at desc);
alter table public.chat_stickers enable row level security;
revoke all on public.chat_stickers from public,anon,authenticated;
grant select,delete,insert(couple_id,path,pack,label,color,animated) on public.chat_stickers to authenticated;
drop policy if exists stickers_read on public.chat_stickers;
create policy stickers_read on public.chat_stickers for select to authenticated
 using(couple_id=public.my_couple_id() and public.my_partner_id() is not null);
drop policy if exists stickers_add on public.chat_stickers;
create policy stickers_add on public.chat_stickers for insert to authenticated
 with check(couple_id=public.my_couple_id() and creator=auth.uid() and public.my_partner_id() is not null);
drop policy if exists stickers_remove on public.chat_stickers;
create policy stickers_remove on public.chat_stickers for delete to authenticated
 using(creator=auth.uid() and couple_id=public.my_couple_id());

drop policy if exists sticker_upload on storage.objects;
create policy sticker_upload on storage.objects for insert to authenticated with check (
 bucket_id='chat-private' and public.my_partner_id() is not null
 and name like public.my_couple_id()::text||'/'||auth.uid()::text||'/stickers/%'
 and name ~ '^[0-9a-f-]+/[0-9a-f-]+/stickers/[a-z0-9-]+[.](webp|png)$');
drop policy if exists sticker_read on storage.objects;
create policy sticker_read on storage.objects for select to authenticated using(
 bucket_id='chat-private' and exists(select 1 from public.chat_stickers s where s.path=objects.name and s.couple_id=public.my_couple_id()));
create or replace function public.chat_sticker_file() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  insert into public.chat_purge(bucket,path,due) values('chat-private',old.path,now()) on conflict do nothing;
  return old;
 end if;
 if new.path not like new.couple_id::text||'/'||new.creator::text||'/stickers/%'
 or not exists(select 1 from storage.objects where bucket_id='chat-private' and name=new.path and created_at>now()-interval '23 hours')
 or exists(select 1 from public.chat_purge where bucket='chat-private' and path=new.path)
 then raise exception 'Archivo de sticker inválido'; end if;
 return new;
end $$;
drop trigger if exists sticker_file on public.chat_stickers;
create trigger sticker_file before insert or delete on public.chat_stickers for each row execute function public.chat_sticker_file();
do $$ begin
 alter publication supabase_realtime add table public.chat_stickers;
exception when duplicate_object then null; end $$;

-- Los stickers persisten aunque caduque o se quite un mensaje que los usó.
select cron.schedule('nosotros-expire','* * * * *',$expire$
 delete from public.chat_messages where expires_at<=now();
 insert into public.chat_purge
 select bucket_id,name,now() from storage.objects o where bucket_id in ('chat-once','chat-private')
 and created_at<now()-interval '24 hours'
 and not exists(select 1 from public.chat_messages m where m.media_path=o.name)
 and not exists(select 1 from public.chat_stickers s where s.path=o.name)
 and not exists(select 1 from public.chat_purge q where q.bucket=o.bucket_id and q.path=o.name)
 limit 100 on conflict do nothing;
$expire$);
create or replace function public.chat_unused_files() returns table(path text)
language sql security definer set search_path='' as $$
 select o.name from storage.objects o where o.bucket_id='chat-private' and o.created_at < now()-interval '24 hours'
 and not exists(select 1 from public.chat_messages m where m.media_path=o.name)
 and not exists(select 1 from public.chat_stickers s where s.path=o.name)
 order by o.created_at limit 100
$$;
commit;
