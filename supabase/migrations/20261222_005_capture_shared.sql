-- ═══════════════════════════════════════════════════════════════════════════
-- Nosotros · protección de capturas compartida por la pareja
-- Solo añade una columna nullable. No borra ni modifica datos. Se puede volver a correr.
-- Cada teléfono aplica la opción más estricta entre la suya y la de su pareja.
-- ═══════════════════════════════════════════════════════════════════════════

-- allow / chat / photos / all · null = versión anterior de la app (se trata como allow)
alter table public.profiles add column if not exists capture_protection text;
do $$ begin
  alter table public.profiles add constraint profiles_capture_protection_check
    check (capture_protection is null or capture_protection in ('allow', 'chat', 'photos', 'all'));
exception when duplicate_object then null; end $$;

grant update (capture_protection) on public.profiles to authenticated;
