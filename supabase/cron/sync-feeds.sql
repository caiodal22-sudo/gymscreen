-- Agenda a sincronização das fontes automáticas (a cada 10 minutos).
-- Não é migration: depende do endereço do projeto. Rode uma vez por ambiente,
-- trocando <PROJETO> pelo id do projeto Supabase.
--
-- A chave do agendamento é gerada aqui mesmo e fica só no Vault. A função
-- sync-feeds lê a mesma chave por public.feed_worker_cron_secret() (migration
-- 0009); ninguém precisa copiar ou digitar o valor.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret(
  encode(extensions.gen_random_bytes(32), 'hex'),
  'feeds_cron_secret',
  'Chave do agendamento da função sync-feeds'
)
where not exists (select 1 from vault.secrets where name = 'feeds_cron_secret');

select cron.schedule(
  'gymscreen-sync-feeds',
  '*/10 * * * *',
  $$
  select net.http_post(
    url := 'https://<PROJETO>.supabase.co/functions/v1/sync-feeds',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'feeds_cron_secret')
    ),
    body := '{"mode": "cron"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);
