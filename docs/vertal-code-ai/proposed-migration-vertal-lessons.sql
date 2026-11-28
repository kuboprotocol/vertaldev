-- PROPOSTA (NÃO APLICADA). Não mova para supabase/migrations sem o OK do Laércio:
-- tudo o que entra em supabase/migrations no main é aplicado em produção pela integração do Supabase.
--
-- Tabela própria para as lições do agente (memória que aprende com erros). HOJE NÃO É NECESSÁRIA:
-- o código funciona com o que já existe em produção (vertal_chat_memories para as lições
-- confirmadas e ai_gateway_cache para o candidato pendente). Esta tabela só traz:
--   • escopo por projeto de verdade (coluna project_id, em vez do rótulo no texto);
--   • contagem de acertos/falhas por assinatura (para pesar a lição);
--   • as lições fora da memória "pessoal" do Vertal Chat.
-- Quando aplicada, trocar vertalLessonsStore.ts para ler/gravar aqui (o resto não muda).

CREATE TABLE IF NOT EXISTS public.vertal_agent_lessons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id UUID NULL,
  kind TEXT NOT NULL CHECK (kind IN ('build', 'runtime', 'lint')),
  signature_key TEXT NOT NULL CHECK (char_length(signature_key) BETWEEN 3 AND 300),
  error_message TEXT NOT NULL CHECK (char_length(error_message) BETWEEN 3 AND 200),
  fix TEXT NOT NULL CHECK (char_length(fix) BETWEEN 3 AND 300),
  outcome TEXT NOT NULL CHECK (outcome IN ('worked', 'failed')),
  hits INTEGER NOT NULL DEFAULT 1 CHECK (hits >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vertal_agent_lessons_sig
  ON public.vertal_agent_lessons (user_id, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid), signature_key, outcome);
CREATE INDEX IF NOT EXISTS idx_vertal_agent_lessons_user_updated
  ON public.vertal_agent_lessons (user_id, updated_at DESC);

ALTER TABLE public.vertal_agent_lessons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "vertal_agent_lessons_select_own" ON public.vertal_agent_lessons;
CREATE POLICY "vertal_agent_lessons_select_own" ON public.vertal_agent_lessons
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "vertal_agent_lessons_delete_own" ON public.vertal_agent_lessons;
CREATE POLICY "vertal_agent_lessons_delete_own" ON public.vertal_agent_lessons
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

REVOKE ALL ON public.vertal_agent_lessons FROM anon;
GRANT SELECT, DELETE ON public.vertal_agent_lessons TO authenticated;
GRANT ALL ON public.vertal_agent_lessons TO service_role;
