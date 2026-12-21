-- Aplicar tras 002 y desplegar la función chat-private. No cambia el historial existente.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
select 'chat-once','chat-once',false,file_size_limit,allowed_mime_types from storage.buckets where id='chat-private'
on conflict(id) do update set public=false;
drop policy if exists once_upload on storage.objects;
create policy once_upload on storage.objects for insert to authenticated with check (
 bucket_id='chat-once' and public.my_partner_id() is not null
 and name like public.my_couple_id()::text||'/'||auth.uid()::text||'/%'
 and name ~ '^[0-9a-f-]+/[0-9a-f-]+/[a-z0-9-]+[.](jpg|mp4|mov|m4a)$'
);
drop policy if exists block_once_reads on storage.objects;
create policy block_once_reads on storage.objects as restrictive for select to anon,authenticated
 using (bucket_id <> 'chat-once');

alter table public.chat_messages add column if not exists expires_at timestamptz,
 add column if not exists opened_at timestamptz,
 add column if not exists once_only boolean not null default false;
create index if not exists chat_expiry on public.chat_messages(expires_at) where expires_at is not null;
create table if not exists public.chat_timer(
 couple_id uuid primary key references public.couples on delete cascade,
 hours integer not null check(hours in (0,1,24,168,720))
);
alter table public.chat_timer enable row level security;
revoke all on public.chat_timer from public,anon,authenticated;
grant select on public.chat_timer to authenticated;
drop policy if exists own_timer on public.chat_timer;
create policy own_timer on public.chat_timer for select to authenticated using (couple_id=public.my_couple_id());

create or replace function public.chat_set_timer(cid uuid, hours_value integer) returns void
language plpgsql security definer set search_path='' as $$
begin
 if cid is distinct from public.my_couple_id() or public.my_partner_id() is null then raise exception 'Sin pareja'; end if;
 insert into public.chat_timer values(cid,hours_value) on conflict(couple_id) do update set hours=excluded.hours;
 insert into public.chat_messages(couple_id,sender_id,client_message_id,body)
 values(cid,auth.uid(),gen_random_uuid()::text,'⏳ Mensajes temporales · '||
 case hours_value when 0 then 'desactivados' when 1 then '1 hora' when 24 then '24 horas' when 168 then '7 días' else '30 días' end);
end $$;
revoke all on function public.chat_set_timer(uuid,integer) from public,anon;
grant execute on function public.chat_set_timer(uuid,integer) to authenticated;
create or replace function public.check_chat_media() returns trigger
language plpgsql security definer set search_path='' as $$
declare ttl integer;
begin
 select hours into ttl from public.chat_timer where couple_id=new.couple_id;
 new.once_only:=new.message_type<>'text' and coalesce(new.media_meta->>'once'='true',false);
 if new.once_only then
   ttl:=least(coalesce(nullif(ttl,0),168),168);
   new.body:=case new.message_type when 'image' then '① Foto' when 'voice' then '① Audio' else '① Video' end;
 end if;
 if ttl>0 then new.expires_at:=now()+make_interval(hours=>ttl); end if;
 if new.message_type='text' then
   if new.media_path is not null then raise exception 'Adjunto inesperado'; end if;
 elsif new.media_path is null or new.media_path not in (
   new.couple_id::text||'/'||new.sender_id::text||'/'||new.client_message_id||
     case new.message_type when 'image' then '.jpg' when 'voice' then '.m4a' else '.mp4' end,
   case when new.message_type='video' then new.couple_id::text||'/'||new.sender_id::text||'/'||new.client_message_id||'.mov' else '' end
 ) or not exists(select 1 from storage.objects where bucket_id=(case when new.once_only then 'chat-once' else 'chat-private' end) and name=new.media_path and created_at > now()-interval '23 hours')
 then raise exception 'Archivo de chat inválido'; end if;
 return new;
end $$;
drop policy if exists chat_messages_select on public.chat_messages;
create policy chat_messages_select on public.chat_messages for select to authenticated
 using (couple_id=public.my_couple_id() and (expires_at is null or expires_at>now()));
drop policy if exists chat_download on storage.objects;
create policy chat_download on storage.objects for select to authenticated using (
 bucket_id='chat-private' and exists(select 1 from public.chat_messages m
 where m.media_path=objects.name and m.couple_id=public.my_couple_id() and not m.once_only
 and m.deleted_at is null and (m.expires_at is null or m.expires_at>now()))
);

-- Reclamación atómica. El servicio comprueba el token del receptor antes de llamar.
create or replace function public.chat_claim(mid uuid, viewer uuid) returns text
language sql security definer set search_path='' as $$
 update public.chat_messages m set opened_at=clock_timestamp()
 from public.couples c, public.profiles p
 where m.id=mid and c.id=m.couple_id and p.id=viewer and p.couple_id=c.id
 and viewer in (c.user1_id,c.user2_id) and m.sender_id<>viewer and m.once_only
 and m.opened_at is null and m.deleted_at is null and m.expires_at>now()
 returning m.media_path
