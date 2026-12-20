-- Después de 001. Activar Cron en Supabase.
begin;
create extension if not exists pg_cron;
alter table public.chat_messages drop constraint if exists chat_messages_message_type_check;
alter table public.chat_messages add constraint chat_messages_message_type_check
 check(message_type in ('text','image','video','voice'));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('chat-private','chat-private',false,52428800,array['image/jpeg','video/mp4','video/quicktime','audio/mp4'])
on conflict(id) do update set public=false, file_size_limit=excluded.file_size_limit,
 allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists chat_upload on storage.objects;
create policy chat_upload on storage.objects for insert to authenticated with check (
 bucket_id='chat-private' and public.my_partner_id() is not null
 and name like public.my_couple_id()::text||'/'||auth.uid()::text||'/%'
 and name ~ '^[0-9a-f-]+/[0-9a-f-]+/[a-z0-9-]+[.](jpg|mp4|mov|m4a)$'
);
create index if not exists chat_media_path_idx on public.chat_messages(media_path) where media_path is not null;
drop policy if exists chat_download on storage.objects;
create policy chat_download on storage.objects for select to authenticated using (
 bucket_id='chat-private' and exists(select 1 from public.chat_messages m
 where m.media_path=objects.name and m.couple_id=public.my_couple_id() and m.deleted_at is null)
);
create or replace function public.check_chat_media() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.message_type='text' then
   if new.media_path is not null then raise exception 'Adjunto inesperado'; end if;
 elsif new.media_path is null or new.media_path not in (
   new.couple_id::text||'/'||new.sender_id::text||'/'||new.client_message_id||
     case new.message_type when 'image' then '.jpg' when 'voice' then '.m4a' else '.mp4' end,
   case when new.message_type='video' then new.couple_id::text||'/'||new.sender_id::text||'/'||new.client_message_id||'.mov' else '' end
 ) or not exists(select 1 from storage.objects where bucket_id='chat-private' and name=new.media_path and created_at > now()-interval '23 hours')
 then raise exception 'Archivo de chat inválido'; end if;
 return new;
end $$;
drop trigger if exists validate_chat_media on public.chat_messages;
create trigger validate_chat_media before insert on public.chat_messages for each row execute function public.check_chat_media();

create table if not exists public.chat_scheduled (
 id uuid primary key default gen_random_uuid(),
 couple_id uuid not null references public.couples on delete cascade,
 sender_id uuid not null default auth.uid() references public.profiles on delete cascade,
 body text not null check(char_length(btrim(body)) between 1 and 2000),
 due_at timestamptz not null
);
alter table public.chat_scheduled enable row level security;
revoke all on public.chat_scheduled from public,anon,authenticated;
grant select,delete,insert(couple_id,body,due_at) on public.chat_scheduled to authenticated;
drop policy if exists scheduled_owner on public.chat_scheduled;
create policy scheduled_owner on public.chat_scheduled for all to authenticated
 using(sender_id=auth.uid() and couple_id=public.my_couple_id())
 with check(sender_id=auth.uid() and couple_id=public.my_couple_id() and public.my_partner_id() is not null and due_at>now());
create index if not exists scheduled_due on public.chat_scheduled(due_at);
select cron.schedule('nosotros-chat','* * * * *', $job$
 with due as (
   delete from public.chat_scheduled where due_at<=now() returning *
 )
 insert into public.chat_messages(client_message_id,couple_id,sender_id,body)
 select 'plan-'||d.id::text,d.couple_id,d.sender_id,d.body from due d
 join public.profiles p on p.id=d.sender_id and p.couple_id=d.couple_id
 on conflict(sender_id,client_message_id) do nothing;
$job$);
-- Solo el servicio de mantenimiento puede enumerar objetos sin mensaje.
create or replace function public.chat_unused_files() returns table(path text)
language sql security definer set search_path='' as $$
  select o.name from storage.objects o
   where o.bucket_id='chat-private' and o.created_at < now()-interval '24 hours'
     and not exists(select 1 from public.chat_messages m where m.media_path=o.name)
   order by o.created_at limit 100
$$;
revoke all on function public.chat_unused_files() from public, anon, authenticated;
grant execute on function public.chat_unused_files() to service_role;
commit;
