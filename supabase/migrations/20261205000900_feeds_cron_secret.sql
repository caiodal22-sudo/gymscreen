-- =============================================================================
-- GymScreen — Chave do agendamento das fontes automáticas
--
-- O pg_cron chama a função sync-feeds com o cabeçalho x-cron-secret. A chave
-- fica só no Vault do banco (gerada lá, nunca digitada nem copiada). A edge
-- function lê a mesma chave por esta função, que só o service_role executa.
-- Se a secret FEEDS_CRON_SECRET existir nas edge functions, ela tem
-- preferência (útil fora do Supabase).
-- =============================================================================

create or replace function public.feed_worker_cron_secret()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'feeds_cron_secret' limit 1);
end;
$$;

comment on function public.feed_worker_cron_secret() is 'Chave do agendamento (Vault: feeds_cron_secret). Só service_role.';

revoke execute on function public.feed_worker_cron_secret() from public, anon, authenticated;
grant execute on function public.feed_worker_cron_secret() to service_role;
