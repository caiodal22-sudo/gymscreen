-- Agenda a sincronização das fontes automáticas (a cada 10 minutos).
-- Não é migration: depende do endereço do projeto. Rode uma vez por ambiente,
-- trocando <PROJETO> e <SEGREDO> (o mesmo valor de FEEDS_CRON_SECRET nas
-- secrets das edge functions).

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Segredo guardado no Vault (não fica no texto do job).
select vault.create_secret('<SEGREDO>', 'feeds_cron_secret', 'Chave do agendamento da função sync-feeds');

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
