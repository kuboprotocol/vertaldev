# Vibe Code · app novo = projeto novo (07/12/2026)

## O bug
Uma conversa NOVA no Vibe Code pedindo um app NOVO ("crie um app de tarefas") abria o app velho do projeto ativo
do navegador ("Lista de Compras"). Causas:
1. `vibe-code-agent`: `shouldSeedFromProjectApp` (com `VERTAL_VIBE_PROJECT_BIND_ENABLED=all`) semeava o pedido com
   `projects.generated_code` do projeto mandado pelo cliente, viesse de onde viesse.
2. `creative-router`: `attachChatProject`/`lastChatAppProjectId` anexava o projeto do último app da conversa do chat a um
   `vibe_code` "start" de outro app.
3. Conversa vinda do Vertal Chat sem projeto, aberta depois no Vibe Code, adotava o projeto ativo do navegador.

## A correção (vale para todos, é correção de bug)
- Conversa nova + pedido de app novo (pt/en/es) + projeto do pedido com OUTRO app (ou sem projeto) → o servidor cria um
  projeto novo (`projects`, com o token do usuário/RLS), a conversa nasce nele, sem semente. Passo "Projeto novo" no chat
  com `projectId` + `freshProject:true`; o Vibe Code passa a usar esse projeto (preview e próximos pedidos).
- Edição/continuação ("adicione…", "continue…", "neste app", nome do app) → nada muda (continua o projeto, com a semente).
- Projeto vazio no pedido → usa ele mesmo.
- Chat → Vibe Code: "start" de app novo que não cita o app anterior do chat não leva o projeto dele.
- Conversa do Vertal Chat sem projeto recebendo o projeto ativo de outro app → ganha projeto próprio.
- Lista CONVERSAS: a conversa aberta continua na lista mesmo de outro projeto; conversas do Vertal Chat aparecem em
  qualquer projeto.

## Kill switch (ligado por padrão)
- Servidor: `VERTAL_VIBE_FRESH_PROJECT` (secret avulso ou chave no `VERTAL_GPU_CONFIG`) = `"false"` volta ao anterior.
- Navegador: `VITE_VIBE_FRESH_PROJECT=false` no `.env.production`.

Código: `supabase/functions/_shared/vibeFreshProject.ts` (puro), `vibeFreshProjectStore.ts` (banco),
`src/lib/vibeFreshProjectClient.ts`. Testes: `src/test/vibe-fresh-project-round2.test.ts`.

## Idioma do usuário no Vibe Code (VIBE_USER_LANG)
Vertal Chat manda `lang` (idioma da conversa) ao Vibe Code; o Vibe Code direto usa o idioma do texto. Fora do pt, uma
mensagem separada pede respostas e interface do app nesse idioma e os rótulos dos passos/frases fixas saem em en/es.
Flag `VERTAL_VIBE_USER_LANG_ENABLED`: sem valor = só a conta do Laércio; `"false"` = ninguém; `"true"` +
`VERTAL_VIBE_USER_LANG_USER_IDS` (lista; `"*"` = todos, decisão dele).

## Toda conversa do Vertal Chat tem o próprio projeto (VIBE_HANDOFF_PROJECT, 10/12/2026)

Bug (teste do Chain Studio, 10/12): conversas Vertal Chat → Vibe Code sem projeto gravaram os arquivos no projeto
aberto no navegador ("Vertal Smoke Dois/Tres" dentro de "Vertal Smoke"). Causas: (1) o chat só ganhava projeto novo
quando o pedido "parecia app"; (2) `body.apply` numa conversa sem projeto usava o `projectId` do cliente; (3) a regra
antiga desistia quando o pedido citava o nome do projeto aberto.

Regra nova (`supabase/functions/_shared/vibeHandoffProject.ts`, para todos):

- **A.** Pedido com `origin: "vertal_chat"` que abre conversa nova sem `projectId` → projeto novo antes de qualquer
  arquivo (`freshProjectForChatRequest`). Vale para vibe_code start, Chain Studio pelo chat, Game Kit, LOUCA.
- **B.** Conversa existente com `agent_state.handoff` e `project_id` vazio → em QUALQUER pedido (novo, aplicar, plano,
  reverter) ganha projeto novo amarrado a ela (`bindHandoffConversationProject`, chamado no `resolveConversation`).
  Update condicional (`project_id is null`); se outro pedido amarrou antes, o projeto vazio criado é apagado.
- O cliente recebe o passo `freshProject: true` com o `projectId` e troca o projeto ativo (já existia).

Continua igual: conversa que já tem projeto; chat que manda `projectId` (continuar o app do chat); página
`/chain-studio` (cria o projeto antes). Escolha explícita de continuar no projeto aberto: corpo `continueProject: true`
(a conversa passa a ser do projeto do pedido, se for do usuário).

Kill switch: o mesmo `VERTAL_VIBE_FRESH_PROJECT=false` desliga também esta regra. Testes: `src/test/vibe-handoff-project.test.ts`.
