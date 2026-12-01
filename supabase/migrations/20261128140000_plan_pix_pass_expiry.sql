-- Passe de plano pago com Pix (create-checkout, method=pix): o Pix do Stripe só
-- aceita pagamento único em BRL, então Mensal = 30 dias e Anual = 365 dias de
-- plano. plan_expires_at guarda o fim do passe (NULL = sem prazo: assinatura
-- de cartão ou vitalício). Uma varredura de hora em hora volta para Free quem
-- tem passe vencido e nenhuma assinatura de cartão.

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS plan_expires_at timestamptz;

CREATE INDEX IF NOT EXISTS subscriptions_plan_expires_at_idx
  ON public.subscriptions(plan_expires_at)
  WHERE plan_expires_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.expire_plan_passes()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n integer;
BEGIN
  UPDATE public.subscriptions
     SET plan = 'free',
         is_active = false,
         plan_expires_at = NULL,
         updated_at = now()
   WHERE plan_expires_at IS NOT NULL
     AND plan_expires_at < now()
     AND stripe_subscription_id IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION public.expire_plan_passes() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'expire-plan-passes-hourly';
    PERFORM cron.schedule('expire-plan-passes-hourly', '17 * * * *',
      $cron$SELECT public.expire_plan_passes();$cron$);
  END IF;
END $$;
