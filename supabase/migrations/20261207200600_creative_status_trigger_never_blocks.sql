-- Correção (2026-12-07): o trigger on_creative_status_change chamava notify_creative_status_change(), que lê a
-- tabela `settings` — ela não existe em produção. Resultado: TODO update de creative_assets para
-- completed/failed falhava ("relation settings does not exist") e os itens ficavam em "processing" para
-- sempre (música, avatar, Video Studio, Shorts…), sem reembolso.
-- Agora a notificação nunca bloqueia o update: sem a configuração ela não faz nada (como na prática já era —
-- nenhum e-mail de status saía) e qualquer erro dela é ignorado. Só substitui a função; nenhum dado muda.
CREATE OR REPLACE FUNCTION public.notify_creative_status_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _url text;
  _key text;
BEGIN
  IF (OLD.status IS DISTINCT FROM NEW.status) AND (NEW.status IN ('completed', 'failed', 'cancelled', 'error')) THEN
    IF to_regclass('public.settings') IS NULL THEN
      RETURN NEW;
    END IF;
    BEGIN
      EXECUTE 'SELECT value FROM public.settings WHERE key = $1' INTO _url USING 'supabase_url';
      EXECUTE 'SELECT value FROM public.settings WHERE key = $1' INTO _key USING 'service_role_key';
      IF _url IS NULL OR _key IS NULL THEN
        RETURN NEW;
      END IF;
      PERFORM net.http_post(
        url := _url || '/functions/v1/creative-status-email',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || _key),
        body := jsonb_build_object('asset_id', NEW.id, 'user_id', NEW.user_id, 'status', NEW.status, 'tool', NEW.tool)
      );
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'notify_creative_status_change ignorado: %', SQLERRM;
    END;
  END IF;
  RETURN NEW;
END;
$function$;
