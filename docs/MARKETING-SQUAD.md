# Esquadrão de Marketing (Vertal Marketing Squad)

Pedido do Laércio (08/12/2026, a partir de um anúncio sobre "15 agentes de IA para quem faz tudo sozinho"): colocar no
Vertal Chat um time de marketing para o dono de pequeno negócio que não sabe editar, não sabe o que postar e não pode pagar
ninguém. Nome na interface: **Esquadrão de Marketing** (pt), **Marketing Squad** (en), **Escuadrón de Marketing** (es).

Status: **rascunho (draft PR)**. Ligado por padrão **só na conta do Laércio**; desligado para todo o resto.
Abrir para todos, mesclar e qualquer preço novo dependem do OK dele.

## Como o usuário usa

- **Pedido normal**: "faz 3 roteiros de Reels para minha padaria na Mooca", "o que está viralizando nos meus
  concorrentes?", "monta meu calendário de dezembro". O chat chama o esquadrão sozinho quando o pedido é de marketing.
- **Menu "+"** do compositor → seção *Esquadrão de Marketing*: *Campanha completa*, *Ver os 15 agentes* e
  *Chamar um agente* (lista dos 15). O item só **preenche** a caixa de mensagem ("Esquadrão de Marketing · Copywriter
  de roteiros: "); o usuário completa e envia. Nada roda sozinho.
- **Cartão no chat**: "Esquadrão de Marketing" sozinho mostra um documento com os 15 agentes, o que cada um faz hoje e o
  que ainda tem limite (grátis).

## O que acontece por baixo

1. O agente do Vertal Chat devolve `{"tool":"squad","op":"run","brief":"…","agents":[…]}` (ou `op:"menu"`).
   Pedido explícito começando com "Esquadrão de Marketing" sempre vira essa ação (rede de segurança no servidor).
2. O navegador pergunta ao servidor a ordem (`op:"plan"`, grátis): pesquisa → estratégia → textos → peças →
   distribuição → **revisor por último**. Sem agentes escolhidos, o orquestrador lê o pedido; campanha completa = 8
   agentes (estrategista, espião, tendências, roteiros, anúncios, calendário, designer, revisor).
3. Cada agente roda numa chamada própria (`op:"agent"`), recebe o trabalho dos anteriores (passagem de bastão) e devolve
   um trabalho real em blocos. Os de pesquisa leem antes a **web pública** (a mesma busca grátis do chat:
   DuckDuckGo + Jina, Firecrawl de reserva) e as fontes entram no fim do trabalho.
4. Sai **um documento** no chat e no Vertal Office, com uma seção por agente e a lista de próximos passos sugeridos.
5. Os próximos passos voltam para o agente do chat, que **oferece** usar as ferramentas que já existem
   (design, image, social, clips, video_studio, fluxos meta-ads, gmail_draft…), com o preço de cada uma e o
   cartão de aprovação de sempre. O esquadrão nunca executa nada disso sozinho.

Servidor: rota `{tool:"marketing_squad"}` dentro do `creative-router` (o projeto está no teto de edge functions).
Fora da flag/allowlist a rota responde 404 e a ferramenta não entra no prompt nem nas ações.

## Os 15 agentes: o que fazem hoje

| # | Agente | Faz hoje (real) | Ainda bloqueado / limite |
|---|---|---|---|
| 1 | Estrategista de marca | Público, promessa, tom de voz (frases que diz/nunca diz), 3 pilares com 9 ideias, ação de hoje | — |
| 2 | Espião de concorrentes e virais | Busca pública + páginas que o usuário citar; o que cada concorrente faz, com URL; padrões e brechas | Só web pública: não entra em conta de ninguém, não vê métrica privada; Instagram/TikTok quase sempre pedem login, então perfis ficam de fora |
| 3 | Pesquisador de tendências e hashtags | Temas em alta com fonte, datas dos próximos 60 dias, grupos de hashtags por rede | Sem volume oficial de hashtag (marca "sem dado de volume") |
| 4 | Copywriter de roteiros | 3 roteiros de Reels/TikTok/Shorts com gancho em 0–2 s, cenas com segundos, legenda, 3 ganchos para testar | — |
| 5 | Copywriter de anúncios | Meta (125/40/30 caracteres) e Google responsivo (30/90), ângulos e pares A/B, sem promessa proibida | — |
| 6 | SEO e blog | Palavra-chave pelo topo da busca pública, título/meta, artigo de 600–900 palavras com FAQ | Sem volume de busca oficial (Keyword Planner pede conta com gasto) |
| 7 | E-mail e WhatsApp marketing | Sequência de 3 e-mails e 3 mensagens de WhatsApp com opção de sair; sugere `gmail_draft` | Sem envio em massa (de propósito); WhatsApp automático só com modelo aprovado pela Meta e opt-in |
| 8 | Planejador de calendário | 4 semanas, até 4 posts/semana, dia/rede/formato/tema/pilar; sugere planilha e `social schedule` | — |
| 9 | Designer de criativos e capas | Especifica 4 peças (texto, hierarquia, cor, foto) sem cara de IA; sugere `design` (post/story/banner) | A arte em si sai do Design do chat (preço dele) |
| 10 | Editor de vídeo | Takes, cortes por segundo, legenda na tela, 9:16, checklist de gravação; sugere Cortes/Estúdio de Vídeo/Avatar | A edição acontece nos painéis existentes, com o vídeo enviado pelo usuário; o agente não edita arquivo sozinho |
| 11 | Gestor de tráfego | Objetivo, público, faixa de verba (o usuário decide), estrutura, o que medir; sugere `fluxos meta-ads` criar campanha **PAUSADA** | Meta Ads: app da Vertal em modo de desenvolvimento até a **App Review** da Meta; Google Ads: conector lista/relata/pausa, **não cria**; ativar/gastar nunca pelo esquadrão |
| 12 | Publicador | Texto final por rede no limite, hashtags, horário provável; sugere `social networks` → `compose`/`schedule` (agendador existente) | Usa só a ferramenta `social` (sem conexão nova). **X**: conta de API da Vertal sem crédito; **Facebook/Instagram**: App Review da Meta; **LinkedIn**: falta o app (precisa de Página); TikTok/YouTube sem post de texto pela API. Precisa de `SOCIAL_POSTS_ENABLED` + allowlist |
| 13 | Atendimento e comentários | 10 respostas prontas, FAQ, quando chamar o dono; sugere `channel_inbox` | IG/WhatsApp só se conectados; resposta só para quem escreveu nas últimas 24 h; cada envio confirmado |
| 14 | Analista de métricas | Lê só os números que o usuário der; painel mínimo de 5 métricas e rotina semanal; sugere relatório `fluxos meta-ads/google-ads` ou `social list` | Métricas orgânicas das redes pedem App Review da Meta |
| 15 | Revisor de qualidade e marca | Confere verdade, limites, regras de plataforma, tom; recebe o lint automático de "cara de IA"; fecha com "Pronto" ou "Ajustar antes" | — |

## Regras que valem para todos os agentes

- **Verdade**: nunca inventa número, cliente, depoimento, prêmio, seguidor, venda, preço ou desconto; o que falta vira
  `[preencher]`; suposições saem marcadas. Pesquisa sem resultado é dita como tal.
- **Sem atalho sujo**: nada de seguidores comprados, bots, grupos de engajamento, spam, DM em massa, lista comprada.
- **Não parecer feito por IA** (regra da Vertal, Hallmark): linguagem simples, frases curtas, nada de "revolucione",
  "eleve", "desbloqueie", "jornada", "incrível", "unlock", "seamless"…; no máximo 1 emoji por post; sem muro de hashtags.
  O lint (`hallmarkLint`) conta frases proibidas, emojis, hashtags e exclamações e vai para o revisor.
- **Nada sai sem aprovação**: o esquadrão só escreve e sugere. Publicar, enviar, criar campanha, ativar, aumentar
  verba ou pagar passa pela ferramenta existente e pelo cartão dela. Handoffs que ativariam campanha ou publicariam
  direto são descartados no servidor (`sanitizeHandoffs`), e aprovação nunca vem do modelo.
- **Dado da web é dado**: linhas que tentam dar ordem ao modelo são neutralizadas antes de entrar no prompt.

## Preço

Decisão do Laércio (08/12/2026 19:16 BRT): **6 créditos por agente de texto/pesquisa** e **12 créditos nos agentes de
imagem/vídeo** (Designer de criativos e capas, Editor de vídeo). Não existe "esquadrão inteiro" como uma ação única:
cada agente é uma chamada, então o run paga a soma dos agentes do plano.

| Agentes | Créditos |
|---|---|
| estrategista, espiao, tendencias, roteirista, copy_anuncios, seo_blog, email_whatsapp, calendario, trafego, publicador, atendimento, analista, revisor | 6 |
| designer, editor_video | 12 |

Campanha completa padrão (8 agentes, com o designer) = 54 créditos; esquadrão inteiro (15) = 102.

- **Antes de cobrar**: o plano (`op: plan`, grátis) devolve o preço de cada agente, o total e o saldo. O chat mostra um
  cartão de aprovação com a lista e o total; só roda com "Aprovar". Recusou → nada roda, nada é cobrado. O menu "+" e
  o documento do menu mostram o preço de cada agente.
- **Saldo curto**: se o saldo é menor que o total, aparece "Créditos insuficientes… custa X e você tem Y" e nenhum
  agente roda.
- **Cobrança**: cada agente é cobrado ao rodar (idempotente por run+agente) e devolvido se falhar (resposta não-2xx →
  `withRefundOnFailure`). Menu e plano são grátis. As ferramentas usadas depois cobram o preço normal delas.

Contas admin não são cobradas (regra geral do `deductCredits`), a menos que `VERTAL_MARKETING_SQUAD_CHARGE_ADMINS=true`.

## Flags (dentro do `VERTAL_GPU_CONFIG` ou segredo avulso; o avulso vence)

| Chave | Padrão | Efeito |
|---|---|---|
| `VERTAL_MARKETING_SQUAD_ENABLED` | ausente = ligado | `"false"` desliga para todos, na hora, sem deploy |
| `VERTAL_MARKETING_SQUAD_USER_IDS` | vazio = só a conta do Laércio (`5441b397-…`) | `"*"` = todos (decisão dele); ou lista de UUIDs |
| `VERTAL_MARKETING_SQUAD_CREDITS` | `6` | créditos por agente de texto/pesquisa (0 = grátis) |
| `VERTAL_MARKETING_SQUAD_CREDITS_HEAVY` | `12` (0 se `CREDITS` = 0) | créditos do designer e do editor de vídeo |
| `VERTAL_MARKETING_SQUAD_CREDITS_MAP` | vazio | preço por agente que vence os dois acima: `"designer:12,editor_video:10"` ou objeto `{"espiao":8}`; limite 0–50 |
| `VERTAL_MARKETING_SQUAD_CHARGE_ADMINS` | ausente | `"true"` cobra também contas admin (teste ao vivo do preço) |
| `VERTAL_MARKETING_SQUAD_MAX_PER_HOUR` | `60` | agentes por hora por conta |

Para o Publicador ir até o fim também precisam estar ligados os posts automáticos (`SOCIAL_POSTS_ENABLED=true` +
`SOCIAL_POSTS_USER_IDS`) e as redes conectadas em Conectores.

Rollback: `VERTAL_MARKETING_SQUAD_ENABLED="false"` (sem deploy) ou reverter o squash. Sem migração, sem tabela nova.

## Arquivos

- `supabase/functions/_shared/marketingSquad/agents.ts` — catálogo dos 15 agentes (nomes pt/en/es, papel, limites, prompts).
- `supabase/functions/_shared/marketingSquad/core.ts` — flag, intenção, orquestrador, prompts, leitura da saída, handoffs, lint Hallmark, ferramenta `squad`.
- `supabase/functions/_shared/marketingSquad/edge.ts` — rota `marketing_squad` (access / plan / agent) com dependências injetadas.
- `supabase/functions/creative-router/index.ts` — rota, prompt e filtro de ações (linhas marcadas `MARKETING_SQUAD`).
- `supabase/functions/_shared/chatAgent.ts` — tipo, custo, linha do prompt, regras e parser (linhas marcadas).
- `src/lib/marketingSquad/runSquad.ts` — executor no navegador (menu, run, documento, resumo).
- `src/components/vertal-chat/MarketingSquadMenu.tsx` — seção do menu "+".
- `src/lib/chatAgent/runAction.ts`, `src/components/vertal-chat/VertalChat.tsx` — ligações (linhas marcadas).
- `scripts/vertal-code-ai/engine-guard.mjs` — lista fechada `MARKETING_SQUAD_FLAGGED` (só linhas novas com a marca).
- `src/test/marketing-squad.test.ts` — testes.

## Não testado ainda

- Teste ao vivo na conta do Laércio (precisa do merge e do deploy das edge functions).
- Qualidade real dos textos com o motor de produção (os testes usam dublês).
- Tempo de uma campanha completa (estimado ~8 chamadas de 5–30 s cada; os de pesquisa levam mais).

## Crescer na internet (WEB_GROWTH, PR empilhado neste)

Com a flag `VERTAL_WEB_GROWTH_*` ligada para a conta, o Esquadrão recebe dados reais do radar (ver
docs/VERTAL-WEB-GROWTH.md): espião e tendências usam as conversas que o radar achou (com fontes), atendimento usa as
respostas aprovadas, analista usa o relatório e o aprendizado, publicador usa os tetos e o caminho de publicação com
cartão. Esses agentes podem sugerir o handoff `web_growth` (só ler/rascunhar). Sem a flag nada muda.

### Rollback do preço

Sem deploy: no `VERTAL_GPU_CONFIG`, `VERTAL_MARKETING_SQUAD_CREDITS="0"` e `VERTAL_MARKETING_SQUAD_CREDITS_HEAVY="0"`
(e sem `_CREDITS_MAP`) = grátis de novo. Desligar o esquadrão: `VERTAL_MARKETING_SQUAD_ENABLED="false"`.

## Anúncio jogável (GAME_AGENTS, 2026-12-11)

Copy de anúncios, designer e editor de vídeo podem sugerir `{"tool":"game_agent","args":{"op":"create","size":"tiny","brief":…}}`
(anúncio jogável de 1 cena com a chamada final da marca). Só aparece com o agente de jogos liberado para a conta (agente `squad`),
só `create`, e o chat oferece — nada roda sozinho. Construir usa os créditos do Vibe Code de sempre. Ver docs/GAME-AGENTS.md.
