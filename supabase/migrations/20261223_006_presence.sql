-- Una sola marca por usuario y pareja. Sin historial. Solo se publica al activar la opción.
begin;
create table if not exists public.chat_presence (
 couple_id uuid references public.couples(id) on delete cascade,
 user_id uuid references public.profiles(id) on delete cascade,
 seen_at timestamptz default now(),
 primary key(couple_id,user_id)
);
alter table public.chat_presence enable row level security;
revoke all on public.chat_presence from public, anon, authenticated;
grant select on public.chat_presence to authenticated;
drop policy if exists presence_pair on public.chat_presence;
create policy presence_pair on public.chat_presence for select to authenticated using
 (couple_id=public.my_couple_id() and user_id in (auth.uid(),public.my_partner_id()));

-- Una sesión antigua nunca puede volver a activar el permiso con un latido.
create or replace function public.chat_presence_update(pair uuid,enabled boolean default null)
returns void language plpgsql security definer set search_path='' as $$
begin
 if pair is distinct from public.my_couple_id() or public.my_partner_id() is null or auth.uid() is null
 then raise exception 'Sin pareja'; end if;
 if enabled is true then
   insert into public.chat_presence(couple_id,user_id) values(pair,auth.uid())
   on conflict(couple_id,user_id) do update set seen_at=now();
 elsif enabled is false then
   update public.chat_presence set seen_at=null where couple_id=pair and user_id=auth.uid();
 else
   update public.chat_presence set seen_at=now() where couple_id=pair and user_id=auth.uid() and seen_at is not null;
 end if;
end $$;
revoke all on function public.chat_presence_update(uuid,boolean) from public,anon;
grant execute on function public.chat_presence_update(uuid,boolean) to authenticated;
drop policy if exists app_presence_read on realtime.messages;
create policy app_presence_read on realtime.messages for select to authenticated using
 (extension='presence' and realtime.topic()='app:'||public.my_couple_id()::text);
drop policy if exists app_presence_write on realtime.messages;
create policy app_presence_write on realtime.messages for insert to authenticated with check
 (extension='presence' and realtime.topic()='app:'||public.my_couple_id()::text);
do $$ begin
 alter publication supabase_realtime add table public.chat_presence;
exception when duplicate_object then null; end $$;
create or replace function public.chat_sync_time() returns timestamptz language sql stable as $$ select now() $$;
revoke all on function public.chat_sync_time() from public,anon;
grant execute on function public.chat_sync_time() to authenticated;
create index if not exists chat_changes_cursor on public.chat_messages(couple_id,updated_at,id);
commit;
