# Dona Maria Pix no Vertal Dev

Subpágina do Painel Criativo (`/creative/dona-maria-pix`) para quem não entende de tecnologia montar a própria loja com cobrança Pix, conversando. É o **mesmo Vertal Chat** (componentes, ferramentas, painéis, comandos e o botão do Vertal Code AI no topo), com outra marca, textos simples e um contexto extra para o agente. Nada de chat duplicado.

Exemplo pronto (projeto independente do Hack Brasil, só link, nenhum código copiado): https://dona-maria-pix.up.railway.app

## Como funciona

1. **Conectores de pagamento, lado a lado:** AbacatePay (Pix transparente, API v2) e Stripe (Checkout). A pessoa escolhe qual usar e pode trocar. Cada pessoa conecta a **própria** chave pelo fluxo de conectores que já existe (`/connectors/<slug>/setup` → função `connector-credentials-save`, cifrada com AES-256-GCM em `api_credentials`). O teste da chave AbacatePay usa `GET https://api.abacatepay.com/v2/stores/get`.
2. **Publicação:** só o que o Vertal já tem: botão Publicar do Dev Code (Cloudflare, conta da plataforma) e o conector Vertal.app. **Railway não tem conector no Vertal Dev**, então não aparece.
3. **Chat com a persona:** a página manda ao agente `persona: "dona_maria_pix"`, o conector escolhido e o id da loja (nunca chave). No servidor (`creative-router`), com a flag ligada, entra um bloco de prompt que guia: o que você vende → produtos e preços → cobrança → cria o app (ferramenta `app`) → publica. O agente lê **quais** conectores a pessoa tem (só nomes, de `api_credentials`).
4. **Catálogo:** o agente põe no fim do prompt do app uma linha `CATALOGO_JSON: {...}`. Antes de construir, a página salva esse catálogo na loja da pessoa. O preço cobrado sai **sempre** desse catálogo salvo, nunca do navegador do comprador.
5. **Cobrança:** o app publicado não guarda chave. Ele chama a função `dona-maria-pix`:
   - `POST /functions/v1/dona-maria-pix/checkout` `{ store_id, items:[{id,qty}] }` → AbacatePay: `brCode` + `brCodeBase64` (QR); Stripe: `url` do Checkout.
   - `POST /functions/v1/dona-maria-pix/status` `{ store_id, order_id }` → consulta o provedor (`/transparents/check` ou a sessão da Stripe) e grava `PAID`.
   - `POST /functions/v1/dona-maria-pix/webhook?store=<id>&webhookSecret=<segredo>` → eventos `transparent.*` da AbacatePay (só com o sha256 do segredo cadastrado na loja).

## Linguagem simples e acessibilidade

Pensado para quem lê e escreve pouco, tem dislexia ou deficiência cognitiva, ou dita por áudio.

- **Regras no prompt** (`DONA_MARIA_PLAIN_LANGUAGE` em `supabase/functions/_shared/donaMariaPix.ts`, entram sempre que a persona está ativa): entender erro de escrita, falta de acento, escrita "do jeito que fala", abreviação e gíria sem nunca corrigir nem comentar; responder com frases curtas, palavras comuns, um passo por vez, até 3 linhas; na dúvida, dizer o que entendeu e fazer UMA pergunta de sim ou não (ou duas opções); oferecer opções numeradas; confirmar antes de qualquer coisa com dinheiro; ir mais devagar quando a pessoa parece perdida ou irritada; tom adulto, nunca infantil; sem frases de robô.
- **"Entendi assim" (sem IA, sem custo):** `understandDonaMaria()` reescreve a última mensagem ("qero vende bolu no pix" → "quero vender bolo no pix"), acha a intenção (vender, loja, Pix, preço, publicar, sim/não, ajuda), produtos, preços em centavos e sinal de frustração. O `creative-router` põe uma linha interna no prompt (marcada como DADOS, com limite de tamanho); o texto original continua na conversa. Confiança baixa → o agente confirma com uma pergunta de sim ou não. Nenhuma chamada extra de modelo e nenhum segredo novo.
- **Testes:** `src/test/dona-maria-pix-plain-language.test.ts` (mensagens mal escritas → leitura e intenção esperadas; regras presentes no prompt).

## Flags (todas desligadas por padrão)

| Onde | Variável | Efeito |
|---|---|---|
| Front (build) | `VITE_DONA_MARIA_PIX=true` | Rota `/creative/dona-maria-pix`, cartão no Painel Criativo e conector AbacatePay no hub. Desligada: a rota volta para `/creative`. |
| Supabase (secrets) | `DONA_MARIA_PIX_ENABLED=true` | Bloco da persona no `creative-router` e a função `dona-maria-pix`. Desligada: prompt igual ao de antes e a função responde 404. |
| Supabase (secrets) | `DONA_MARIA_PIX_USER_IDS=uuid,uuid` | Opcional: limita o bloco da persona a essas contas. |

## Migração

`supabase/migrations/20261129130000_dona_maria_pix.sql` (tabelas `dona_maria_pix_stores` e `dona_maria_pix_orders`, RLS do dono). Só aditiva. Aplicada pela integração GitHub do Supabase no merge (OK do Laércio, 2026-11-29).

## Quem vê (liga/desliga)

- Servidor: `DONA_MARIA_PIX_ENABLED` e `DONA_MARIA_PIX_USER_IDS` dentro do segredo JSON `VERTAL_GPU_CONFIG` (ou segredo avulso, que vence). Lista vazia = só a conta do Laércio; `"*"` = todos.
- Front: `VITE_DONA_MARIA_PIX=true` no build só põe o código. A subpágina, o cartão do Painel Criativo e o conector AbacatePay em /connectors aparecem só se `POST /functions/v1/dona-maria-pix/access` responder `allowed: true` (falha fechada). A AbacatePay não entra no catálogo público/SEO.
- Cobrança: `checkout`, `status` e `webhook` respondem 404 se o dono da loja não estiver liberado.
- Desligar: `DONA_MARIA_PIX_ENABLED=false` no `VERTAL_GPU_CONFIG` (sem deploy).

## O que falta

- Tela simples para cadastrar o segredo do webhook da AbacatePay (hoje a confirmação vem pelo `/status`, que já basta).
- Webhook da Stripe (hoje a confirmação é pela consulta da sessão no `/status`).
- Conversas da Dona Maria Pix aparecem no mesmo histórico do Vertal Chat.
- O motor do Vibe Code / Vertal Code AI não foi alterado: ele recebe o pedido completo (catálogo, store_id e as rotas de cobrança) pelo prompt que o chat manda na ferramenta `app`.
