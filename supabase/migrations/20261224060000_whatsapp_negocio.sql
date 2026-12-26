-- WHATSAPP_NEGOCIO (24/12/2026): o Vertal Chat recebe as mensagens do WhatsApp Business do PRÓPRIO cliente
-- (WhatsApp Business Cloud API oficial da Meta). Ver docs/WHATSAPP-NEGOCIO.md.
-- Desligado por padrão (VERTAL_WHATSAPP_NEGOCIO + VERTAL_WHATSAPP_NEGOCIO_USER_IDS). Só aditivo: nada existente muda.

-- Webhook de cada cliente: um número por conta. App Secret criptografado (AES-GCM, CONNECTOR_ENC_KEY) pela edge function.
CREATE TABLE IF NOT EXISTS public.whatsapp_negocio_hooks (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  hook_id TEXT NOT NULL UNIQUE CHECK (hook_id ~ '^[a-f0-9]{32}$'),
  phone_number_id TEXT NOT NULL CHECK (phone_number_id ~ '^[0-9]{5,25}$'),
  app_secret_ct TEXT NOT NULL,
  app_secret_iv TEXT NOT NULL,
  app_secret_tag TEXT NOT NULL,
  last_event_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.whatsapp_negocio_hooks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_negocio_hooks FROM anon, authenticated;
GRANT ALL ON public.whatsapp_negocio_hooks TO service_role;

-- Caixa de entrada: de quem é o número. NULL = canal do operador (como sempre foi).
ALTER TABLE public.virtual_chat_channel_messages
  ADD COLUMN IF NOT EXISTS owner_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_vcc_messages_owner
  ON public.virtual_chat_channel_messages (owner_user_id, channel, contact_id, occurred_at DESC)
  WHERE owner_user_id IS NOT NULL;
