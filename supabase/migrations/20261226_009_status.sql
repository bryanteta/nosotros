-- Estados emocionales temporales. Una sola fila por persona, siempre la vigente: sin historial.
-- Independiente del mood (profiles.current_mood), que no caduca y sí guarda su semana.
-- No cambia ni borra datos existentes. Aplicar después de 008. Se puede ejecutar varias veces.
begin;

-- Avisarme cuando mi pareja comparte un estado (lo decide quien recibe)
alter table public.chat_preferences add column if not exists status_notify boolean not null default true;

create table if not exists public.couple_status (
 user_id uuid primary key references public.profiles(id) on delete cascade,
 couple_id uuid not null references public.couples(id) on delete cascade,
 -- Solo cambia de número: es lo único que viaja por Realtime
 rev bigint not null default 1,
 preset text check (preset ~ '^[a-z_]{1,24}$'),
 emoji text check (char_length(emoji) between 1 and 16 and emoji !~ '[[:alpha:][:space:]]'),
 body text check (char_length(body) between 1 and 60 and body=btrim(body)),
 hidden boolean not null default false,
 announce boolean not null default false,
 set_at timestamptz,
 -- null = hasta quitarlo
 expires_at timestamptz,
 notified_at timestamptz,
 check ((emoji is null)=(body is null))
);
create index if not exists couple_status_couple_idx on public.couple_status(couple_id);
alter table public.couple_status enable row level security;
revoke all on public.couple_status from public,anon,authenticated;
-- El contenido no se puede consultar directamente, ni recibir por Realtime: solo con status_get
grant select (user_id,couple_id,rev) on public.couple_status to authenticated;
drop policy if exists couple_status_select on public.couple_status;
create policy couple_status_select on public.couple_status for select to authenticated using (
 couple_id=(select public.my_couple_id()) and user_id in ((select auth.uid()),(select public.my_partner_id()))
);

-- Lo vigente según la hora del servidor. Lo oculto solo lo ve su autor.
create or replace function public.status_get()
returns table(user_id uuid,rev bigint,preset text,emoji text,body text,hidden boolean,announce boolean,
 set_at timestamptz,left_ms double precision)
language sql stable security definer set search_path='' as $$
 select s.user_id,s.rev,s.preset,s.emoji,s.body,s.hidden,
  s.announce and (s.user_id=auth.uid()
   or coalesce((select p.status_notify from public.chat_preferences p where p.user_id=auth.uid()),true)),
  s.set_at,(extract(epoch from s.expires_at-now())*1000)::double precision
 from public.couple_status s
 where s.couple_id=public.my_couple_id() and s.user_id in (auth.uid(),public.my_partner_id())
 and s.emoji is not null and (s.expires_at is null or s.expires_at>now())
 and (s.user_id=auth.uid() or not s.hidden)
$$;
revoke all on function public.status_get() from public,anon;
grant execute on function public.status_get() to authenticated;

-- minutes: 30, 60, 240, 480 o 1440; null = hasta quitarlo; 0 = conservar el vencimiento actual
create or replace function public.status_set(preset text,emoji text,body text,minutes int,hidden boolean,announce boolean)
returns void language plpgsql security definer set search_path='' as $$
declare
 me uuid := auth.uid();
 cid uuid := public.my_couple_id();
 peer uuid := public.my_partner_id();
 old public.couple_status;
 until_at timestamptz;
 token text; privacy text; who text; title text; content text; chan text := 'default';
 p public.chat_preferences;
 local_t time;
