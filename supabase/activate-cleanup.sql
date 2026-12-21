-- Proyecto de Nosotros. Solo después de desplegar chat-private.
-- El secreto se crea dentro de Vault. No copiar claves a la app ni al repositorio.
begin;
do $$ begin
 if not exists(select 1 from vault.secrets where name='chat_cleanup_secret') then
   perform vault.create_secret(gen_random_uuid()::text || gen_random_uuid()::text,'chat_cleanup_secret');
 end if;
end $$;
create or replace function public.chat_cleanup_authorized(candidate text) returns boolean
language sql security definer set search_path='' as $$
 select exists(select 1 from vault.decrypted_secrets
   where name='chat_cleanup_secret' and decrypted_secret=candidate and length(candidate)>=32)
$$;
revoke all on function public.chat_cleanup_authorized(text) from public,anon,authenticated;
grant execute on function public.chat_cleanup_authorized(text) to service_role;
select cron.schedule('nosotros-purge','*/5 * * * *',$purge$
 select net.http_post(
   url := 'https://eaygaaswpdiymfhqvruq.supabase.co/functions/v1/chat-private',
   headers := jsonb_build_object('x-cleanup',(select decrypted_secret from vault.decrypted_secrets where name='chat_cleanup_secret')),
   body := '{}'::jsonb, timeout_milliseconds := 30000
 ) where exists(select 1 from public.chat_purge where due<=now());
$purge$);
commit;
