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
