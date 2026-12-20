-- ════════════════════════════════════════════════════════════════════════════
-- Nosotros · Chat privado de pareja (migración 001)
-- Idempotente: se puede ejecutar varias veces. No borra datos existentes.
-- Requiere que supabase/schema.sql ya esté aplicado (profiles, couples,
-- my_couple_id(), my_partner_id(), touch_updated_at()).
-- ════════════════════════════════════════════════════════════════════════════

create extension if not exists pg_net with schema extensions;

-- ─── Tablas ────────────────────────────────────────────────────────────────

create table if not exists public.chat_messages (
  id                uuid primary key default gen_random_uuid(),
  client_message_id text not null check (char_length(client_message_id) between 8 and 64),
  couple_id         uuid not null references public.couples(id) on delete cascade,
  sender_id         uuid not null references public.profiles(id) on delete cascade,
  message_type      text not null default 'text' check (message_type in ('text', 'image', 'voice')),
  body              text check (body is null or char_length(body) <= 2000),
  media_path        text,
  media_meta        jsonb,
  reply_to_id       uuid references public.chat_messages(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  edited_at         timestamptz,
  deleted_at        timestamptz,
  -- El reintento de un mismo mensaje nunca crea un duplicado
  unique (sender_id, client_message_id),
  constraint chat_body_present check (
    deleted_at is not null or message_type <> 'text' or char_length(btrim(coalesce(body, ''))) > 0
  )
);

create index if not exists chat_messages_page_idx   on public.chat_messages (couple_id, created_at desc, id desc);
create index if not exists chat_messages_unread_idx on public.chat_messages (couple_id, sender_id, created_at) where deleted_at is null;
create index if not exists chat_messages_reply_idx  on public.chat_messages (reply_to_id) where reply_to_id is not null;
create index if not exists chat_messages_search_idx on public.chat_messages
  using gin (to_tsvector('spanish', coalesce(body, ''))) where deleted_at is null;

-- Una reacción por persona y mensaje. "Quitar" = emoji null (así el cambio
-- llega por tiempo real filtrado por pareja, cosa que un DELETE no permite).
create table if not exists public.chat_reactions (
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  couple_id  uuid not null references public.couples(id) on delete cascade,
  emoji      text check (emoji is null or emoji in ('❤️','😂','😍','🥺','😘','😢','🔥','👍')),
  updated_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index if not exists chat_reactions_couple_idx on public.chat_reactions (couple_id);

-- Confirmaciones: UNA fila por persona (no una escritura por mensaje).
-- Todo mensaje con created_at <= last_read_at está leído; igual con entregado.
-- active_until: mientras el chat está abierto en pantalla (no se manda push).
create table if not exists public.chat_read_state (
  couple_id         uuid not null references public.couples(id) on delete cascade,
  user_id           uuid not null references public.profiles(id) on delete cascade,
  last_read_at      timestamptz not null default 'epoch',
  last_delivered_at timestamptz not null default 'epoch',
  active_until      timestamptz,
  updated_at        timestamptz not null default now(),
  primary key (couple_id, user_id)
);

-- Privados de cada persona
create table if not exists public.chat_favorites (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);
create table if not exists public.chat_hidden_messages (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

create table if not exists public.chat_preferences (
  user_id      uuid primary key references public.profiles(id) on delete cascade,
  notify       boolean not null default true,
  show_preview boolean not null default false,
  sound        boolean not null default true,
  vibrate      boolean not null default true,
  muted_until  timestamptz,              -- 'infinity' = silenciado indefinidamente
  quiet_start  time,                     -- horario silencioso (hora local)
  quiet_end    time,
  time_zone    text not null default 'America/Mexico_City',
  updated_at   timestamptz not null default now()
);

-- ─── Integridad (no se confía en el cliente) ──────────────────────────────

create or replace function public.chat_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Hora del servidor (UTC), nunca la del teléfono
  new.created_at := now();
  new.updated_at := now();
  new.edited_at := null;
  new.deleted_at := null;
  if new.body is not null then new.body := btrim(new.body); end if;
  if new.reply_to_id is not null and not exists (
    select 1 from public.chat_messages m where m.id = new.reply_to_id and m.couple_id = new.couple_id
  ) then
    raise exception 'La respuesta no pertenece a esta conversación';
  end if;
  return new;
end $$;

drop trigger if exists chat_messages_before_insert on public.chat_messages;
create trigger chat_messages_before_insert before insert on public.chat_messages
  for each row execute function public.chat_before_insert();

create or replace function public.chat_reaction_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if not exists (select 1 from public.chat_messages m
                 where m.id = new.message_id and m.couple_id = new.couple_id and m.deleted_at is null) then
    raise exception 'Mensaje no disponible';
  end if;
  return new;
end $$;

drop trigger if exists chat_reactions_check on public.chat_reactions;
create trigger chat_reactions_check before insert or update on public.chat_reactions
  for each row execute function public.chat_reaction_check();

-- ─── RLS ───────────────────────────────────────────────────────────────────

alter table public.chat_messages        enable row level security;
alter table public.chat_reactions       enable row level security;
alter table public.chat_read_state      enable row level security;
alter table public.chat_favorites       enable row level security;
alter table public.chat_hidden_messages enable row level security;
alter table public.chat_preferences     enable row level security;

-- Mensajes: solo la pareja actual. Al desvincularse la pareja se borra
-- (cascade) y una pareja nueva tiene otro couple_id: no ve nada anterior.
drop policy if exists chat_messages_select on public.chat_messages;
create policy chat_messages_select on public.chat_messages for select to authenticated
  using (couple_id = public.my_couple_id());
drop policy if exists chat_messages_insert on public.chat_messages;
create policy chat_messages_insert on public.chat_messages for insert to authenticated
  with check (sender_id = auth.uid() and couple_id = public.my_couple_id()
              and public.my_partner_id() is not null);
revoke all on public.chat_messages from anon, authenticated;
grant select on public.chat_messages to authenticated;
grant insert (client_message_id, couple_id, sender_id, message_type, body, media_path, media_meta, reply_to_id)
  on public.chat_messages to authenticated;
-- Editar y borrar solo mediante las funciones de abajo (validan autor y tiempo)

drop policy if exists chat_reactions_select on public.chat_reactions;
create policy chat_reactions_select on public.chat_reactions for select to authenticated
  using (couple_id = public.my_couple_id());
drop policy if exists chat_reactions_insert on public.chat_reactions;
create policy chat_reactions_insert on public.chat_reactions for insert to authenticated
  with check (user_id = auth.uid() and couple_id = public.my_couple_id());
drop policy if exists chat_reactions_update on public.chat_reactions;
create policy chat_reactions_update on public.chat_reactions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and couple_id = public.my_couple_id());
revoke all on public.chat_reactions from anon, authenticated;
grant select on public.chat_reactions to authenticated;
grant insert (message_id, user_id, couple_id, emoji) on public.chat_reactions to authenticated;
grant update (emoji) on public.chat_reactions to authenticated;

drop policy if exists chat_read_select on public.chat_read_state;
create policy chat_read_select on public.chat_read_state for select to authenticated
  using (couple_id = public.my_couple_id());
revoke all on public.chat_read_state from anon, authenticated;
grant select on public.chat_read_state to authenticated;
-- Se escribe solo con chat_mark(), que nunca retrocede las marcas

drop policy if exists chat_fav_all on public.chat_favorites;
create policy chat_fav_all on public.chat_favorites for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and exists (
    select 1 from public.chat_messages m where m.id = message_id and m.couple_id = public.my_couple_id()));
revoke all on public.chat_favorites from anon, authenticated;
grant select, insert, delete on public.chat_favorites to authenticated;

drop policy if exists chat_hidden_all on public.chat_hidden_messages;
create policy chat_hidden_all on public.chat_hidden_messages for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and exists (
    select 1 from public.chat_messages m where m.id = message_id and m.couple_id = public.my_couple_id()));
