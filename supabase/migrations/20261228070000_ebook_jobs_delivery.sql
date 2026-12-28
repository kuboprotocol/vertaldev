-- EBOOK_PAGES · 28/12/2026: o livro pronto vai para a conversa do chat mesmo que o chat tenha parado de esperar,
-- o mesmo livro pedido de novo ("Continue") acompanha o trabalho que já existe, e o modo por capítulos também roda
-- em etapas.
ALTER TABLE public.ebook_jobs ADD COLUMN IF NOT EXISTS conversation_id uuid REFERENCES public.creative_conversations(id) ON DELETE SET NULL;
ALTER TABLE public.ebook_jobs ADD COLUMN IF NOT EXISTS topic_key text;
ALTER TABLE public.ebook_jobs ADD COLUMN IF NOT EXISTS title_hint text;
ALTER TABLE public.ebook_jobs ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'pages';
ALTER TABLE public.ebook_jobs ADD COLUMN IF NOT EXISTS delivered_at timestamptz;
ALTER TABLE public.ebook_jobs ADD COLUMN IF NOT EXISTS delivered_via text;
ALTER TABLE public.ebook_jobs ADD COLUMN IF NOT EXISTS client_seen_at timestamptz;

DO $$ BEGIN
  ALTER TABLE public.ebook_jobs ADD CONSTRAINT ebook_jobs_mode_check CHECK (mode IN ('pages', 'chapters'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Livros que já terminaram antes desta mudança: não entregar de novo.
UPDATE public.ebook_jobs SET delivered_at = updated_at, delivered_via = 'legacy'
 WHERE status IN ('done', 'failed') AND delivered_at IS NULL;

CREATE INDEX IF NOT EXISTS ebook_jobs_user_repeat ON public.ebook_jobs (user_id, created_at DESC) INCLUDE (status, topic_key, conversation_id);

COMMENT ON COLUMN public.ebook_jobs.conversation_id IS 'Conversa do Vertal Chat que pediu o livro: o livro pronto é entregue lá.';
COMMENT ON COLUMN public.ebook_jobs.delivered_via IS 'client (o chat mostrou), server (gravado na conversa pela ação deliver) ou legacy.';
