-- Dona Maria Pix (Painel Criativo → /creative/dona-maria-pix). PROPOSTA: NÃO aplicada.
-- Fica em docs/ de propósito: um arquivo em supabase/migrations mesclado na main RODA em produção
-- (integração GitHub do Supabase). Para aplicar, copie para supabase/migrations/20261129050000_dona_maria_pix.sql.
-- Lojas criadas pela persona Dona Maria Pix e os pedidos cobrados pelo conector escolhido
-- (AbacatePay ou Stripe). As chaves NÃO ficam aqui: continuam cifradas em api_credentials.
-- Só o dono lê/escreve a própria loja; pedidos são gravados pela função dona-maria-pix
-- (service_role) e o dono só lê.

CREATE TABLE IF NOT EXISTS public.dona_maria_pix_stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT 'Minha loja' CHECK (char_length(name) BETWEEN 1 AND 80),
  payment_provider text CHECK (payment_provider IN ('abacatepay', 'stripe')),
  -- [{ id, name, price_cents, description?, image_url? }], validado também no servidor.
  products jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(products) = 'array' AND jsonb_array_length(products) <= 50),
  published_url text CHECK (published_url IS NULL OR published_url ~ '^https://'),
  -- sha256 do segredo do webhook da AbacatePay (o segredo em si nunca é guardado).
  webhook_secret_sha256 text CHECK (webhook_secret_sha256 IS NULL OR webhook_secret_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Começo simples: uma loja por pessoa.
CREATE UNIQUE INDEX IF NOT EXISTS dona_maria_pix_stores_user_uidx ON public.dona_maria_pix_stores (user_id);

CREATE TABLE IF NOT EXISTS public.dona_maria_pix_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.dona_maria_pix_stores(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('abacatepay', 'stripe')),
  provider_ref text,
  amount_cents integer NOT NULL CHECK (amount_cents >= 100),
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PAID', 'EXPIRED', 'CANCELLED', 'REFUNDED')),
  test_mode boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS dona_maria_pix_orders_store_idx ON public.dona_maria_pix_orders (store_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS dona_maria_pix_orders_ref_uidx ON public.dona_maria_pix_orders (provider, provider_ref) WHERE provider_ref IS NOT NULL;

ALTER TABLE public.dona_maria_pix_stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dona_maria_pix_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "dmp_stores_owner_select" ON public.dona_maria_pix_stores;
CREATE POLICY "dmp_stores_owner_select" ON public.dona_maria_pix_stores
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS "dmp_stores_owner_insert" ON public.dona_maria_pix_stores;
CREATE POLICY "dmp_stores_owner_insert" ON public.dona_maria_pix_stores
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "dmp_stores_owner_update" ON public.dona_maria_pix_stores;
CREATE POLICY "dmp_stores_owner_update" ON public.dona_maria_pix_stores
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "dmp_stores_owner_delete" ON public.dona_maria_pix_stores;
CREATE POLICY "dmp_stores_owner_delete" ON public.dona_maria_pix_stores
  FOR DELETE TO authenticated USING (user_id = auth.uid());

DROP POLICY IF EXISTS "dmp_orders_owner_select" ON public.dona_maria_pix_orders;
CREATE POLICY "dmp_orders_owner_select" ON public.dona_maria_pix_orders
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.dona_maria_pix_stores s WHERE s.id = store_id AND s.user_id = auth.uid())
  );

-- anon não vê nada; pedidos só pela função (service_role).
REVOKE ALL ON public.dona_maria_pix_stores FROM anon;
REVOKE ALL ON public.dona_maria_pix_orders FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.dona_maria_pix_orders FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dona_maria_pix_stores TO authenticated;
GRANT SELECT ON public.dona_maria_pix_orders TO authenticated;
GRANT ALL ON public.dona_maria_pix_stores TO service_role;
GRANT ALL ON public.dona_maria_pix_orders TO service_role;

DROP TRIGGER IF EXISTS dona_maria_pix_stores_updated_at ON public.dona_maria_pix_stores;
CREATE TRIGGER dona_maria_pix_stores_updated_at BEFORE UPDATE ON public.dona_maria_pix_stores
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS dona_maria_pix_orders_updated_at ON public.dona_maria_pix_orders;
CREATE TRIGGER dona_maria_pix_orders_updated_at BEFORE UPDATE ON public.dona_maria_pix_orders
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