revoke all on public.chat_hidden_messages from anon, authenticated;
grant select, insert, delete on public.chat_hidden_messages to authenticated;

drop policy if exists chat_prefs_all on public.chat_preferences;
create policy chat_prefs_all on public.chat_preferences for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.chat_preferences from anon, authenticated;
grant select, insert, update on public.chat_preferences to authenticated;

-- ─── Funciones ─────────────────────────────────────────────────────────────

-- Marca entregado/leído hasta "hasta" y, opcionalmente, que el chat está abierto.
create or replace function public.chat_mark(delivered_until timestamptz, read_until timestamptz, active_seconds int default null)
returns void language plpgsql security definer set search_path = public as $$
declare cid uuid := public.my_couple_id();
begin
  if cid is null then raise exception 'Sin pareja'; end if;
  -- Nunca por delante de la hora del servidor
  delivered_until := least(coalesce(delivered_until, 'epoch'), now());
  read_until := least(coalesce(read_until, 'epoch'), now());
  insert into public.chat_read_state as s (couple_id, user_id, last_delivered_at, last_read_at, active_until, updated_at)
  values (cid, auth.uid(), greatest(delivered_until, read_until), read_until,
          case when active_seconds > 0 then now() + make_interval(secs => least(active_seconds, 120)) end, now())
  on conflict (couple_id, user_id) do update set
    last_delivered_at = greatest(s.last_delivered_at, excluded.last_delivered_at),
    last_read_at      = greatest(s.last_read_at, excluded.last_read_at),
    active_until      = case when active_seconds is null then s.active_until else excluded.active_until end,
    updated_at        = now()
  where s.last_delivered_at < excluded.last_delivered_at
     or s.last_read_at < excluded.last_read_at
     or active_seconds is not null;
end $$;

