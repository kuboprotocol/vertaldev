# Afiliados v2 — um programa para todo o ecossistema Vertal

Um código por Vertal ID (a conta Vertal.dev, `profiles.referral_code`). O mesmo link vale em
vertal.dev, gitmoon.dev, vertal.app e vertalrun.com. O afiliado ganha **5% do valor bruto pago**
por quem indicou, em qualquer produto que cobra na conta Stripe **Vertal Company**
(acct_1Tsnb8QarzeTlyCY).

## Como funciona

| Parte | Onde |
|---|---|
| Liga/desliga | `public.vertal_ecosystem_config` chave `affiliates_v2` |
| Banco | migração `20261202220000_affiliates_v2.sql` (tabelas `aff_*`, RPCs `aff_*`) |
| Webhook único | função `vertal-affiliates` rota `/webhook` (charge.succeeded, charge.refunded, charge.dispute.created, charge.dispute.closed) |
| Clique do link | `/click` (público, um por visitante/código/dia) |
| Conta de recebimento | `/connect/start`, `/connect/status` (Stripe Connect Accounts v2, só Brasil) |
| Repasse | `/payouts/run`, pg_cron `affiliates-v2-payouts-daily` 12:20 UTC (09:20 BRT) |
| Painel | `/affiliate-program` (contas liberadas) e aviso de 2FA no `/profile` |
| Núcleo testável | `supabase/functions/_shared/affiliates/core.ts`, testes `src/test/affiliates-v2.test.ts`, SQL `tests/sql/affiliates_v2.sql` |

### Atribuição (quem indicou)
- Primeiro toque, janela de 90 dias (`cookie_days`). No navegador: localStorage + cookie `vertal_ref`.
- Cadastro por e-mail/GitHub com `?ref`: `handle_new_user` grava em `referrals`; o gatilho
  `referrals_aff_mirror` copia para `aff_attributions`.
- **Cadastro com Google** (o OAuth não leva metadados): o código fica guardado e, depois do login,
  `ReferralTracker` chama `aff_claim_referral` (só conta criada nas últimas 24 h e sem indicação).
  Faz o mesmo que o cadastro por e-mail: linha em `referrals` + bônus de 50 créditos do indicador.
- Produtos com conta própria (GitMoon, Vertal App, Vertal Run): mandam no checkout os metadados
  `product`, `vertal_user_id` (ou `vertal_email`) e, se tiverem, `vertal_ref` + `vertal_ref_at`.
  Sem Vertal ID, a atribuição fica pelo e-mail e passa para o user_id quando a pessoa criar a conta.

### Comissão
- **Recorrente, sem prazo**: cada pagamento do cliente indicado gera comissão, para sempre, enquanto ele
  continuar pagando (assinatura, renovação, créditos). Se cancelar, as cobranças param e as comissões também.
  Não há limite de meses no código (teste SQL `recurring_no_month_cap`). Regras na página: `AFF_TEXT.terms`,
  versão aceita na inscrição `v2-2026-12-recorrente`.
- 5% do valor bruto da cobrança. Em compra fora de BRL, a base é o valor liquidado em BRL
  (balance transaction) — o repasse sai em reais.
- Carência de 30 dias (`hold_days`). Reembolso (parcial ou total) e chargeback lançam o negativo
  proporcional. Chargeback ganho devolve. Se o repasse já saiu, o webhook reverte no transfer
  (transfer reversal); se não der, o negativo desconta do próximo repasse.
- Fraude: autoindicação (mesma conta ou e-mail) é recusada; pagamento com o mesmo cartão
  (fingerprint do Stripe) já usado pelo afiliado vira comissão **bloqueada**.
- Vendas de terceiros via Connect (destination charges, application fee) não contam.

### Repasse
- Só Brasil via Stripe Connect (Accounts v2, Express). Mínimo R$ 50 (`min_payout_brl_cents`).
- **2FA obrigatório**: sem Google Authenticator (TOTP verificado) não dá para cadastrar a conta de
  recebimento (a sessão precisa estar em `aal2`) e o job não paga (confere `auth.mfa_factors` antes
  de cada transfer). As comissões continuam sendo registradas.
- Fora do Brasil (padrão que o Laércio pode mudar, `foreign_payout`): comissão vira créditos
  Vertal.dev (US$ 0,03 cada, câmbio `brl_per_usd`), sem dinheiro. Só com `credits_auto=true`.
- `payouts_auto=false` (padrão): o job roda e só relata o que faria.

## Segredos (Vault, o projeto está no limite de 100 secrets)
`stripe_aff_whsec_live`, `stripe_aff_whsec_test`, `stripe_test_secret_key` (opcional, para testes),
`vertal_affiliates_cron_key`. Lidos só por `aff_get_secret()` (service_role).
Endpoint live: `we_1UiKu1QarzeTlyCYsoALlLTx` (API 2024-06-20). O segredo de assinatura não pôde ser lido
pela API (só aparece no Dashboard), então a função, sem `stripe_aff_whsec_live`, **relê cada evento no
Stripe pelo id** com a chave live e só usa essa cópia. Guardando o segredo no Vault, ela passa a conferir a
assinatura e recusa as que não batem. A chave live do Stripe é
a `STRIPE_SECRET_KEY` que a função já tem.

## Ligar para todos
```sql
update public.vertal_ecosystem_config set value = jsonb_set(value, '{emails}', '["*"]') where key = 'affiliates_v2';
-- repasses de verdade:
update public.vertal_ecosystem_config set value = jsonb_set(value, '{payouts_auto}', 'true') where key = 'affiliates_v2';
```
Desligar tudo: `jsonb_set(value, '{enabled}', 'false')`.

## Lançamento (2026-12-02, aprovado pelo Laércio às 18:57)
- `emails = ["*"]`: aberto para todas as contas.
- `payouts_auto = true` e `credits_auto = true` depois de conferir que nenhum outro motor paga:
  Vertal Run (Railway `AFFILIATE_PAYOUTS_AUTO=false`), Vertal App (kuboprotocol/vertal #50: o motor próprio
  só paga com `VERTAL_APP_OWN_AFFILIATE_PAYOUTS=true`, que não existe; publicado no Lovable) e o ledger antigo
  `affiliate_commissions` aqui (só registra, nada lê dele para pagar).
- Continuam: 2FA obrigatório, carência de 30 dias, mínimo R$ 50, Connect só Brasil.

## O que não muda
`referrals`, `affiliate_commissions` e o `stripe-webhook` antigo continuam (nada apagado).
O ledger antigo nunca pagou nada; o v2 é o único que paga.
