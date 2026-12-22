-- Miniaturas ligeras de las fotos del chat: <pareja>/<usuario>/<id>-mini.jpg
-- No cambia ni borra mensajes. Aplicar después de 006. Se puede ejecutar varias veces.
begin;

-- Foto a la que pertenece una miniatura (null si no es una miniatura)
create or replace function public.chat_mini_of(object_name text) returns text
language sql immutable set search_path='' as $$
 select case when object_name ~ '-mini[.]jpg$' then regexp_replace(object_name,'-mini[.]jpg$','.jpg') end
$$;
revoke all on function public.chat_mini_of(text) from public,anon;
grant execute on function public.chat_mini_of(text) to authenticated,service_role;

-- La miniatura se puede leer exactamente en los mismos casos que su foto
drop policy if exists chat_mini_download on storage.objects;
create policy chat_mini_download on storage.objects for select to authenticated using (
 bucket_id='chat-private' and exists(select 1 from public.chat_messages m
 where m.media_path=public.chat_mini_of(objects.name) and m.message_type='image'
 and m.couple_id=public.my_couple_id() and not m.once_only
 and m.deleted_at is null and (m.expires_at is null or m.expires_at>now()))
);

-- Al borrar o caducar una foto, su miniatura se borra con ella
create or replace function public.chat_queue_purge() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.media_path is not null and (tg_op='DELETE' or new.media_path is null or new.opened_at is not null) then
  insert into public.chat_purge values(case when old.once_only then 'chat-once' else 'chat-private' end,old.media_path,
    now()+case when tg_op='UPDATE' and new.opened_at is not null then interval '10 minutes' else interval '0' end)
  on conflict do nothing;
  if old.message_type='image' and not old.once_only then
   insert into public.chat_purge values('chat-private',regexp_replace(old.media_path,'[.]jpg$','-mini.jpg'),now())
   on conflict do nothing;
  end if;
 end if;
 return null;
end $$;

-- La limpieza diaria no debe tratar como sobrantes las miniaturas de mensajes vivos
select cron.schedule('nosotros-expire','* * * * *',$expire$
 delete from public.chat_messages where expires_at<=now();
 insert into public.chat_purge
 select bucket_id,name,now() from storage.objects o where bucket_id in ('chat-once','chat-private')
 and created_at<now()-interval '24 hours'
 and not exists(select 1 from public.chat_messages m where m.media_path=o.name)
 and not exists(select 1 from public.chat_messages m where m.media_path=public.chat_mini_of(o.name))
 and not exists(select 1 from public.chat_stickers s where s.path=o.name)
 and not exists(select 1 from public.chat_purge q where q.bucket=o.bucket_id and q.path=o.name)
 limit 100 on conflict do nothing;
$expire$);
create or replace function public.chat_unused_files() returns table(path text)
language sql security definer set search_path='' as $$
 select o.name from storage.objects o where o.bucket_id='chat-private' and o.created_at < now()-interval '24 hours'
 and not exists(select 1 from public.chat_messages m where m.media_path=o.name)
 and not exists(select 1 from public.chat_messages m where m.media_path=public.chat_mini_of(o.name))
 and not exists(select 1 from public.chat_stickers s where s.path=o.name)
 order by o.created_at limit 100
$$;
commit;
