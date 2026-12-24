-- NEGOCIO_AUTOMACOES (24/12/2026): automações do negócio no Vertal Chat — resposta automática (WhatsApp e Telegram),
-- contatos na Planilha Google, pedidos de horário com confirmação do dono, bot do Telegram. Ver docs/AUTOMACOES-NEGOCIO.md.
-- Desligado por padrão (VERTAL_AUTOMACOES + VERTAL_AUTOMACOES_USER_IDS). Só a regra de canal da caixa muda (aceita telegram).

CREATE TABLE IF NOT EXISTS public.negocio_automacoes (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  auto_reply BOOLEAN NOT NULL DEFAULT false,
  instructions TEXT NOT NULL DEFAULT '' CHECK (char_length(instructions) <= 4000),
  daily_limit INTEGER NOT NULL DEFAULT 30 CHECK (daily_limit BETWEEN 1 AND 500),
  day DATE,
  day_count INTEGER NOT NULL DEFAULT 0,
  sheet_spreadsheet_id TEXT CHECK (sheet_spreadsheet_id IS NULL OR char_length(sheet_spreadsheet_id) <= 200),
  sheet_worksheet_id TEXT CHECK (sheet_worksheet_id IS NULL OR sheet_worksheet_id ~ '^[0-9]{1,12}$'),
  booking BOOLEAN NOT NULL DEFAULT false,
  booking_minutes INTEGER NOT NULL DEFAULT 60 CHECK (booking_minutes BETWEEN 15 AND 480),
  timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo' CHECK (char_length(timezone) <= 64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.negocio_automacoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.negocio_automacoes FROM anon, authenticated;
GRANT ALL ON public.negocio_automacoes TO service_role;

CREATE TABLE IF NOT EXISTS public.negocio_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'telegram')),
  contact_id TEXT NOT NULL CHECK (char_length(contact_id) BETWEEN 1 AND 128),
  display_name TEXT CHECK (display_name IS NULL OR char_length(display_name) <= 200),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  title TEXT NOT NULL DEFAULT 'Atendimento' CHECK (char_length(title) <= 120),
  request_text TEXT CHECK (request_text IS NULL OR char_length(request_text) <= 1000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'declined')),
  agenda_event_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_negocio_bookings_user ON public.negocio_bookings (user_id, status, created_at DESC);
ALTER TABLE public.negocio_bookings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.negocio_bookings FROM anon, authenticated;
GRANT ALL ON public.negocio_bookings TO service_role;

-- Bot do Telegram do próprio cliente: token criptografado (AES-GCM, CONNECTOR_ENC_KEY) pela edge function.
CREATE TABLE IF NOT EXISTS public.telegram_negocio_bots (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  hook_id TEXT NOT NULL UNIQUE CHECK (hook_id ~ '^[a-f0-9]{32}$'),
  bot_id TEXT NOT NULL,
  bot_username TEXT NOT NULL DEFAULT '',
  token_ct TEXT NOT NULL,
  token_iv TEXT NOT NULL,
  token_tag TEXT NOT NULL,
  last_event_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.telegram_negocio_bots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.telegram_negocio_bots FROM anon, authenticated;
GRANT ALL ON public.telegram_negocio_bots TO service_role;

-- Caixa de entrada: aceita também mensagens do Telegram.
ALTER TABLE public.virtual_chat_channel_messages DROP CONSTRAINT IF EXISTS virtual_chat_channel_messages_channel_check;
ALTER TABLE public.virtual_chat_channel_messages
  ADD CONSTRAINT virtual_chat_channel_messages_channel_check CHECK (channel IN ('instagram', 'whatsapp', 'telegram'));

-- Limite diário de respostas automáticas (atômico): conta 1 se ainda cabe no dia local; vira o dia sozinho.
CREATE OR REPLACE FUNCTION public.negocio_auto_reply_take(p_user UUID, p_day DATE, p_limit INTEGER)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  took BOOLEAN;
BEGIN
  UPDATE public.negocio_automacoes
     SET day_count = CASE WHEN day = p_day THEN day_count + 1 ELSE 1 END,
         day = p_day
   WHERE user_id = p_user
     AND (day IS DISTINCT FROM p_day OR day_count < p_limit)
  RETURNING true INTO took;
  RETURN COALESCE(took, false);
END;
$$;
REVOKE ALL ON FUNCTION public.negocio_auto_reply_take(UUID, DATE, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.negocio_auto_reply_take(UUID, DATE, INTEGER) TO service_role;
