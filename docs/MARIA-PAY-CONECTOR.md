# Conector nativo Maria Pay (Pix e boleto)

> **Nome público: "Maria Pay"** (decisão do Laércio, 2026-11-29 17:31). Tudo que o Dev vê diz Maria Pay. Por dentro nada mudou: API, rotas, base URL (`sniperpay-api-production…`), slug `sniperpay`, variáveis `VERTAL_SNIPERPAY_*`, `SNIPERPAY_API_KEY`/`SNIPERPAY_BASE_URL` e arquivos `sniperpay.ts` continuam com o nome interno. O pacote MCP vai se chamar `mariapay-mcp` (ainda não publicado no npm: não indicar como instalável). O cartão não tem mais link para a documentação da API, que ainda está com a marca interna.

Pedido do Laércio (2026-11-29): conector nativo **Maria Pay** em Conectores, ligado **por padrão** para apps brasileiros criados no Vertal Chat, no Vibe Code e no VERTAL Code AI. A AbacatePay deixa de ser padrão e vira conector secundário opcional (assim como a Stripe).

- API: `https://sniperpay-api-production.up.railway.app` · documentação em `/docs`.
- Rotas `/v2` iguais às da API v2 do conector AbacatePay (mesmos caminhos, corpos e respostas; webhook com secret na URL e no header `X-Webhook-Secret`, corpo assinado em `X-Webhook-Signature` = base64(HMAC-SHA256(corpo cru, chave pública))). Por isso o código reaproveita o do conector AbacatePay e só troca a base URL e a chave.
- Preço para o Dev: **Pix R$ 0,99** e **boleto R$ 3,49**, cobrados só quando o pagamento é pago.

## O que o Dev vê

| Onde | Com a chave guardada | Sem chave |
|---|---|---|
| Conectores (`/connectors`) | Cartão **Maria Pay** fixado no topo; em `/connectors/sniperpay/setup`, "Key configured" e o selo **Test mode** quando a chave é `sp_test_` | Cartão com os passos para pedir a chave e o campo mascarado |
| Vibe Code (app brasileiro que recebe pagamento) | Passo "Maria Pay ligado: Pix e boleto neste app (Modo teste)"; o projeto ganha `src/lib/sniperpay.ts` + `supabase/functions/sniperpay/index.ts`; requisito "Maria Pay" conectado | Passo "Maria Pay pendente: falta a sua chave" com o texto de como obter; os arquivos entram assim mesmo (o app responde "Pagamentos ainda não configurados" até a chave entrar); requisito "Maria Pay" pendente com link para o cartão |
| Vertal Chat | O agente cria/delega o app com Maria Pay, sem pedir nada | O agente explica em 1–2 frases como obter a chave e abre o painel de Conectores |
| VERTAL Code AI | Regra Maria Pay anexada ao pedido (prompt de sistema intacto) | idem |
| Dona Maria Pix (`/creative/dona-maria-pix`) | Maria Pay é o cartão principal (largura toda); AbacatePay e Stripe aparecem como "opcional" | idem, com "Conectar" |

Detecção (sem IA, custo zero): Pix, boleto/carnê, CNPJ/CPF, R$/BRL/reais, pt-BR, Brasil/brasileiro, MEI/nota fiscal, CEP, cidades brasileiras ou texto em português **e** sinal de pagamento (loja, checkout, cobrança, assinatura, doação, ingresso…). Se o Dev pedir outro meio de pagamento com todas as letras ("usando a Stripe"), vale o pedido dele e o conector não entra.

Regras de texto: o agente não compara com concorrentes, não cita outros fornecedores de pagamento e **nunca pede chave no chat** (a chave só entra pelo campo mascarado).

## Chave do Dev (nunca a da plataforma)

- Cada Dev usa a **própria** chave. Ela é colada em `/connectors/sniperpay/setup` → `connector-credentials-save` confere o formato (`sp_test_`/`sp_live_`; recusa `pk_`, `abc_`, `sk_`) e grava cifrada em `api_credentials` (slug `sniperpay`) **e** espelha no Cofre (`kubo_secrets`: `SNIPERPAY_API_KEY`, `SNIPERPAY_BASE_URL`, grupo `sniperpay`), de onde o servidor do app gerado lê.
- O teste (`connector-credentials-test`) chama `GET /v2/transparents/list?limit=1` com a chave e mostra "Maria Pay · Modo teste" ou "Produção".
- Sem chave, nada é inventado: o conector fica **pendente**. A chave da plataforma ("SniperPay key - Vertal Dev" (nome interno do segredo), no cofre Hark) é usada só para smoke/verificação da plataforma, nunca em app de cliente.

### Teste → produção sem código novo

O modo sai do prefixo da chave: `sp_test_` = Modo teste (nenhum dinheiro real; a UI mostra o selo e o agente avisa), `sp_live_` = produção. Para ir para produção, o Dev cola a chave `sp_live_` no mesmo campo; o espelho no Cofre é regravado e nenhuma linha muda. A base URL vem de `VERTAL_SNIPERPAY_BASE_URL` (padrão a URL acima) e também é só config.

## Flags (dentro do segredo JSON `VERTAL_GPU_CONFIG`)

