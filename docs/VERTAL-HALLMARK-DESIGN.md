# Vertal Hallmark Design: apps, sites, landing pages e slides "sem cara de IA"

Regra do Laércio (2026-11-28): tudo o que a Vertal gera para os clientes não pode parecer feito por IA.
Este módulo leva os princípios do **Hallmark** (https://github.com/Nutlope/hallmark, MIT, commit
`04977e1`, skill v2.0.0) para o que o **Vibe Code** e o **Vertal Chat** geram: a lista de clichês que
todo modelo repete, um tema do catálogo do Hallmark que combine com o projeto (fontes, cores, textura),
o layout montado em volta do que o visitante veio fazer e as regras de responsivo de 360 a 2560 px.

**Puramente aditivo.** O motor do Vibe Code, os prompts, os padrões, os templates e o roteamento de
modelos não mudam. O guia entra como uma **mensagem separada** (role `user`, antes do pedido), nunca no
prompt de sistema, mesmo padrão da busca na web (`docs/VIBE-CODE-BUSCA-WEB.md`). Flag desligada (padrão)
→ as mensagens enviadas ao modelo ficam **byte a byte iguais** às de hoje (provado em teste).

## Onde entra

| Caminho | Quem usa | O que muda com a flag ligada |
|---|---|---|
| `supabase/functions/vibe-code-agent/index.ts` | Vibe Code (editor) e Vertal Chat → "Abrir no Vibe Code" (ferramenta `vibe_code`) | +1 mensagem de até ~3.800 caracteres (~1 mil tokens) depois do histórico e antes do pedido; +1 passo no chat "Design Vertal (Hallmark): tema X" |
| `supabase/functions/generate-code/index.ts` | Vertal Chat, ferramenta `app` (HTML de um arquivo) e o Builder, quando a geração cai no servidor | +1 mensagem compacta de até ~2.400 caracteres logo antes da última mensagem do usuário (o modelo leve tem contexto de 8k) |

Linhas novas no motor (só estas, todas com `VERTAL_HALLMARK_DESIGN` / `vertalHallmarkDesign`):

- `vibe-code-agent/index.ts`: 1 import + 1 linha no array `messages` (`...vertalHallmarkDesignMessages(...)`).
- `generate-code/index.ts`: 1 import + 1 linha depois de `fullMessages` (`vertalHallmarkDesignApply(...)`).

O engine guard (`scripts/vertal-code-ai/engine-guard.mjs`) ganhou a lista fechada
`VERTAL_HALLMARK_DESIGN_FLAGGED` com esses dois arquivos e a regex `VERTAL_HALLMARK_DESIGN_LINE`: nenhuma
linha existente pode sair ou mudar, e toda linha nova nesses arquivos tem que ser do guia.

## Quando o guia entra (com a flag ligada para o usuário)

- Só quando o pedido tem parte visual: landing page, site/página/blog/loja, slides/apresentação/deck, app,
  dashboard, tela, interface, layout, design.
- **Não entra** em pedido só de backend/infra ("corrija o timeout da rota /api"), em jogo (Phaser, Three.js,
  "jogo de plataforma"), nem quando o pedido diz "sem hallmark".
- Em projeto que já tem arquivos, o guia manda **manter o sistema visual existente** (tokens,
  `tailwind.config`, `DESIGN.md`) e aplicar só a lista "Nunca" no que for novo. Nunca redesenha sozinho.
- O pedido explícito do usuário vence o guia, e o guia nunca muda o formato da resposta nem o protocolo JSON.

## O que o guia diz (resumo)

- **Tema**: escolhido do catálogo de 50 temas do Hallmark. Ordem: tema citado pelo nome ("tema coral");
  senão palavras-chave do pedido (com tradução PT/ES → catálogo, ex.: "clínica" → Dose, "terminal" →
  Terminal); senão um tema do gênero do pedido (regra do Hallmark: IA/música/vídeo → atmospheric;
  SaaS/API/B2B → modern-minimal; divertido/crianças/jogos → playful; resto → editorial), escolhido por hash
  do pedido para pedidos vizinhos não saírem iguais. Vai com os tokens `:root` em OKLCH (papel, tinta,
  acento, foco, fontes, raios, tracking, peso do display), os links das fontes e duas alternativas.