-- Editar: solo mensajes propios de texto, dentro de 15 minutos.
create or replace function public.chat_edit_message(message_id uuid, new_body text)
returns void language plpgsql security definer set search_path = public as $$
declare m public.chat_messages;
begin
  new_body := btrim(coalesce(new_body, ''));
  if char_length(new_body) = 0 then raise exception 'El mensaje no puede quedar vacío'; end if;
  if char_length(new_body) > 2000 then raise exception 'Máximo 2000 caracteres'; end if;
  select * into m from public.chat_messages where id = message_id for update;
  if m.id is null or m.couple_id is distinct from public.my_couple_id() then raise exception 'Mensaje no encontrado'; end if;
  if m.sender_id <> auth.uid() then raise exception 'Solo puedes editar tus mensajes'; end if;
  if m.deleted_at is not null then raise exception 'El mensaje fue eliminado'; end if;
  if m.message_type <> 'text' then raise exception 'Solo se pueden editar mensajes de texto'; end if;
  if now() - m.created_at > interval '15 minutes' then raise exception 'Ya pasaron 15 minutos: no se puede editar'; end if;
  update public.chat_messages set body = new_body, edited_at = now(), updated_at = now() where id = message_id;
end $$;

-- Eliminar para ambos: se borra el contenido y queda "Este mensaje fue eliminado".
-- Devuelve la ruta del archivo (si había) para que la app la limpie.
create or replace function public.chat_delete_message(message_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare m public.chat_messages;
begin
  select * into m from public.chat_messages where id = message_id for update;
  if m.id is null or m.couple_id is distinct from public.my_couple_id() then raise exception 'Mensaje no encontrado'; end if;
  if m.sender_id <> auth.uid() then raise exception 'Solo puedes eliminar tus mensajes para ambos'; end if;
  if m.deleted_at is not null then return null; end if;
  update public.chat_messages
     set body = null, media_meta = null, media_path = null, deleted_at = now(), updated_at = now()
   where id = message_id;
  delete from public.chat_reactions where chat_reactions.message_id = m.id;
  return m.media_path;
end $$;

-- Mensajes sin leer para mí
create or replace function public.chat_unread_count() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int
    from public.chat_messages m
   where m.couple_id = public.my_couple_id()
     and m.sender_id <> auth.uid()
     and m.deleted_at is null
     and m.created_at > coalesce((select s.last_read_at from public.chat_read_state s
                                   where s.couple_id = m.couple_id and s.user_id = auth.uid()), 'epoch')
     and not exists (select 1 from public.chat_hidden_messages h where h.user_id = auth.uid() and h.message_id = m.id)
$$;

-- ─── Notificación push (lado servidor, vía pg_net → Expo) ─────────────────
-- El token de push del receptor nunca sale de la base de datos.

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
begin
  select case when c.user1_id = new.sender_id then c.user2_id else c.user1_id end
    into receiver from public.couples c where c.id = new.couple_id;
  if receiver is null then return new; end if;

  select push_token into token from public.profiles where id = receiver;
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
      'title', case when coalesce(p.show_preview, false) then '💬 ' || sender_name else 'Nosotros' end,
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

drop trigger if exists chat_messages_notify on public.chat_messages;
create trigger chat_messages_notify after insert on public.chat_messages
  for each row execute function public.chat_notify();

-- ─── Permisos de ejecución ─────────────────────────────────────────────────

revoke execute on function public.chat_mark(timestamptz, timestamptz, int) from anon, public;
revoke execute on function public.chat_edit_message(uuid, text) from anon, public;
revoke execute on function public.chat_delete_message(uuid) from anon, public;
revoke execute on function public.chat_unread_count() from anon, public;
revoke execute on function public.chat_notify() from anon, authenticated, public;
revoke execute on function public.chat_before_insert() from anon, authenticated, public;
revoke execute on function public.chat_reaction_check() from anon, authenticated, public;
grant execute on function public.chat_mark(timestamptz, timestamptz, int) to authenticated;
grant execute on function public.chat_edit_message(uuid, text) to authenticated;
grant execute on function public.chat_delete_message(uuid) to authenticated;
grant execute on function public.chat_unread_count() to authenticated;

-- ─── Tiempo real ───────────────────────────────────────────────────────────

do $$
declare t text;
begin
  foreach t in array array['chat_messages', 'chat_reactions', 'chat_read_state'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Canal privado "chat:<couple_id>" para "escribiendo…" y "en línea"
-- (Broadcast y Presence; nada de esto se guarda en tablas).
drop policy if exists chat_realtime_select on realtime.messages;
create policy chat_realtime_select on realtime.messages for select to authenticated
  using (realtime.topic() = 'chat:' || public.my_couple_id()::text
         and realtime.messages.extension in ('broadcast', 'presence'));
drop policy if exists chat_realtime_insert on realtime.messages;
create policy chat_realtime_insert on realtime.messages for insert to authenticated
  with check (realtime.topic() = 'chat:' || public.my_couple_id()::text
              and realtime.messages.extension in ('broadcast', 'presence'));
