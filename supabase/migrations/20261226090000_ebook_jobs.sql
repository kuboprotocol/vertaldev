-- EBOOK_PAGES: e-book do Vertal Chat com o número de páginas pedido, escrito em etapas curtas (cada uma bem abaixo
-- do limite de 150 s das Edge Functions). Um trabalho por pedido; cada parte do livro é uma linha em ebook_job_parts
-- (partes escritas em paralelo não disputam a mesma linha). Só a Edge Function (service_role) escreve; o dono lê o
-- próprio trabalho.
CREATE TABLE IF NOT EXISTS public.ebook_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'outline', 'writing', 'finishing', 'done', 'failed')),
  topic text NOT NULL CHECK (char_length(topic) BETWEEN 1 AND 2000),
  language text NOT NULL DEFAULT 'pt-BR',
  pages int NOT NULL CHECK (pages BETWEEN 1 AND 1000),
  target_words int NOT NULL,
  chapters int NOT NULL,
  outline jsonb,
  total_units int NOT NULL DEFAULT 0,
  done_units int NOT NULL DEFAULT 0,
  topup_rounds int NOT NULL DEFAULT 0,
  steps int NOT NULL DEFAULT 0,
  credits int NOT NULL DEFAULT 0,
  charge_key text,
  charged boolean NOT NULL DEFAULT false,
  refunded boolean NOT NULL DEFAULT false,
  lease_until timestamptz,
  error text,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ebook_jobs_user_created ON public.ebook_jobs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ebook_jobs_active ON public.ebook_jobs (status, updated_at) WHERE status NOT IN ('done', 'failed');

CREATE TABLE IF NOT EXISTS public.ebook_job_parts (
  job_id uuid NOT NULL REFERENCES public.ebook_jobs(id) ON DELETE CASCADE,
  idx int NOT NULL,
  chapter int NOT NULL,
  part int NOT NULL,
  parts int NOT NULL DEFAULT 1,
  target_words int NOT NULL,
  text text,
  words int NOT NULL DEFAULT 0,
  tries int NOT NULL DEFAULT 0,
  truncated boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (job_id, idx)
);

ALTER TABLE public.ebook_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ebook_job_parts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ebook_jobs FROM anon;
REVOKE ALL ON public.ebook_jobs FROM authenticated;
REVOKE ALL ON public.ebook_job_parts FROM anon;
REVOKE ALL ON public.ebook_job_parts FROM authenticated;
GRANT SELECT ON public.ebook_jobs TO authenticated;
GRANT ALL ON public.ebook_jobs TO service_role;
GRANT ALL ON public.ebook_job_parts TO service_role;

DROP POLICY IF EXISTS "ebook_jobs owner read" ON public.ebook_jobs;
CREATE POLICY "ebook_jobs owner read" ON public.ebook_jobs
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.ebook_jobs_touch() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS ebook_jobs_touch ON public.ebook_jobs;
CREATE TRIGGER ebook_jobs_touch BEFORE UPDATE ON public.ebook_jobs
  FOR EACH ROW EXECUTE FUNCTION public.ebook_jobs_touch();

-- Uma etapa por vez em cada trabalho: pega a vez só se ninguém estiver com ela (ou se a vez anterior venceu).
CREATE OR REPLACE FUNCTION public.ebook_job_claim(_job_id uuid, _seconds int) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ok boolean;
BEGIN
  UPDATE public.ebook_jobs
     SET lease_until = now() + make_interval(secs => GREATEST(10, LEAST(_seconds, 300))), steps = steps + 1
   WHERE id = _job_id
     AND status NOT IN ('done', 'failed')
     AND (lease_until IS NULL OR lease_until < now())
  RETURNING true INTO ok;
  RETURN COALESCE(ok, false);
END $$;

REVOKE ALL ON FUNCTION public.ebook_job_claim(uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ebook_job_claim(uuid, int) TO service_role;

COMMENT ON TABLE public.ebook_jobs IS 'EBOOK_PAGES: e-books do Vertal Chat por número de páginas, escritos em etapas (creative-ebook).';
COMMENT ON TABLE public.ebook_job_parts IS 'EBOOK_PAGES: partes de cada e-book (uma chamada de IA cada).';
