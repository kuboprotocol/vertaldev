# Picucho

Agente pessoal na nuvem + Vibe Design, dentro do Vertal Code (vertal.dev). Pedido do Laércio em 09/12/2026:
"Crie o Picucho dentro do vertalcode com design Premium e as mesmas ferramentas do Muse e Stitch".

Rotas: `/picucho` e `/vertal-code-ai/picucho` (mesma tela). Botão "Picucho" no Vertal Chat e no VERTAL Code AI.

## O que faz

| Parte | Inspiração | Como funciona aqui | Reaproveita |
|---|---|---|---|
| Agente | Muse | Entende o pedido e propõe UMA ação (vigília, Space, design ou resposta). Até 2 perguntas em cartões clicáveis com a opção recomendada. Nada é criado sem "Aprovar". | cadeia de modelos do VERTAL Code AI |
| Vigílias | Muse (tarefas diárias) | Tarefas recorrentes na nuvem (preço, imóveis, leads, notícias) que rodam com o app fechado e postam o resultado no Vertal Chat. Revisar → Aprovar. Rodar agora / Pausar / Excluir. Nunca enviam nem compram (`send_to: []`, `allow_app_actions: false`). | Agendador do Vertal Chat (`vertal-chat-scheduler`, com `web_search`/`web_read`) |
| Spaces | Muse Spaces | Mini-app/painel de um arquivo sobre dados colados (JSON/CSV) ou um endereço público. Roda em iframe `sandbox="allow-scripts allow-forms"` (sem mesma origem). "Tornar app real no Vibe Code". | Vibe Code (`runVibeCode`, a mesma ponte do Vertal Chat) |
| Vibe Design | Stitch | Pedido (texto ou voz) → 2-4 telas com UM sistema de design (CSS compartilhado). Rapid Design = 1 tela rápida. Clicar num elemento e pedir mudança só nele. "Nova tela no mesmo estilo". Imagens com o modelo de imagem Vertal. Exportar .zip, transformar em app no Vibe Code (projeto salvo vai para o GitMoon pelo envio automático da conta). | ação `image` do VERTAL Code AI; Vibe Code; GitMoon sync |
| Enxame | Antigravity /swarm | Divide a tarefa em partes independentes, até 4 agentes ao mesmo tempo, um verificador por grupo de 2-4, refaz uma vez o reprovado, junta o resultado. Quadro ao vivo. | cadeia barata/grátis (`livre`) |
| Conectores | Muse | Lista os conectores do Vertal Fluxos e leva para /connectors. | Vertal Fluxos |

Regra de design (dele, 28/11/2026): nada pode parecer feito por IA. O prompt de tela/Space proíbe gradiente roxo-azul, glow,
emoji na interface, rótulos em caixa alta acima de títulos e frases de marketing vazias; pede uma cor de destaque, linhas de 1px,
cantos 10px/6px, conteúdo real. A página usa o design system do site (`src/components/site/`, Hallmark).

Logo: `PicuchoLogo` mostra a marca em texto ("picucho") num espaço `data-logo-slot="picucho"`. Para usar o logo oficial,
coloque o arquivo em `public/picucho/` e defina `VITE_PICUCHO_LOGO_URL=/picucho/logo.svg` no `.env.production`.

## Melhorias do Vertal Chat (mesma liberação + `VERTAL_PICUCHO_CHAT_PLUS`)

1. **Cartões de escolha (/grillme)**: quando a resposta do chat termina numa pergunta seguida de opções em lista, as opções viram
   botões, com a recomendada marcada ("recomendado", "sugiro", "padrão"; sem marca, a primeira). Só leitura do texto: nenhum
   prompt muda.
2. **/btw <pergunta>**: conversa paralela que roda mesmo com o chat ocupado, não entra no histórico e não interrompe a tarefa.
3. **"3 ideias para deixar 10x mais ambicioso"**: aparece depois da primeira versão de algo (artefato novo na conversa).
4. **/swarm <tarefa>**: o enxame acima, com o quadro dentro da conversa e "Levar para a conversa".

## Servidor

Ação `picucho` da edge function `vertal-code-ai` (sem função nova, sem segredo novo, sem migração):
`status | design | edit | space | plan | swarm_plan | swarm_work | swarm_verify | swarm_merge | btw | ideas`.
Código em `supabase/functions/_shared/picucho/` (config, prompts, parse, handler), testado em `src/test/picucho-core.test.ts`.
Modelos: "build" = opção `code` do VERTAL Code AI; "fast" = opção `livre` (grátis). As duas pulam a LLM pequena da VM (1,5B),
que não segura HTML/JSON longos. Nenhuma cadeia, prompt ou padrão existente foi mudado. Não cobra créditos.

Guarda local: designs e Spaces ficam no `localStorage` da conta (até 30 de cada). O que precisa durar vira projeto do Vibe Code
(e daí GitMoon) ou tarefa do Agendador. Tabela própria = decisão futura (migração).

## Interruptores

| Onde | Chave | Valor hoje | Efeito |
|---|---|---|---|
| `VERTAL_GPU_CONFIG` | `VERTAL_PICUCHO_ENABLED` | `"true"` | liga a ação no servidor |
| `VERTAL_GPU_CONFIG` | `VERTAL_PICUCHO_USER_IDS` | id do Laércio | quem usa; vazio = ninguém; `"*"` = todos (decisão dele) |
| `VERTAL_GPU_CONFIG` | `VERTAL_PICUCHO_CHAT_PLUS` | `"true"` | melhorias do Vertal Chat para a mesma lista |
| `VERTAL_GPU_CONFIG` | `VERTAL_PICUCHO_SWARM_MAX` | (ausente = 6) | máximo de agentes por enxame (teto 8) |
| `.env.production` | `VITE_VERTAL_PICUCHO` | `true` | rota + botões (a tela ainda pede liberação do servidor) |
| `.env.production` | `VITE_VERTAL_CHAT_PLUS` | `true` | slot no Vertal Chat (idem) |

Desligar sem deploy: `VERTAL_PICUCHO_ENABLED` = `"false"` (ou tirar o id da lista). Só as melhorias do chat:
`VERTAL_PICUCHO_CHAT_PLUS` = `"false"`. Sem as chaves, tudo responde 404 e o front não mostra nada.

## Arquivos compartilhados tocados (só linhas novas, atrás dos interruptores)

- `src/App.tsx`: 2 imports + 2 rotas (`isPicuchoEnabled()`).
- `src/components/vertal-chat/VertalChat.tsx`: 3 imports, 1 linha no envio (`chatPlusIntercept`, `false` com o recurso desligado),
  `<ChatPlusSlot>` e `<PicuchoEntryButton>` (não renderizam nada desligados).
- `src/pages/VertalCodeAIPage.tsx`: botão `<PicuchoEntryButton>`.
- `supabase/functions/vertal-code-ai/index.ts`: imports + bloco `action === "picucho"` antes do fluxo de projeto.
- `.env.production`: `VITE_VERTAL_PICUCHO`, `VITE_VERTAL_CHAT_PLUS`.

Testes de regressão: `src/test/picucho-core.test.ts`, `src/test/picucho-front.test.tsx` (desligado = nada aparece; linhas novas
nos arquivos compartilhados são só do Picucho), mais o `engine-guard` do VERTAL Code AI.

## Fora desta fase (decisões dele)

- Abrir para todos (`"*"`), preço/créditos, tabela própria para designs/Spaces, leitura ao vivo dos dados de apps conectados nos
  Spaces, WhatsApp como canal, e-mail de aviso das vigílias.
