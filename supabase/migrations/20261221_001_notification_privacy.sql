-- ═══════════════════════════════════════════════════════════════════════════
-- Nosotros · privacidad de notificaciones
-- Solo añade: una columna nullable y una versión nueva de chat_notify.
-- No borra ni modifica datos. Se puede volver a correr.
-- ═══════════════════════════════════════════════════════════════════════════

-- full    = remitente y contenido
-- sender  = solo el remitente
-- generic = solo "Tienes una nueva notificación"
-- null    = no lo ha elegido (se comporta como full; el chat sigue con su vista previa)
alter table public.profiles add column if not exists notification_privacy text;
do $$ begin
  alter table public.profiles add constraint profiles_notification_privacy_check
    check (notification_privacy is null or notification_privacy in ('full', 'sender', 'generic'));
exception when duplicate_object then null; end $$;

grant update (notification_privacy) on public.profiles to authenticated;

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

  if coalesce(p.show_preview, false) then
    preview := case new.message_type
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
