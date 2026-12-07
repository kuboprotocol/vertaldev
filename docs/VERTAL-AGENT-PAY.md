# Vertal Agent Pay — pagar pelo Vertal Chat e pelo Vibe Code

Pedido do Laércio (06/12/2026): "Que o chat e o Vibe Code do Vertal Dev funcione assim também, faça tudo o que você faz".
O agente do Vertal Chat e do Vibe Code propõe uma compra e o cliente paga com **um toque**, do mesmo jeito que o Hark:
cartão do pedido, botão **Pagar**, cobrança só no toque, nunca duas vezes.

**Desligado por padrão.** Com a flag desligada, chat e Vibe Code ficam **exatamente** como antes (testes de regressão).
Com a flag ligada e a lista de usuários vazia, só a conta do Laércio vê. **Fase 1 = só modo de teste**: nada é cobrado de
verdade. Uma chave live do Stripe é recusada pelo código.

## O que faz

1. **Pedido no chat** ("faz uma compra de teste", "recarrega 500 créditos" quando a loja de créditos está ligada): o
   servidor responde sem chamar modelo e sem gastar crédito extra, e abre o **cartão do pedido**.
2. **Cartão do pedido**: loja · itens · cada taxa · **Total** na moeda do país do cliente · cartão (bandeira •••• final) ·
   **Pagar** / Cancelar. O preço vem sempre do servidor (lojas em `merchants.ts`), nunca do texto do cliente nem do modelo.
3. **Cobra só no toque em Pagar.** Um "sim" digitado nunca cobra: o agente reabre o cartão e pede o toque.
4. **Idempotência do Stripe**: uma chave por tentativa (`vap_<nonce>_a<n>`). Se o resultado da tentativa anterior não foi
   estabelecido, a mesma chave é reaproveitada — o Stripe nunca cria duas cobranças para o mesmo toque.
5. **Código de segurança (CVC) errado**: aparece só o campo seguro do CVC (Stripe Elements) e um novo toque. No máximo
   **3 tentativas**; depois o pedido para e pede outro cartão.
6. **"Verificando"**: se a resposta se perde (rede caiu, Stripe 5xx, `processing`), o pedido fica "verificando" e o
   PaymentIntent é consultado no Stripe **antes** de qualquer nova tentativa.
7. **Confirmação** em uma linha e o pedido entra no **histórico de pedidos**.
8. **Loja de teste** (`vertal_test`): um item de teste + taxa de serviço. SKUs especiais simulam os casos difíceis:
   `teste-cvc` (CVC recusado na 1ª tentativa) e `teste-incerto` (resposta perdida no meio).

| Superfície | Onde | O que aparece |
| --- | --- | --- |
| Vertal Chat | `creative-router`, 1ª rodada (antes do modelo) | resposta + ação `agent_pay` → cartão abaixo da conversa |
| Vibe Code | `vibe-code-agent`, antes do loop do agente | resposta + passo `agent_pay` na mensagem → cartão na mensagem |

## Onde está o código

- Servidor (módulo puro, roda igual no Deno e no vitest): `supabase/functions/_shared/vertalAgentPay/`
  (`core.ts` flags e textos, `merchants.ts` lojas, `payments.ts` Stripe/simulado, `ledger.ts` livro, `server.ts` operações,
  `edge.ts` ligação com as edge functions).
- Cliente: `src/lib/agentPay/` e `src/components/agent-pay/`.
- Testes: `src/test/vertal-agent-pay.test.ts`.
- Arquivos compartilhados: só linhas **aditivas** marcadas `AGENT_PAY` em `creative-router/index.ts`,
  `vibe-code-agent/index.ts`, `src/lib/chatAgent/runAction.ts`, `VertalChat.tsx` e `VibeCodeAgentChat.tsx`. A guarda do
  motor (`scripts/vertal-code-ai/engine-guard.mjs`) permite exatamente essas linhas. Motor, prompts e roteamento de modelos
  do Vibe Code não mudam.

## Flags

Cada flag pode ser um secret próprio **ou** uma chave dentro de `VERTAL_GPU_CONFIG` (o secret próprio vence). Tudo
desligado por padrão.

