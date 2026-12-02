# Vertal ID — uma conta para o ecossistema Vertal

A conta do **Vertal.dev** (Supabase `kubovibe`, `sccizjlpwezsgaxkclot`) é a conta mestra. Os outros apps
(GitMoon e Vertal App) entram com ela por OAuth 2.1 / OpenID Connect.

## Servidor (kubovibe)
- Supabase Auth **OAuth 2.1 Server** ligado em 2026-12-02: caminho de autorização `/oauth/consent`
  (com o Site URL vira `https://vertal.dev/oauth/consent`), cadastro dinâmico de clientes **desligado**.
- Descoberta: `https://sccizjlpwezsgaxkclot.supabase.co/auth/v1/.well-known/openid-configuration`.
- Cliente **GitMoon** (`12ad2b9c-e826-4cfe-a4de-3681b2a6ca93`, confidencial, `client_secret_basic`), volta em
  `https://gitmoon.dev/api/auth/vertal/callback` (e o endereço do Railway). O segredo fica só no Railway do GitMoon
  (`VERTAL_ID_CLIENT_SECRET`). Para trocar: Supabase › Authentication › OAuth Apps.

- Cliente **Vertal App** (`225647e5-0d25-4d8e-9751-00251d9ac771`, **público**, PKCE, sem segredo), volta em
  `https://vertal.app/api/public/auth/vertal/callback` (e `www.`). Código no repo `kuboprotocol/vertal` (docs/VERTAL-ID.md lá).

## Tela de consentimento (`src/pages/OAuthConsent.tsx`)
- Apps primários em `src/lib/vertalId/trusted.ts` (GitMoon e Vertal App) são aprovados sozinhos quando o client_id,
  o endereço de volta exato e os escopos (`openid email profile`) batem **e** a RPC `vertal_ecosystem_access()`
  libera a conta. Conta não liberada: "Not available yet" e o pedido é recusado.
- Outros clientes continuam com a tela normal (Approve/Deny).

## Liga/desliga (sem deploy)
Tabela `public.vertal_ecosystem_config` (só o servidor lê; o app recebe booleanos pela RPC):
- `vertal_id`: `{enabled, emails, gitmoon_url}` — entrada GitMoon no painel + aprovação automática.
- `first_app_notice`: `{enabled, emails, test_emails, inbox, email, from, reply_to, free_tokens, default_lang, vertal_app_ready}`.
  `vertal_app_ready` (padrão `false`) liga a frase "a sua conta Vertal já vale no GitMoon e no Vertal App"; só ligar quando o
  Vertal App entrar com a conta Vertal.
`emails` com `"*"` = todos. Hoje: kuboprotocol@gmail.com e brazilverde@gmail.com.

## Aviso do primeiro app
- Gatilho `projects_vertal_first_app` (AFTER INSERT/UPDATE OF generated_code em `projects`): quando um projeto ganha
  código pela primeira vez e a pessoa ainda não tem linha em `vertal_first_app_notices`, chama a função
  `vertal-first-app` via pg_net (segredo do Vault `gitmoon_sync_secret`, header `x-vertal-notice-secret`).
- A função cria a linha (dedupe: uma vez por pessoa, para sempre), confere se é mesmo o primeiro app
  (contas em `test_emails` recebem uma vez mesmo tendo apps), e manda:
  1. mensagem na caixa do Vertal.dev (`mailbox_messages`, pasta inbox) — só se a pessoa já tem endereço em
     `mailbox_addresses`;
  2. e-mail para o e-mail do cadastro pelo Resend (domínio verificado `vertalrun.com`, remetente
     `Vertal <ola@vertalrun.com>`, reply-to `contato@vertal.dev`; chave no Vault `resend_api_key_vertalrun`).
- Idioma: configuração do Agendador → `locale` do perfil → `lang` do HTML do app → e-mail `.br` → `default_lang` (en).
- Texto: `supabase/functions/_shared/firstAppNotice.ts` (pt-BR e inglês). Tokens grátis: 2.500
  (`GITMOON_SERVICE_TOKEN_GRANT` e padrão de `profiles.tokens_remaining` no GitMoon).

## Por que Resend e não a Vertal Solutions
A Oracle bloqueia a porta 25 de saída da VM da Vertal Solutions, então ela não entrega no Gmail hoje.
`vertal.dev` não está verificado no Resend (o plano grátis já usa os domínios); `vertalrun.com` está.

## Rollback
`update vertal_ecosystem_config set value = jsonb_set(value, '{enabled}', 'false') where key in ('vertal_id','first_app_notice');`
ou `drop trigger projects_vertal_first_app on public.projects;`. O OAuth Server pode ser desligado em
Authentication › OAuth Server.