| Chave | Efeito |
|---|---|
| `VERTAL_SNIPERPAY_ENABLED` | `true` liga tudo acima. Desligada: prompts, requisitos, arquivos, cartões e Dona Maria Pix iguais a antes (a AbacatePay volta a ser a primeira da Dona Maria Pix). |
| `VERTAL_SNIPERPAY_USER_IDS` | `*` = todos; vazia = só a conta do Laércio; ou lista de ids. |
| `VERTAL_SNIPERPAY_BASE_URL` | Opcional (padrão `https://sniperpay-api-production.up.railway.app`). |
| `VERTAL_SNIPERPAY_PIX_FEE_CENTS` / `_BOLETO_FEE_CENTS` | Opcional: preço mostrado ao Dev (padrão 99 / 349). |

**Desligar sem deploy:** `VERTAL_SNIPERPAY_ENABLED=false` no `VERTAL_GPU_CONFIG`.

## Motor (vibe-code-agent) e guarda

Só **linhas novas**, todas com `SNIPERPAY`/`sniperpay` e listadas no PR: 2 imports, o estado do pedido + passo, 1 linha no prompt de sistema, 2 linhas de arquivos determinísticos e 1 de requisitos. No `creative-router`: 1 import, 1 linha do bloco do chat, 1 linha no contexto; no `_shared/chatAgent.ts`: o campo `sniperpay` e 1 linha no prompt. `scripts/vertal-code-ai/engine-guard.mjs` ganhou a lista fechada `SNIPERPAY_FLAGGED` (coberta por `src/test/sniperpay-connector.test.ts`).

## Dona Maria Pix sem migração

A migração `20261129130000` tem `CHECK (payment_provider IN ('abacatepay','stripe'))` nas duas tabelas. Sem migração nova:

- pedido Maria Pay é gravado com `provider = 'abacatepay'` (mesmo protocolo v2) e `provider_ref = 'sniperpay:<id>'`; status e webhook usam esse prefixo para falar com a Maria Pay;
- loja que escolhe Maria Pay guarda `payment_provider = null` (= padrão, que é a Maria Pay com a flag ligada; sem a flag, cai no primeiro conectado);
- webhook da loja: `POST /functions/v1/dona-maria-pix/webhook?store=<id>&provider=sniperpay&webhookSecret=<segredo>` (assinatura obrigatória com `provider=sniperpay`).

### Migração proposta (NÃO aplicada)

```sql
-- Deixa a Maria Pay explícita nas tabelas da Dona Maria Pix (o código já lê os dois formatos).
ALTER TABLE public.dona_maria_pix_stores DROP CONSTRAINT IF EXISTS dona_maria_pix_stores_payment_provider_check;
ALTER TABLE public.dona_maria_pix_stores ADD CONSTRAINT dona_maria_pix_stores_payment_provider_check
  CHECK (payment_provider IN ('sniperpay', 'abacatepay', 'stripe'));
ALTER TABLE public.dona_maria_pix_orders DROP CONSTRAINT IF EXISTS dona_maria_pix_orders_provider_check;
ALTER TABLE public.dona_maria_pix_orders ADD CONSTRAINT dona_maria_pix_orders_provider_check
  CHECK (provider IN ('sniperpay', 'abacatepay', 'stripe'));
```

## Proposta: autoatendimento de chaves (não implementado no Maria Pay)

Hoje a chave só sai por `scripts/create-key.ts` do repo interno (kuboprotocol/SniperPay). Proposta para o Dev obter a própria chave sem a equipe:

1. **Botão "Criar minha conta Maria Pay"** no cartão do conector (Vertal Dev), logado. O Vertal chama uma rota nova da Maria Pay `POST /partner/merchants` autenticada com uma **chave de parceiro** da Vertal (escopo só `MERCHANT:CREATE` e `KEY:CREATE`, guardada como segredo do servidor, nunca no navegador), enviando nome, e-mail confirmado e, para produção, CPF/CNPJ.
2. A Maria Pay cria o lojista e devolve **uma chave `sp_test_`** com as permissões mínimas do conector (`TRANSPARENT:CREATE/READ`, `CHECKOUT:CREATE/READ`, `PAYMENT_LINK:CREATE/READ`), mostrada uma única vez ao servidor do Vertal, que a grava direto no Cofre do Dev (o Dev nunca copia e cola).
3. **Produção (`sp_live_`)** só depois do KYC do lojista na Maria Pay (dados da empresa, conta de recebimento, aceite dos termos e da taxa), com aprovação manual no começo. Ao aprovar, a Maria Pay chama um webhook do Vertal (`merchant.approved`) e o Vertal grava a chave live no Cofre; a troca teste → produção continua sem código.
4. Segurança: limite de contas por usuário Vertal e por IP, idempotência pelo id do usuário, auditoria das duas pontas, revogação pela própria Maria Pay (`POST /partner/merchants/:id/keys/:keyId/revoke`) refletida no cartão como "pendente".
5. Repasse/cobrança das taxas (R$ 0,99 / R$ 3,49) segue o saldo do lojista na Maria Pay (taxa descontada no pagamento), sem passar pelos créditos do Vertal.

## Pendências conhecidas

- Apagar a chave em Conectores não apaga o espelho no Cofre (`SNIPERPAY_API_KEY`): apague também em `/secrets`.
- O app gerado chama a própria função `supabase/functions/sniperpay` (precisa de backend publicado com o segredo do Cofre); não há proxy público do Vertal para Maria Pay como há para a Vertal AI.
- Confirmação por webhook nos apps gerados exige `SNIPERPAY_WEBHOOK_SECRET` no Cofre; sem ele, a confirmação é por consulta (`waitForPayment`).