| Flag | Padrão | O que faz |
| --- | --- | --- |
| `VERTAL_AGENT_PAY_ENABLED` | vazio (desligado) | `true` liga. |
| `VERTAL_AGENT_PAY_USER_IDS` | vazio = só o Laércio | lista de ids de usuário; `*` = todos (decisão dele). |
| `VERTAL_AGENT_PAY_SURFACES` | `chat,code` | onde aparece. |
| `VERTAL_AGENT_PAY_MODE` | `simulated` | `simulated` (nada sai para o Stripe) ou `stripe_test` (Stripe em modo teste; só chave `sk_test_`/`rk_test_`). |
| `VERTAL_AGENT_PAY_STRIPE_TEST_KEY` | — | chave secreta de **teste** para `stripe_test`. Chave live é ignorada. |
| `VERTAL_AGENT_PAY_STRIPE_TEST_PUBLISHABLE_KEY` | — | `pk_test_` para o campo do CVC em `stripe_test`. |
| `VERTAL_AGENT_PAY_TEST_PAYMENT_METHOD` | `pm_card_visa` | cartão de teste do Stripe em `stripe_test`. |
| `VERTAL_AGENT_PAY_MERCHANTS` | `vertal_test` | lojas ligadas; `vertal_credits` precisa dos pacotes abaixo. |
| `VERTAL_AGENT_PAY_CREDIT_PACKS` | — | pacotes de créditos, ex.: `500:9.90,1500:24.90` (créditos:US$). Entrega dos créditos = fase 2. |
| `VERTAL_AGENT_PAY_MAX_ORDER_USD` | `50` | teto por pedido. |
| `VERTAL_AGENT_PAY_USER_CAP_USD` | `100` | teto por cliente em 30 dias. |
| `VERTAL_AGENT_PAY_SEAL_SECRET` | derivado da service role | opcional (32+ caracteres), chave do selo do pedido. |
| `VERTAL_AGENT_PAY_FX_BUFFER_PERCENT` | `3` | folga sobre o câmbio fora do dólar. |

## Como ligar para a conta do Laércio

1. **Publicar** as edge functions `creative-router` e `vibe-code-agent` (o merge no `main` não publica edge functions).
2. Adicionar `"VERTAL_AGENT_PAY_ENABLED": "true"` dentro de `VERTAL_GPU_CONFIG` (ou criar o secret
   `VERTAL_AGENT_PAY_ENABLED=true`). Sem `USER_IDS`, só a conta dele vê. Modo padrão: `simulated`.
3. No Vertal Chat ou no Vibe Code, pedir "faz uma compra de teste" → aparece o cartão → tocar em **Pagar**.
4. **Opcional — Stripe em modo teste**: `VERTAL_AGENT_PAY_MODE=stripe_test` + `VERTAL_AGENT_PAY_STRIPE_TEST_KEY` (sk_test_)
   + `VERTAL_AGENT_PAY_STRIPE_TEST_PUBLISHABLE_KEY` (pk_test_). Os pagamentos aparecem no painel de teste do Stripe.
5. **Opcional — SQL**: `supabase/manual/20261206_vertal_agent_pay_orders.sql` cria o livro de pedidos
   (`vertal_agent_pay_orders`). **Não está aplicado.** Sem ele, o modo de teste guarda pedidos e histórico em memória da
   instância (some quando a função reinicia). Aplicar só com o OK do Laércio (rodar à mão ou mover para
   `supabase/migrations/`, que o `main` aplica sozinho em produção).

## Só modo de teste

- Fase 1 não cobra de verdade: `simulated` não chama o Stripe; `stripe_test` só aceita chaves de teste.
- As lojas da fase 1 têm `liveReady=false`: nunca entram numa cobrança real.
- Cobrança real, entrega dos créditos e lojas externas = fase 2 (fora deste PR).

## Desligar (rollback)

Apagar `VERTAL_AGENT_PAY_ENABLED` (ou colocar `false`). Chat e Vibe Code voltam na hora a ser exatamente como antes; não
precisa reverter código nem republicar. Se o SQL tiver sido aplicado, a tabela pode ficar (ninguém lê com a flag desligada).
