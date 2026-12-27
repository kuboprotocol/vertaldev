-- BG_TASKS: tarefas do Vertal Chat e do Vibe Code que continuam no servidor quando a pessoa sai da tela
-- (docs/TAREFAS-EM-SEGUNDO-PLANO.md). Só uma tabela nova; nada existente muda.
-- O navegador só LÊ as próprias linhas (para mostrar o andamento ao voltar). Quem grava são as funções (service_role).

CREATE TABLE IF NOT EXISTS public.agent_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  surface text NOT NULL CHECK (surface IN ('chat', 'vibe')),
  conversation_id text NOT NULL CHECK (char_length(conversation_id) <= 80),
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'waiting_job', 'needs_device', 'done', 'failed', 'stopped')),
  title text NOT NULL DEFAULT '' CHECK (char_length(title) <= 200),
  -- Estado do laço do chat (histórico, resultados, respostas). Nunca guarda chave nem token.
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Ações que só o aparelho faz (painel, aprovação, navegador…): o chat espera a pessoa voltar.
  pending jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Últimas linhas do andamento (o que já saiu), para a tela e para o aviso.
  progress jsonb NOT NULL DEFAULT '[]'::jsonb,
  steps integer NOT NULL DEFAULT 0,
  last_label text NOT NULL DEFAULT '' CHECK (char_length(last_label) <= 200),
  reason text CHECK (reason IS NULL OR char_length(reason) <= 60),
  error text CHECK (error IS NULL OR char_length(error) <= 500),
  stop_requested boolean NOT NULL DEFAULT false,
  client_gone boolean NOT NULL DEFAULT false,
  lease_until timestamptz,
  seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS agent_runs_user_idx ON public.agent_runs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS agent_runs_conversation_idx ON public.agent_runs (conversation_id, created_at DESC);
-- Uma tarefa em andamento por conversa.
CREATE UNIQUE INDEX IF NOT EXISTS agent_runs_one_active_per_conversation
  ON public.agent_runs (surface, conversation_id) WHERE status IN ('running', 'waiting_job', 'needs_device');

ALTER TABLE public.agent_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_runs FROM anon;
REVOKE ALL ON public.agent_runs FROM authenticated;
GRANT SELECT ON public.agent_runs TO authenticated;
GRANT ALL ON public.agent_runs TO service_role;

DROP POLICY IF EXISTS "agent_runs own read" ON public.agent_runs;
CREATE POLICY "agent_runs own read" ON public.agent_runs
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- Lease: um passo por vez em cada tarefa (dois passos ao mesmo tempo nunca rodam a mesma rodada duas vezes).
CREATE OR REPLACE FUNCTION public.agent_run_claim(p_id uuid, p_seconds integer DEFAULT 420)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  ok boolean;
BEGIN
  UPDATE public.agent_runs
     SET lease_until = now() + make_interval(secs => GREATEST(30, LEAST(p_seconds, 900))), updated_at = now()
   WHERE id = p_id
     AND status IN ('running', 'waiting_job')
     AND stop_requested = false
     AND (lease_until IS NULL OR lease_until < now())
  RETURNING true INTO ok;
  RETURN COALESCE(ok, false);
END;
$$;
REVOKE ALL ON FUNCTION public.agent_run_claim(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_run_claim(uuid, integer) TO service_role;

COMMENT ON TABLE public.agent_runs IS 'BG_TASKS: tarefas do Vertal Chat e do Vibe Code que seguem no servidor quando a pessoa sai da tela.';
