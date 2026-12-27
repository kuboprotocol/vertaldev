-- WEB_PUSH: notificação por push do site vertal.dev (docs/PUSH-VERTAL-DEV.md). Só tabelas novas; nada existente muda.
-- O navegador nunca lê nem grava direto: tudo passa pela função web-push (service_role). A pessoa pode ver e apagar
-- os próprios aparelhos.

CREATE TABLE IF NOT EXISTS public.web_push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE CHECK (char_length(endpoint) <= 1000 AND endpoint LIKE 'https://%'),
  p256dh text NOT NULL CHECK (char_length(p256dh) <= 120),
  auth text NOT NULL CHECK (char_length(auth) <= 40),
  label text CHECK (label IS NULL OR char_length(label) <= 80),
  public_key text CHECK (public_key IS NULL OR char_length(public_key) <= 120),
  fail_count integer NOT NULL DEFAULT 0,
  last_ok_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS web_push_subscriptions_user_idx ON public.web_push_subscriptions (user_id, created_at DESC);

ALTER TABLE public.web_push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.web_push_subscriptions FROM anon;
REVOKE ALL ON public.web_push_subscriptions FROM authenticated;
GRANT SELECT, DELETE ON public.web_push_subscriptions TO authenticated;
GRANT ALL ON public.web_push_subscriptions TO service_role;

DROP POLICY IF EXISTS "web_push_subscriptions own read" ON public.web_push_subscriptions;
CREATE POLICY "web_push_subscriptions own read" ON public.web_push_subscriptions
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS "web_push_subscriptions own delete" ON public.web_push_subscriptions;
CREATE POLICY "web_push_subscriptions own delete" ON public.web_push_subscriptions
  FOR DELETE TO authenticated USING (user_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.web_push_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  reminders boolean NOT NULL DEFAULT true,
  chat_tasks boolean NOT NULL DEFAULT true,
  messages boolean NOT NULL DEFAULT true,
  builds boolean NOT NULL DEFAULT true,
  show_preview boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.web_push_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.web_push_settings FROM anon;
REVOKE ALL ON public.web_push_settings FROM authenticated;
GRANT SELECT ON public.web_push_settings TO authenticated;
GRANT ALL ON public.web_push_settings TO service_role;

DROP POLICY IF EXISTS "web_push_settings own read" ON public.web_push_settings;
CREATE POLICY "web_push_settings own read" ON public.web_push_settings
  FOR SELECT TO authenticated USING (user_id = auth.uid());

COMMENT ON TABLE public.web_push_subscriptions IS 'WEB_PUSH: aparelhos que ligaram as notificações do vertal.dev (Web Push).';
COMMENT ON TABLE public.web_push_settings IS 'WEB_PUSH: quais avisos cada pessoa quer receber.';
