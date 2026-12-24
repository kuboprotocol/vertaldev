-- VERTAL_FLAGS: botões de liga e desliga das Edge Functions guardados no banco, porque o projeto chegou ao limite de
-- 100 chaves (Edge Function Secrets). As funções leem a chave do Supabase primeiro e, sem ela, esta tabela.
-- Só nomes VERTAL_* (o código ainda ignora nomes com KEY/TOKEN/SECRET/PASSWORD: segredo fica nas chaves).
CREATE TABLE IF NOT EXISTS public.vertal_flags (
  name text PRIMARY KEY CHECK (name ~ '^VERTAL_[A-Z0-9_]{1,80}$'),
  value text NOT NULL CHECK (char_length(value) <= 2000),
  note text CHECK (note IS NULL OR char_length(note) <= 300),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.vertal_flags ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vertal_flags FROM anon;
REVOKE ALL ON public.vertal_flags FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vertal_flags TO authenticated;
GRANT ALL ON public.vertal_flags TO service_role;

DROP POLICY IF EXISTS "vertal_flags admin" ON public.vertal_flags;
CREATE POLICY "vertal_flags admin" ON public.vertal_flags
  FOR ALL TO authenticated
  USING (public.has_role('admin'))
  WITH CHECK (public.has_role('admin'));

CREATE OR REPLACE FUNCTION public.vertal_flags_touch() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS vertal_flags_touch ON public.vertal_flags;
CREATE TRIGGER vertal_flags_touch BEFORE UPDATE ON public.vertal_flags
  FOR EACH ROW EXECUTE FUNCTION public.vertal_flags_touch();

COMMENT ON TABLE public.vertal_flags IS 'Botões de liga e desliga das Edge Functions (VERTAL_*). A chave do Supabase, se existir, vale primeiro.';