begin
 if me is null or cid is null or peer is null then raise exception 'Sin pareja'; end if;
 if minutes is not null and minutes not in (0,30,60,240,480,1440) then raise exception 'Duración no válida'; end if;
 insert into public.couple_status(user_id,couple_id) values(me,cid) on conflict do nothing;
 select * into old from public.couple_status s where s.user_id=me for update;
 if minutes=0 then
  if old.emoji is null or old.expires_at<=now() then raise exception 'Ese estado ya terminó. Elige una duración.'; end if;
  until_at := old.expires_at;
 elsif minutes is not null then
  until_at := now()+make_interval(mins=>minutes);
 end if;
 update public.couple_status s set couple_id=cid,rev=s.rev+1,preset=status_set.preset,emoji=btrim(status_set.emoji),
  body=btrim(status_set.body),hidden=coalesce(status_set.hidden,false),
  announce=coalesce(status_set.announce,false) and not coalesce(status_set.hidden,false),
  set_at=case when minutes=0 then old.set_at else now() end,expires_at=until_at
 where s.user_id=me;

 -- Aviso: solo si quien comparte lo pide y quien recibe lo permite; como mucho uno por minuto
 if not coalesce(announce,false) or coalesce(hidden,false) or old.notified_at>now()-interval '1 minute' then return; end if;
 begin
  select pr.push_token,pr.notification_privacy into token,privacy from public.profiles pr where pr.id=peer;
  if token is null or token !~ '^Expo(nent)?PushToken\[' then return; end if;
  select * into p from public.chat_preferences c where c.user_id=peer;
  if p.user_id is not null then
   if not p.status_notify or p.muted_until>now() then return; end if;
   if p.quiet_start is not null and p.quiet_end is not null then
    local_t := (now() at time zone p.time_zone)::time;
    if (case when p.quiet_start<=p.quiet_end then local_t>=p.quiet_start and local_t<p.quiet_end
     else local_t>=p.quiet_start or local_t<p.quiet_end end) then chan := 'chat_silent'; end if;
   end if;
  end if;
  select split_part(coalesce(nullif(pr.display_name,''),'Tu pareja'),' ',1) into who from public.profiles pr where pr.id=me;
  title := who||' compartió cómo está';
  content := btrim(emoji)||' '||btrim(body);
  if privacy='generic' then title := 'Nosotros'; content := 'Tienes una nueva notificación';
  elsif privacy='sender' then title := who; content := 'Tienes una nueva notificación'; end if;
  perform net.http_post(
   url := 'https://exp.host/--/api/v2/push/send',
   headers := jsonb_build_object('Content-Type','application/json','Accept','application/json'),
   body := jsonb_build_object('to',token,'title',title,'body',content,'data',jsonb_build_object('kind','status'),
    'channelId',chan,'sound',case when chan='default' then 'default' end,'priority','high'));
  update public.couple_status s set notified_at=now() where s.user_id=me;
 exception when others then null; -- un aviso fallido no impide compartir el estado
 end;
end $$;
revoke all on function public.status_set(text,text,text,int,boolean,boolean) from public,anon;
grant execute on function public.status_set(text,text,text,int,boolean,boolean) to authenticated;

-- Quitarlo vacía la fila en el acto (no se borra: un DELETE en Realtime no se filtra por pareja)
create or replace function public.status_clear() returns void
language sql security definer set search_path='' as $$
 update public.couple_status set rev=rev+1,preset=null,emoji=null,body=null,hidden=false,announce=false,
  set_at=null,expires_at=null where user_id=auth.uid() and emoji is not null
$$;
revoke all on function public.status_clear() from public,anon;
grant execute on function public.status_clear() to authenticated;

-- Lo caducado deja de verse al instante (status_get); esto vacía además su contenido
create or replace function public.status_sweep() returns void
language sql security definer set search_path='' as $$
 update public.couple_status set rev=rev+1,preset=null,emoji=null,body=null,hidden=false,announce=false,
  set_at=null,expires_at=null where expires_at<=now()
$$;
revoke all on function public.status_sweep() from public,anon,authenticated;
select cron.schedule('nosotros-status','*/10 * * * *','select public.status_sweep()');

do $$ begin
 alter publication supabase_realtime add table public.couple_status;
exception when duplicate_object then null; end $$;
commit;
