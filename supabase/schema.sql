-- ═══════════════════════════════════════════════════════════════════════════
-- Nosotros · esquema de Supabase
-- Pegar completo en Supabase → SQL Editor → Run. Se puede volver a correr.
-- ═══════════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- ─── Tablas ────────────────────────────────────────────────────────────────

create table if not exists public.profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  display_name    text not null default 'Sin nombre' check (char_length(display_name) <= 100),
  email           text not null default '',
  photo_url       text not null default '',
  couple_id       uuid,
  avatar_id       text not null default '' check (char_length(avatar_id) <= 24),
  current_mood    text not null default 'happy' check (current_mood in
                    ('happy','in_love','excited','calm','missing','tired','hungry','bored','sad','stressed','angry','sick')),
  mood_text       text not null default '' check (char_length(mood_text) <= 80),
  mood_updated_at timestamptz,
  push_token      text not null default '' check (char_length(push_token) <= 200),
  seen_pokes_at   timestamptz,
  seen_photos_at  timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.couples (
  id               uuid primary key default gen_random_uuid(),
  invite_code      text unique check (invite_code ~ '^[A-Z0-9]{8}$'),
  user1_id         uuid not null references public.profiles(id) on delete cascade,
  user2_id         uuid references public.profiles(id) on delete set null,
  anniversary_date timestamptz,
  imported_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

do $$ begin
  alter table public.profiles
    add constraint profiles_couple_fk foreign key (couple_id) references public.couples(id) on delete set null;
exception when duplicate_object then null; end $$;

create table if not exists public.mood_history (
  id         uuid primary key default gen_random_uuid(),
  couple_id  uuid not null references public.couples(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  mood       text not null check (mood in
               ('happy','in_love','excited','calm','missing','tired','hungry','bored','sad','stressed','angry','sick')),
  text       text not null default '' check (char_length(text) <= 80),
  created_at timestamptz not null default now()
);

create table if not exists public.calendar_events (
  id         uuid primary key default gen_random_uuid(),
  couple_id  uuid not null references public.couples(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  category   text not null check (category in ('date','intimacy','period','habit','other')),
  title      text not null check (char_length(title) between 1 and 60),
  date       date not null,
  notes      text not null default '' check (char_length(notes) <= 240),
  reminder   boolean not null default false,
  time       text not null default '' check (time = '' or time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.instant_photos (
  id           uuid primary key default gen_random_uuid(),
  couple_id    uuid not null references public.couples(id) on delete cascade,
  sender_id    uuid references public.profiles(id) on delete set null,
  image_url    text not null check (image_url ~ '^https://res\.cloudinary\.com/' and char_length(image_url) < 1000),
  image_width  int,
  image_height int,
  public_id    text,
  delete_token text,
  caption      text not null default '' check (char_length(caption) <= 120),
  reactions    jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.pokes (
  id          uuid primary key default gen_random_uuid(),
  couple_id   uuid not null references public.couples(id) on delete cascade,
  sender_id   uuid references public.profiles(id) on delete set null,
  receiver_id uuid references public.profiles(id) on delete set null,
  type        text not null check (type in ('preset','buzz','custom')),
  message     text not null check (char_length(message) <= 120),
  created_at  timestamptz not null default now()
);

create index if not exists mood_history_couple_created on public.mood_history (couple_id, created_at desc);
create index if not exists calendar_events_couple_date on public.calendar_events (couple_id, date);
create index if not exists instant_photos_couple_created on public.instant_photos (couple_id, created_at desc);
create index if not exists pokes_couple_created on public.pokes (couple_id, created_at desc);

-- updated_at automático (lo usa la copia de respaldo diaria)
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','couples','calendar_events','instant_photos'] loop
    execute format('drop trigger if exists touch_%1$s on public.%1$s', t);
    execute format('create trigger touch_%1$s before update on public.%1$s for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- ─── Perfil automático al registrarse con Google ────────────────────────────

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, email, photo_url)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', 'Sin nombre'), 100),
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture', '')
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ─── Ayudantes de seguridad ────────────────────────────────────────────────

create or replace function public.my_couple_id() returns uuid
language sql stable security definer set search_path = public as $$
  select couple_id from public.profiles where id = auth.uid()
$$;

create or replace function public.my_partner_id() returns uuid
language sql stable security definer set search_path = public as $$
  select case when c.user1_id = auth.uid() then c.user2_id else c.user1_id end
  from public.couples c where c.id = public.my_couple_id()
$$;

-- ─── Seguridad por filas (RLS) ─────────────────────────────────────────────

alter table public.profiles        enable row level security;
alter table public.couples         enable row level security;
alter table public.mood_history    enable row level security;
alter table public.calendar_events enable row level security;
alter table public.instant_photos  enable row level security;
alter table public.pokes           enable row level security;

-- Perfiles: veo el mío y el de mi pareja. Solo edito el mío y solo ciertas columnas.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or (couple_id is not null and couple_id = public.my_couple_id()));
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
revoke insert, update, delete on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, email, photo_url, avatar_id, current_mood, mood_text, mood_updated_at,
              push_token, seen_pokes_at, seen_photos_at) on public.profiles to authenticated;

-- Parejas: solo los miembros la ven; solo pueden cambiar la fecha de aniversario.
-- Crear, vincular y desvincular va por funciones (más abajo).
drop policy if exists couples_select on public.couples;
create policy couples_select on public.couples for select to authenticated
  using (user1_id = auth.uid() or user2_id = auth.uid());
drop policy if exists couples_update on public.couples;
create policy couples_update on public.couples for update to authenticated
  using (user1_id = auth.uid() or user2_id = auth.uid());
revoke insert, update, delete on public.couples from anon, authenticated;
grant select on public.couples to authenticated;
grant update (anniversary_date) on public.couples to authenticated;

-- Ánimos
drop policy if exists mood_select on public.mood_history;
create policy mood_select on public.mood_history for select to authenticated
  using (couple_id = public.my_couple_id());
drop policy if exists mood_insert on public.mood_history;
create policy mood_insert on public.mood_history for insert to authenticated
  with check (couple_id = public.my_couple_id() and user_id = auth.uid());
revoke update, delete on public.mood_history from anon, authenticated;
grant select, insert on public.mood_history to authenticated;

-- Calendario
drop policy if exists events_select on public.calendar_events;
create policy events_select on public.calendar_events for select to authenticated
  using (couple_id = public.my_couple_id());
drop policy if exists events_insert on public.calendar_events;
create policy events_insert on public.calendar_events for insert to authenticated
  with check (couple_id = public.my_couple_id() and created_by = auth.uid());
drop policy if exists events_update on public.calendar_events;
create policy events_update on public.calendar_events for update to authenticated
  using (couple_id = public.my_couple_id()) with check (couple_id = public.my_couple_id());
drop policy if exists events_delete on public.calendar_events;
create policy events_delete on public.calendar_events for delete to authenticated
  using (couple_id = public.my_couple_id());
grant select, insert, delete on public.calendar_events to authenticated;
revoke update on public.calendar_events from authenticated;
grant update (category, title, date, notes, reminder, time) on public.calendar_events to authenticated;

-- Fotos (las reacciones van por función)
drop policy if exists photos_select on public.instant_photos;
create policy photos_select on public.instant_photos for select to authenticated
  using (couple_id = public.my_couple_id());
drop policy if exists photos_insert on public.instant_photos;
create policy photos_insert on public.instant_photos for insert to authenticated
  with check (couple_id = public.my_couple_id() and sender_id = auth.uid());
drop policy if exists photos_delete on public.instant_photos;
create policy photos_delete on public.instant_photos for delete to authenticated
  using (couple_id = public.my_couple_id());
revoke update on public.instant_photos from anon, authenticated;
grant select, insert, delete on public.instant_photos to authenticated;

-- Toques
drop policy if exists pokes_select on public.pokes;
create policy pokes_select on public.pokes for select to authenticated
  using (couple_id = public.my_couple_id());
drop policy if exists pokes_insert on public.pokes;
create policy pokes_insert on public.pokes for insert to authenticated
  with check (couple_id = public.my_couple_id() and sender_id = auth.uid() and receiver_id = public.my_partner_id());
revoke update, delete on public.pokes from anon, authenticated;
grant select, insert on public.pokes to authenticated;

-- ─── Funciones (vinculación, reacciones, borrado, importación) ─────────────

-- Código de invitación propio mientras no hay pareja
create or replace function public.get_or_create_pending_couple() returns public.couples
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  c public.couples;
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text;
  i int;
begin
  if me is null then raise exception 'Sin sesión'; end if;
  select * into c from public.couples where user1_id = me and user2_id is null limit 1;
  if found then return c; end if;
  loop
    code := '';
    for i in 1..8 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.couples where invite_code = code);
  end loop;
  insert into public.couples (invite_code, user1_id) values (code, me) returning * into c;
  return c;
end $$;

-- Unirse con el código de la pareja: deja vinculados a los dos de una vez
create or replace function public.link_with_code(code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  c public.couples;
  clean text := upper(regexp_replace(coalesce(code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if me is null then raise exception 'Sin sesión'; end if;
  if length(clean) <> 8 then raise exception 'El código debe tener 8 caracteres.'; end if;
  select * into c from public.couples where invite_code = clean for update;
  if not found or c.user2_id is not null then raise exception 'No encontramos ese código o ya fue usado.'; end if;
  if c.user1_id = me then raise exception 'Ese es tu propio código. Compártelo con tu pareja.'; end if;
  update public.couples set user2_id = me, invite_code = null where id = c.id;
  update public.profiles set couple_id = c.id where id in (me, c.user1_id);
  delete from public.couples where user1_id = me and user2_id is null and id <> c.id;
  return c.id;
end $$;

-- Desvincular: borra la pareja y TODO lo compartido (en cascada)
create or replace function public.unlink_couple() returns void
language plpgsql security definer set search_path = public as $$
declare cid uuid := public.my_couple_id();
begin
  if cid is null then return; end if;
  delete from public.couples where id = cid and (user1_id = auth.uid() or user2_id = auth.uid());
end $$;

-- Eliminar mi cuenta (y mi pareja/datos compartidos si los hay)
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  perform public.unlink_couple();
  delete from public.couples where user1_id = auth.uid();
  delete from auth.users where id = auth.uid();
end $$;

-- Reaccionar a una foto (mismo emoji = quitar). Atómico: no pisa la reacción de la pareja.
create or replace function public.toggle_reaction(photo_id uuid, emoji text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me text := auth.uid()::text;
  result jsonb;
begin
  if emoji not in ('❤️','😂','😍','🥺','🔥') then raise exception 'Reacción no válida'; end if;
  update public.instant_photos p
     set reactions = case when p.reactions->>me = emoji then p.reactions - me
                          else p.reactions || jsonb_build_object(me, emoji) end
   where p.id = photo_id and p.couple_id = public.my_couple_id()
  returning p.reactions into result;
  if result is null then raise exception 'Foto no encontrada'; end if;
  return result;
end $$;

-- Importar el historial de Firebase (una sola vez por pareja).
-- Cada fila trae "who": 'me' | 'partner'; aquí se traduce a los ids reales.
create or replace function public.import_legacy(data jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  cid uuid := public.my_couple_id();
  partner uuid := public.my_partner_id();
  r jsonb;
  n int := 0;
begin
  if cid is null or partner is null then raise exception 'Primero vincúlense en la app nueva.'; end if;
  perform 1 from public.couples where id = cid for update;
  if (select imported_at from public.couples where id = cid) is not null then
    raise exception 'Los datos de antes ya se importaron.';
  end if;

  if data ? 'anniversary_date' and (select anniversary_date from public.couples where id = cid) is null then
    update public.couples set anniversary_date = (data->>'anniversary_date')::timestamptz where id = cid;
  end if;

  for r in select * from jsonb_array_elements(coalesce(data->'moods', '[]')) loop
    insert into public.mood_history (couple_id, user_id, mood, text, created_at)
    values (cid, case when r->>'who' = 'me' then me else partner end, r->>'mood',
            left(coalesce(r->>'text', ''), 80), coalesce((r->>'created_at')::timestamptz, now()));
    n := n + 1;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(data->'events', '[]')) loop
    insert into public.calendar_events (couple_id, created_by, category, title, date, notes, reminder, time, created_at)
    values (cid, case when r->>'who' = 'me' then me else partner end, r->>'category',
            left(coalesce(nullif(r->>'title', ''), 'Registro'), 60), (r->>'date')::date,
            left(coalesce(r->>'notes', ''), 240), coalesce((r->>'reminder')::boolean, false),
            coalesce(r->>'time', ''), coalesce((r->>'created_at')::timestamptz, now()));
    n := n + 1;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(data->'photos', '[]')) loop
    insert into public.instant_photos (couple_id, sender_id, image_url, image_width, image_height, public_id, caption, created_at)
    values (cid, case when r->>'who' = 'me' then me else partner end, r->>'image_url',
            nullif(r->>'image_width', '')::int, nullif(r->>'image_height', '')::int, r->>'public_id',
            left(coalesce(r->>'caption', ''), 120), coalesce((r->>'created_at')::timestamptz, now()));
    n := n + 1;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(data->'pokes', '[]')) loop
    insert into public.pokes (couple_id, sender_id, receiver_id, type, message, created_at)
    values (cid,
            case when r->>'who' = 'me' then me else partner end,
            case when r->>'who' = 'me' then partner else me end,
            r->>'type', left(coalesce(r->>'message', ''), 120), coalesce((r->>'created_at')::timestamptz, now()));
    n := n + 1;
  end loop;

  update public.couples set imported_at = now() where id = cid;
  return n;
end $$;

revoke execute on all functions in schema public from anon;
grant execute on function public.get_or_create_pending_couple(), public.link_with_code(text),
  public.unlink_couple(), public.delete_my_account(), public.toggle_reaction(uuid, text),
  public.import_legacy(jsonb), public.my_couple_id(), public.my_partner_id() to authenticated;

-- ─── Tiempo real ───────────────────────────────────────────────────────────

do $$
declare t text;
begin
  foreach t in array array['profiles','couples','mood_history','calendar_events','instant_photos','pokes'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

alter table public.profiles replica identity full;
alter table public.couples replica identity full;
