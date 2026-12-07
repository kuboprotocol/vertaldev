-- PROPOSTO — NÃO APLICADO. Fica em supabase/manual/ de propósito: supabase/migrations/ no main é aplicado sozinho em
-- produção pela integração do GitHub. Aplicar só com o OK do Laércio (mover para supabase/migrations/ ou rodar à mão).
--
-- Vertal Agent Pay (Vertal Chat / Vibe Code): livro de pedidos e histórico.
-- Serve para: idempotência (o mesmo toque nunca cobra duas vezes; uma tentativa por chave vap_<nonce>_a<n>), trava de
-- tentativa (dois toques ao mesmo tempo não abrem duas cobranças), "verificando" quando o resultado é incerto, teto
-- mensal por cliente e o histórico de pedidos. Sem esta tabela o servidor usa memória (só serve para o modo de teste).
-- Nenhum dado de cartão aqui: só bandeira, final e a referência do pagamento (pi_…).
-- amount_minor está nas casas do Stripe para a moeda (JPY sem casas; BRL/EUR duas); o teto usa amount_usd_cents.

CREATE TABLE IF NOT EXISTS public.vertal_agent_pay_orders (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  idempotency_key    text NOT NULL UNIQUE CHECK (char_length(idempotency_key) BETWEEN 16 AND 64),
  surface            text NOT NULL CHECK (surface IN ('chat', 'code')),
  merchant           text NOT NULL CHECK (merchant ~ '^[a-z0-9_]{2,40}$'),
  merchant_name      text NOT NULL CHECK (char_length(merchant_name) <= 80),
  summary            text NOT NULL CHECK (char_length(summary) <= 200),
  amount_minor       integer NOT NULL CHECK (amount_minor > 0),
  currency           text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  amount_usd_cents   integer NOT NULL CHECK (amount_usd_cents >= 0),
  status             text NOT NULL CHECK (status IN ('charging', 'needs_authentication', 'needs_cvc', 'verifying', 'paid', 'failed')),
  attempt            smallint NOT NULL DEFAULT 1 CHECK (attempt BETWEEN 1 AND 3),
  attempt_at         timestamptz NOT NULL DEFAULT now(),
  payment_reference  text CHECK (payment_reference IS NULL OR char_length(payment_reference) <= 80),
  card_brand         text NOT NULL DEFAULT '' CHECK (char_length(card_brand) <= 20),
  card_last4         text NOT NULL DEFAULT '' CHECK (char_length(card_last4) <= 4),
  sandbox            boolean NOT NULL DEFAULT true,
  error              text CHECK (error IS NULL OR char_length(error) <= 300),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS vertal_agent_pay_orders_user_idx ON public.vertal_agent_pay_orders (user_id, created_at DESC);

ALTER TABLE public.vertal_agent_pay_orders ENABLE ROW LEVEL SECURITY;

-- O cliente só lê os próprios pedidos; só o servidor (service role) escreve.
DROP POLICY IF EXISTS vertal_agent_pay_orders_select_own ON public.vertal_agent_pay_orders;
CREATE POLICY vertal_agent_pay_orders_select_own ON public.vertal_agent_pay_orders
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

REVOKE INSERT, UPDATE, DELETE ON public.vertal_agent_pay_orders FROM anon, authenticated;
GRANT SELECT ON public.vertal_agent_pay_orders TO authenticated;
