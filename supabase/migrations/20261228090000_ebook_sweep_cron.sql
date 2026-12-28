-- EBOOK_PAGES · 28/12/2026: livro em etapas não depende do chat aberto. A cada minuto o pg_cron chama a varredura do
-- creative-ebook: etapa que morreu é chamada de novo e livro pronto não entregue vai para a conversa.
-- A chave anon (pública) vem do Vault (segredo ebook_sweep_anon_key); sem ela o agendamento não é criado.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'ebook-jobs-sweep';
    PERFORM cron.schedule('ebook-jobs-sweep', '* * * * *', $cron$
      select net.http_post(
        url := 'https://sccizjlpwezsgaxkclot.supabase.co/functions/v1/creative-ebook',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'Authorization', 'Bearer ' || coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'ebook_sweep_anon_key'), ''),
          'apikey', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'ebook_sweep_anon_key'), '')),
        body := '{"action":"sweep"}'::jsonb,
        timeout_milliseconds := 10000)
    $cron$);
  END IF;
END $$;
