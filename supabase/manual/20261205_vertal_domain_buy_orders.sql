-- PROPOSTO — NÃO APLICADO. Fica em supabase/manual/ de propósito: supabase/migrations/ no main é aplicado sozinho em
-- produção pela integração do GitHub. Aplicar só com o OK do Laércio (mover para supabase/migrations/ ou rodar à mão).
--
-- "Compro o domínio pra você" (Vertal Chat / Vibe Code / builder): livro de pedidos de domínio.
-- Serve para: idempotência (a mesma aprovação nunca cobra duas vezes), tetos de gasto (por cliente e geral, 30 dias)
-- e auditoria (cobrança, registro, estorno). Sem esta tabela o modo REAL recusa a compra (fail closed); o modo teste
-- usa memória. Nenhum dado de cartão aqui: só a referência do pagamento (pi_…) e o valor.
-- amount_minor está nas casas do Stripe para a moeda (JPY sem casas; BRL/EUR duas); os tetos usam amount_usd_cents.

CREATE TABLE IF NOT EXISTS public.vertal_domain_buy_orders (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  idempotency_key    text NOT NULL UNIQUE CHECK (char_length(idempotency_key) BETWEEN 16 AND 64),
  domain             text NOT NULL CHECK (char_length(domain) BETWEEN 3 AND 253),
  years              smallint NOT NULL DEFAULT 1 CHECK (years BETWEEN 1 AND 10),
  amount_minor       integer NOT NULL CHECK (amount_minor > 0),
  currency           text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),  -- moeda do país do cliente (BRL, EUR, JPY…) ou USD
  amount_usd_cents   integer NOT NULL CHECK (amount_usd_cents >= 0),
  status             text NOT NULL CHECK (status IN ('charging', 'needs_authentication', 'charged', 'registering', 'registered', 'refunded', 'failed')),
  payment_reference  text,
  partner_order_id   text,
  sandbox            boolean NOT NULL DEFAULT true,
  error              text CHECK (error IS NULL OR char_length(error) <= 300),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS vertal_domain_buy_orders_user_idx ON public.vertal_domain_buy_orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS vertal_domain_buy_orders_spend_idx ON public.vertal_domain_buy_orders (created_at) WHERE sandbox = false;

ALTER TABLE public.vertal_domain_buy_orders ENABLE ROW LEVEL SECURITY;

-- O cliente só lê os próprios pedidos; só o servidor (service role) escreve.
DROP POLICY IF EXISTS vertal_domain_buy_orders_select_own ON public.vertal_domain_buy_orders;
CREATE POLICY vertal_domain_buy_orders_select_own ON public.vertal_domain_buy_orders
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

REVOKE INSERT, UPDATE, DELETE ON public.vertal_domain_buy_orders FROM anon, authenticated;
GRANT SELECT ON public.vertal_domain_buy_orders TO authenticated;