$$;
revoke all on function public.chat_claim(uuid,uuid) from public,anon,authenticated;
grant execute on function public.chat_claim(uuid,uuid) to service_role;

-- Las eliminaciones en cascada también pasan por esta cola.
create table if not exists public.chat_purge(
 bucket text not null, path text not null, due timestamptz not null,
 primary key(bucket,path)
);
alter table public.chat_purge enable row level security;
revoke all on public.chat_purge from public,anon,authenticated;
grant select,delete on public.chat_purge to service_role;
create or replace function public.chat_queue_purge() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.media_path is not null and (tg_op='DELETE' or new.media_path is null or new.opened_at is not null) then
  insert into public.chat_purge values(case when old.once_only then 'chat-once' else 'chat-private' end,old.media_path,
    now()+case when tg_op='UPDATE' and new.opened_at is not null then interval '10 minutes' else interval '0' end)
  on conflict do nothing;
 end if;
 return null;
end $$;
drop trigger if exists queue_chat_cleanup on public.chat_messages;
create trigger queue_chat_cleanup after delete or update of opened_at,media_path on public.chat_messages
 for each row execute function public.chat_queue_purge();
select cron.schedule('nosotros-expire','* * * * *',$expire$
 delete from public.chat_messages where expires_at<=now();
 insert into public.chat_purge
 select bucket_id,name,now() from storage.objects o where bucket_id in ('chat-once','chat-private')
 and created_at<now()-interval '24 hours'
 and not exists(select 1 from public.chat_messages m where m.media_path=o.name)
 and not exists(select 1 from public.chat_purge q where q.bucket=o.bucket_id and q.path=o.name)
 limit 100 on conflict do nothing;
$expire$);
create or replace function public.chat_notify() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  receiver uuid;
  token text;
  sender_name text;
  p public.chat_preferences;
  local_t time;
  quiet boolean := false;
  preview text;
  channel text;
  privacy text;
  push_title text;
begin
  select case when c.user1_id = new.sender_id then c.user2_id else c.user1_id end
    into receiver from public.couples c where c.id = new.couple_id;
  if receiver is null then return new; end if;

  select push_token, notification_privacy into token, privacy from public.profiles where id = receiver;
  if token is null or token !~ '^Expo(nent)?PushToken\[' then return new; end if;

  -- Si lo tiene abierto en pantalla no hace falta la push
  if exists (select 1 from public.chat_read_state s
             where s.couple_id = new.couple_id and s.user_id = receiver and s.active_until > now()) then
    return new;
  end if;

  select * into p from public.chat_preferences where user_id = receiver;
  if p.user_id is not null then
    if not p.notify then return new; end if;
    if p.muted_until is not null and p.muted_until > now() then return new; end if;
    if p.quiet_start is not null and p.quiet_end is not null then
      begin
        local_t := (now() at time zone p.time_zone)::time;
      exception when others then
        local_t := (now() at time zone 'America/Mexico_City')::time;
      end;
      quiet := case when p.quiet_start <= p.quiet_end
                    then local_t >= p.quiet_start and local_t < p.quiet_end
                    else local_t >= p.quiet_start or local_t < p.quiet_end end;
    end if;
  end if;

  select split_part(coalesce(display_name, 'Tu pareja'), ' ', 1) into sender_name from public.profiles where id = new.sender_id;

  if coalesce(p.show_preview, false) and new.expires_at is null then
    preview := case new.message_type
                 when 'video' then '🎥 Video'
                 when 'image' then '📷 Foto'
                 when 'voice' then '🎤 Nota de voz'
                 else left(coalesce(new.body, ''), 140) end;
  else
    preview := 'Tu pareja te ha enviado un mensaje 💬';
  end if;

  -- Privacidad elegida por quien recibe (lo más restrictivo gana)
  push_title := case when coalesce(p.show_preview, false) then '💬 ' || sender_name else 'Nosotros' end;
  if privacy = 'generic' then
    push_title := 'Nosotros';
    preview := 'Tienes una nueva notificación';
  elsif privacy = 'sender' then
    push_title := sender_name;
    preview := 'Te envió un mensaje';
  end if;

  channel := case
    when quiet then 'chat_silent'
    when coalesce(p.sound, true) then 'chat'
    when coalesce(p.vibrate, true) then 'chat_vibrate'
    else 'chat_silent' end;

  perform net.http_post(
    url := 'https://exp.host/--/api/v2/push/send',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
    body := jsonb_build_object(
      'to', token,
      'title', push_title,
      'body', preview,
      'data', jsonb_build_object('kind', 'chat', 'messageId', new.id),
      'channelId', channel,
      'sound', case when channel = 'chat' then 'default' else null end,
      'priority', 'high'
    )
  );
  return new;
exception when others then
  -- Una push fallida nunca debe impedir que el mensaje se guarde
  return new;
end $$;

revoke execute on function public.chat_notify() from anon, authenticated, public;

commit;