- **Nunca**: palavra colorida no título, eyebrow acima de cada seção, rótulo em caixa alta com
  letter-spacing, gradiente roxo-azul / blobs / glow, formulário de e-mail no fim de toda página, o
  template hero + 3 cards + CTA + rodapé de 4 colunas, card dentro de card, métrica/depoimento/logo
  inventado, emoji como ícone, janela de navegador desenhada, pontos médios e setas coladas, buzzwords,
  Inter/Roboto/Poppins no display, paleta padrão do Tailwind, `transition: all`.
- **Faça**: nomear o que o visitante veio fazer e montar a página em volta disso; hero curto visível em
  1280x800; uma ideia por tela; mostrar o produto real; cores e fontes só via token; estados, foco
  visível, `prefers-reduced-motion`, contraste AA.
- **Responsivo 360–2560 px**: container 1360–1520 px centralizado, `overflow-x: clip` em `html`/`body`,
  `minmax(0, 1fr)`, `overflow-wrap: break-word`, 45–75 caracteres por linha, alvos de toque de 44 px.
- **Slides** (quando o Vibe Code gera um deck): um slide = uma ideia, título que afirma, até ~30 palavras.

Teto: 3.800 caracteres no Vibe Code e 2.400 no generate-code (teto absoluto 4.000). As seções entram em
ordem de prioridade; o que não cabe sai inteiro.

## Flags (segredo avulso ou chave dentro do `VERTAL_GPU_CONFIG`; o avulso vence)

| Chave | Padrão | O que faz |
|---|---|---|
| `VERTAL_HALLMARK_DESIGN_ENABLED` | desligada | Liga o guia. |
| `VERTAL_HALLMARK_DESIGN_USER_IDS` | só a conta do Laércio (`5441b397-7be8-44fc-87e8-8057fdb79a0e`) | Allowlist (uuid separados por vírgula). `"*"` = todos (decisão do Laércio, nunca o padrão). |

## Para ligar só na conta do Laércio

1. Merge deste PR (o deploy das funções segue o fluxo normal do repositório).
2. No `VERTAL_GPU_CONFIG` (JSON), acrescente:
   ```json
   "VERTAL_HALLMARK_DESIGN_ENABLED": true,
   "VERTAL_HALLMARK_DESIGN_USER_IDS": ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]
   ```
   (a lista é opcional: sem ela vale só essa conta).
3. No Vibe Code, peça por exemplo "landing page para uma clínica odontológica com agendamento". O chat mostra
   o passo "Design Vertal (Hallmark): tema dose".

Para desligar: `VERTAL_HALLMARK_DESIGN_ENABLED=false` (segredo avulso vence o `VERTAL_GPU_CONFIG`) ou tirar a chave.

## Limites conhecidos

- No Vertal Chat, a ferramenta `app` tenta primeiro gerar no navegador (Puter.js); o guia só entra quando
  a geração cai no `generate-code` do servidor. O caminho "Abrir no Vibe Code" sempre passa pelo guia.
- As apresentações do Vertal Office (JSON de título + tópicos, `creative-router` / `officeAi.ts`) e o
  `agent-slides` não recebem o guia neste PR: o visual delas é do renderizador do front, não do modelo.
- O guia orienta o modelo; não há linter visual (o `sloplint` do Hallmark não roda no servidor).

## Arquivos

- `supabase/functions/_shared/vertalHallmarkDesign.ts`: flags, detecção, escolha do tema, texto do guia, teto.
- `supabase/functions/_shared/vertalHallmarkThemes.generated.ts`: catálogo dos 50 temas (gerado).
- `scripts/vertal-hallmark-design/build-themes.mjs`: gera o catálogo a partir de um checkout do Hallmark no commit de referência.
- `src/test/vertal-hallmark-design.test.ts`: regressão byte a byte com a flag desligada, engine guard, teto, temas, crédito.
- `THIRD_PARTY_NOTICES.md`: crédito ao Hallmark (MIT).
