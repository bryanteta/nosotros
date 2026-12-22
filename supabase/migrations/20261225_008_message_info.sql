-- Información de mensajes: hora exacta de entrega, lectura y apertura/reproducción.
-- No cambia ni borra mensajes ni rellena horas pasadas: lo anterior queda "no disponible".
-- Aplicar después de 007. Se puede ejecutar varias veces.
begin;

-- ─── Preferencia ───────────────────────────────────────────────────────────
alter table public.chat_preferences add column if not exists share_receipts boolean not null default true;

-- ─── Marcas acumulativas ───────────────────────────────────────────────────
-- last_read_at es lo que ve la pareja; own_read_at es privada y sirve para mis no leídos.
alter table public.chat_read_state add column if not exists own_read_at timestamptz not null default 'epoch';
update public.chat_read_state set own_read_at=last_read_at where own_read_at<last_read_at;
-- La pareja solo puede consultar las marcas compartidas, no own_read_at ni active_until
revoke select on public.chat_read_state from authenticated;
grant select (couple_id,user_id,last_read_at,last_delivered_at) on public.chat_read_state to authenticated;

-- ─── Eventos ───────────────────────────────────────────────────────────────
-- Una fila por mensaje y tipo; la clave primaria impide repetirlos.
-- Al borrarse o caducar el mensaje se van con él (cascade).
create table if not exists public.chat_message_events (
 message_id uuid not null references public.chat_messages(id) on delete cascade,
 kind text not null check (kind in ('delivered','read','opened')),
 user_id uuid not null references public.profiles(id) on delete cascade,
 couple_id uuid not null references public.couples(id) on delete cascade,
 at timestamptz not null default now(),
 -- false: ocurrió con las confirmaciones desactivadas; nunca se muestra a la pareja
 shared boolean not null default true,
 primary key (message_id,kind)
);
create index if not exists chat_message_events_user_idx on public.chat_message_events(user_id);
create index if not exists chat_message_events_couple_idx on public.chat_message_events(couple_id);
alter table public.chat_message_events enable row level security;
revoke all on public.chat_message_events from public,anon,authenticated;
grant select on public.chat_message_events to authenticated;

