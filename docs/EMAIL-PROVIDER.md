# E-mail transacional do Vertal Dev (saída da Lovable)

**Provedor:** Resend. **Remetente:** `Vertal <ola@vertalrun.com>` (vertalrun.com é o único domínio verificado no Resend).
**Reply-to:** `contato@vertal.dev`. **Chave:** segredo `RESEND_API_KEY` (se um dia existir) ou, hoje, o Vault
`resend_api_key_vertalrun` (chave restrita a só enviar), lida pela RPC `get_first_app_notice_config` (só service_role).

kubovibe.dev saiu do ar (DNS sem resposta, dez/2026) e a Lovable foi abandonada: não há `LOVABLE_API_KEY`.

## send-welcome-email
- Só o v2 (`VERTAL_GPU_CONFIG.VERTAL_WELCOME_EMAIL`) envia. Hoje: `enabled` só para a conta do Laércio.
- Sem v2 para a conta → `200 { success:false, reason:"disabled" }` (antes: 500 em todo cadastro). O "welcome" antigo
  (marca KUBO VIBE) foi desligado.
- `mode: "dry_run"` (service role): monta o e-mail e diz provedor/remetente/links. Não envia nem grava.
- `mode: "test"` (service role): 1 cópia para o e-mail da própria conta, só se o id estiver na allowlist explícita
  `userIds`. Ignora janela de idade e "já enviado"; log `vertal_welcome_test` (não conta como boas-vindas).
- Log: tabela `public.email_send_log` (migração `20261207223000_email_send_log.sql`).

```bash
curl -X POST https://sccizjlpwezsgaxkclot.supabase.co/functions/v1/send-welcome-email \
  -H "Authorization: Bearer $SERVICE_ROLE" -H 'content-type: application/json' \
  -d '{"userId":"<uuid>","mode":"dry_run"}'
```

## Ainda na Lovable (não enviam nada hoje, sem chave)
`auth-email-hook` (não ligado no Supabase Auth: `hook_send_email_enabled=false`; o Auth usa o mailer padrão do
Supabase), `_shared/transactional-email-templates/send-email.ts` (send-referral-notification,
send-domain-transfer-status, preview), `creative-status-email`, `creative-scheduled-export`, `pwa-telemetry`,
`_shared/vertalCodeAi/lowCreditAdapters.ts`, `handle-email-events`. Trocar para Resend faz esses e-mails
começarem a sair para clientes reais — decisão do Laércio.
