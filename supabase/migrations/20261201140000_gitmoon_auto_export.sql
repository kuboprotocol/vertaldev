-- GitMoon no Vertal: todo app criado ganha um repositório no GitMoon do próprio usuário.
-- Migração só aditiva (colunas e tabelas novas + trigger novo). Nada existente muda.
--
-- Fluxo: INSERT em public.projects → trigger grava um job em gitmoon_sync_jobs e chama a edge
-- function gitmoon-sync via pg_net. Falha nunca bloqueia a criação do app: o job fica pending e
-- o pg_cron tenta de novo (até 5 vezes).
--
-- Passo manual (NÃO está no repo): guardar a service role key no Vault, pelo SQL editor:
--   select vault.create_secret('<SERVICE_ROLE_KEY>', 'gitmoon_sync_key');
-- Sem esse segredo os jobs ficam pending e não quebram nada.

-- 1) Idioma do usuário (preenchido pelo navegador sem sobrescrever; ver src/lib/gitmoon/client.ts).
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS lang text;

-- 2) Estado da conta GitMoon do usuário (saldo e aviso de cota). Só leitura para o dono;
--    escrita apenas pela service role (gitmoon-sync).
CREATE TABLE IF NOT EXISTS public.gitmoon_accounts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  tokens_remaining integer,
  quota_empty_at timestamptz,
  checked_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.gitmoon_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read own gitmoon account" ON public.gitmoon_accounts;
CREATE POLICY "Owners read own gitmoon account"
  ON public.gitmoon_accounts FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

GRANT SELECT ON public.gitmoon_accounts TO authenticated;
GRANT ALL ON public.gitmoon_accounts TO service_role;

-- 3) Fila de envio: um job por app criado. Só a service role enxerga.
CREATE TABLE IF NOT EXISTS public.gitmoon_sync_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  user_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'done', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS gitmoon_sync_jobs_pending_idx
  ON public.gitmoon_sync_jobs (status, updated_at)
  WHERE status = 'pending';

ALTER TABLE public.gitmoon_sync_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gitmoon_sync_jobs FROM anon, authenticated;
GRANT ALL ON public.gitmoon_sync_jobs TO service_role;

-- 4) Envia um job para a edge function gitmoon-sync. Nunca levanta erro para quem chama.
CREATE OR REPLACE FUNCTION public.gitmoon_post_job(_job_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _key text;
BEGIN
  SELECT decrypted_secret INTO _key
  FROM vault.decrypted_secrets
  WHERE name = 'gitmoon_sync_key'
  ORDER BY created_at DESC
  LIMIT 1;

  IF _key IS NULL THEN
    -- Sem segredo ainda: o job continua pending e o cron tenta de novo.
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := 'https://sccizjlpwezsgaxkclot.supabase.co/functions/v1/gitmoon-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || _key
    ),
    body := jsonb_build_object('jobId', _job_id)
  );
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'gitmoon_post_job falhou para %: %', _job_id, SQLERRM;
END;
$$;

REVOKE ALL ON FUNCTION public.gitmoon_post_job(uuid) FROM PUBLIC;

-- 5) Trigger: todo app novo entra na fila. Erro aqui nunca bloqueia o INSERT do app.
CREATE OR REPLACE FUNCTION public.gitmoon_on_project_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _job_id uuid;
BEGIN
  IF NEW.user_id IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.gitmoon_sync_jobs (project_id, user_id)
  VALUES (NEW.id, NEW.user_id)
  RETURNING id INTO _job_id;

  PERFORM public.gitmoon_post_job(_job_id);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'gitmoon_on_project_insert falhou para projeto %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS gitmoon_export_on_project_insert ON public.projects;
CREATE TRIGGER gitmoon_export_on_project_insert
  AFTER INSERT ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.gitmoon_on_project_insert();

-- 6) Retentativa: jobs pendentes parados há mais de 5 minutos são reenviados (máximo de 5 tentativas
--    controladas pela própria edge function). Idempotente no GitMoon: tenant, repositório por nome e commit
--    com replace.
CREATE OR REPLACE FUNCTION public.gitmoon_retry_pending()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _job record;
  _count integer := 0;
BEGIN
  FOR _job IN
    SELECT id FROM public.gitmoon_sync_jobs
    WHERE status = 'pending'
      AND attempts < 5
      AND updated_at < now() - interval '5 minutes'
      AND created_at > now() - interval '3 days'
    ORDER BY updated_at
    LIMIT 50
  LOOP
    PERFORM public.gitmoon_post_job(_job.id);
    _count := _count + 1;
  END LOOP;
  RETURN _count;
END;
$$;

REVOKE ALL ON FUNCTION public.gitmoon_retry_pending() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'gitmoon-sync-retry';
    PERFORM cron.schedule('gitmoon-sync-retry', '*/10 * * * *', 'select public.gitmoon_retry_pending()');
  END IF;
END;
$$;