-- Solo responde sobre mí o mi pareja actual
create or replace function public.chat_shares_receipts(who uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(who=auth.uid() or who=public.my_partner_id(),false)
  and coalesce((select p.share_receipts from public.chat_preferences p where p.user_id=who),true)
$$;
revoke all on function public.chat_shares_receipts(uuid) from public,anon;
grant execute on function public.chat_shares_receipts(uuid) to authenticated;

-- El autor ve lo compartido; quien recibe, solo lo suyo. La subconsulta respeta la RLS de
-- mensajes, así que un mensaje caducado deja de tener información aunque aún no se haya limpiado.
drop policy if exists chat_events_select on public.chat_message_events;
create policy chat_events_select on public.chat_message_events for select to authenticated using (
 couple_id=(select public.my_couple_id()) and exists(
  select 1 from public.chat_messages m where m.id=message_id and m.deleted_at is null
  and (user_id=(select auth.uid()) or (m.sender_id=(select auth.uid())
   and (kind='delivered' or (shared and public.chat_shares_receipts(user_id))))))
);

-- ─── Entregado y leído ─────────────────────────────────────────────────────
-- Misma firma que antes: las versiones anteriores de la app siguen funcionando.
create or replace function public.chat_mark(delivered_until timestamptz, read_until timestamptz, active_seconds int default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
 cid uuid := public.my_couple_id();
 me uuid := auth.uid();
 peer uuid := public.my_partner_id();
 s public.chat_read_state;
 share boolean;
begin
 if cid is null then raise exception 'Sin pareja'; end if;
 -- Nunca por delante de la hora del servidor
 read_until := least(coalesce(read_until,'epoch'),now());
 delivered_until := greatest(least(coalesce(delivered_until,'epoch'),now()),read_until);
 share := public.chat_shares_receipts(me);
 insert into public.chat_read_state(couple_id,user_id) values(cid,me) on conflict do nothing;
 select * into s from public.chat_read_state r where r.couple_id=cid and r.user_id=me for update;
 -- Solo los mensajes entre la marca anterior y la nueva: sin avance no se escribe nada
 if delivered_until>s.last_delivered_at then
  insert into public.chat_message_events(message_id,kind,user_id,couple_id)
  select m.id,'delivered',me,cid from public.chat_messages m
  where m.couple_id=cid and m.sender_id=peer and m.deleted_at is null
  and m.created_at>s.last_delivered_at and m.created_at<=delivered_until
  on conflict do nothing;
 end if;
 if read_until>s.own_read_at then
  insert into public.chat_message_events(message_id,kind,user_id,couple_id,shared)
  select m.id,'read',me,cid,share from public.chat_messages m
  where m.couple_id=cid and m.sender_id=peer and m.deleted_at is null
  and m.created_at>s.own_read_at and m.created_at<=read_until
  on conflict do nothing;
 end if;
 if delivered_until>s.last_delivered_at or read_until>s.own_read_at
  or (share and read_until>s.last_read_at) or active_seconds is not null then
  update public.chat_read_state r set
   last_delivered_at=greatest(s.last_delivered_at,delivered_until),
   own_read_at=greatest(s.own_read_at,read_until),
   last_read_at=case when share then greatest(s.last_read_at,read_until) else s.last_read_at end,
   active_until=case when active_seconds is null then s.active_until
    when active_seconds>0 then now()+make_interval(secs=>least(active_seconds,120)) end,
   updated_at=now()
  where r.couple_id=cid and r.user_id=me;
 end if;
end $$;
revoke all on function public.chat_mark(timestamptz,timestamptz,int) from public,anon;
grant execute on function public.chat_mark(timestamptz,timestamptz,int) to authenticated;

-- ─── Foto abierta, audio o video reproducido ───────────────────────────────
-- Los de una sola apertura ya guardan la suya en chat_messages.opened_at (chat_claim).
create or replace function public.chat_opened(mid uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 insert into public.chat_message_events(message_id,kind,user_id,couple_id,shared)
 select m.id,'opened',auth.uid(),m.couple_id,public.chat_shares_receipts(auth.uid())
 from public.chat_messages m
 where m.id=mid and m.couple_id=public.my_couple_id() and m.sender_id<>auth.uid()
 and m.message_type in ('image','voice','video') and not m.once_only
 and m.deleted_at is null and (m.expires_at is null or m.expires_at>now())
 -- Un mensaje anterior a esta función pudo abrirse antes: no se le inventa una "primera vez"
 and (exists(select 1 from public.chat_message_events e where e.message_id=m.id and e.kind='delivered')
  or m.created_at>coalesce((select r.last_delivered_at from public.chat_read_state r
   where r.couple_id=m.couple_id and r.user_id=auth.uid()),'epoch'))
 on conflict do nothing;
end $$;
revoke all on function public.chat_opened(uuid) from public,anon;
grant execute on function public.chat_opened(uuid) to authenticated;

-- ─── Mi marca privada y mis no leídos ──────────────────────────────────────
create or replace function public.chat_my_read_at() returns timestamptz
language sql stable security definer set search_path='' as $$
 select r.own_read_at from public.chat_read_state r
 where r.couple_id=public.my_couple_id() and r.user_id=auth.uid()
$$;
revoke all on function public.chat_my_read_at() from public,anon;
grant execute on function public.chat_my_read_at() to authenticated;

create or replace function public.chat_unread_count() returns int
language sql stable security definer set search_path = '' as $$
 select count(*)::int from public.chat_messages m
 where m.couple_id=public.my_couple_id() and m.sender_id<>auth.uid() and m.deleted_at is null
 and m.created_at>coalesce(public.chat_my_read_at(),'epoch')
 and not exists(select 1 from public.chat_hidden_messages h where h.user_id=auth.uid() and h.message_id=m.id)
$$;
revoke all on function public.chat_unread_count() from public,anon;
grant execute on function public.chat_unread_count() to authenticated;

-- ─── Eliminar para ambos borra también sus eventos ─────────────────────────
create or replace function public.chat_drop_events() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 delete from public.chat_message_events where message_id=new.id;
 return null;
end $$;
revoke all on function public.chat_drop_events() from public,anon,authenticated;
drop trigger if exists chat_messages_drop_events on public.chat_messages;
create trigger chat_messages_drop_events after update of deleted_at on public.chat_messages
 for each row when (new.deleted_at is not null) execute function public.chat_drop_events();
commit;
