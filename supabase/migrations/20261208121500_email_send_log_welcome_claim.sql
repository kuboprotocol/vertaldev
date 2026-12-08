-- Boas-vindas v2 aberto a contas novas (OK do Laércio 2026-12-08 09:14 BRT): trava "uma vez por destinatário".
-- Puramente aditivo: só um índice único parcial nas linhas-trava (template 'vertal_welcome_claim').
-- send-welcome-email insere a trava ANTES de enviar; conflito (23505) = já enviado/enviando → não envia de novo.
create unique index if not exists email_send_log_welcome_claim_once_idx
  on public.email_send_log (lower(recipient_email))
  where template_name = 'vertal_welcome_claim';
