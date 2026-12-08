# Crescer na internet (VERTAL_WEB_GROWTH)

Pedido do Laércio (08/12/2026, 15:39–15:41 BRT): "Que o chat do Vertal Dev consiga também e melhorado" (depois de ver o
que o Grok Bot da xAI faz no X), "Crescer também na internet" e ligar tudo ao Esquadrão de Marketing.

É um agente de crescimento orgânico dentro do Vertal Chat: vigia o nicho do usuário, acha conversas que estão indo muito
melhor que o normal, propõe ângulos de resposta e posts com fonte, deixa o usuário aprovar cada coisa, mede o que
funcionou e devolve um relatório com números reais. **Alcance vem de conversa de verdade, nunca de engajamento falso.**

Rascunho (PR draft). Tudo desligado por padrão. Empilhado em cima do PR #514 (Esquadrão de Marketing, branch
`feat/marketing-squad`), que ainda não foi mesclado.

## O que melhora em relação ao Grok Bot

| Grok Bot (referência pública, nov–dez/2026) | Crescer na internet (Vertal) |
| --- | --- |
| Só X | X como canal principal + LinkedIn, Threads, Instagram, Página do Facebook, Bluesky, comunidades/fóruns e site/blog (SEO) |
| Inglês | Idioma do usuário (regra dele): rascunhos em qualquer idioma BCP-47; tela em pt/en/es (outros caem para inglês) |
| Pontua por curtidas/views | Pontua por **salvamentos e respostas** (peso 4 e 3), velocidade, quanto está acima da mediana do lote, frescor e tamanho do autor |
| Relatório noturno | Relatório com números reais + aprendizado por ângulo/formato/hora que volta para os rascunhos |
| — | Oportunidades como **cartões de aprovação**, editáveis; teto diário; 1 resposta por autor por dia; nunca o mesmo texto |
| — | Fatos só com fonte que o radar leu de verdade (o modelo não consegue inventar link: fontes fora do que foi lido são removidas) |
| — | Ponte com o **Esquadrão de Marketing** (espião/tendências/atendimento/analista/publicador) |
| — | Ideias de artigo SEO a partir do Google Trends + aviso ao IndexNow do site do próprio usuário |

## Fluxo

1. **Setup** (`/crescer` ou chat): nicho, tópicos, voz, idiomas, metas (seguidores/impressões/data), canais, contas do X
   para vigiar, @ do usuário em cada rede, site, teto de respostas por dia (só para baixo).
2. **Radar**: lê sinais por canal, pontua (por canal, para o X não afogar a busca das comunidades), grava até 15
   oportunidades (máx. 6 por canal, nada com mais de 72 h, nada já decidido nos últimos 14 dias) e já escreve 3 ângulos de
   resposta para as melhores.
3. **Aprovar resposta**: o usuário escolhe/edita; o servidor confere os tetos e devolve o **link para o próprio usuário
   publicar** (X: `x.com/intent/post?in_reply_to=…&text=…`; outras redes e fóruns: abre o post e copia o texto).
   Nenhuma resposta é publicada pelo Vertal — é a regra de automação do X (respostas automáticas por palavra-chave são
   proibidas) e o que mantém a conta saudável.
4. **Posts próprios**: rascunhos com fontes (usa o radar das últimas 48 h + o aprendizado). Publicar = cartão de
   aprovação → **ferramenta `social` de sempre** (API pelo Vertal Fluxos ou, com o PR #467, via navegador em
   `navd_social.py`). Nada de OAuth/conector novo.
5. **Artigos (site)**: Google Trends RSS público + busca → palavra-chave, título, roteiro e fontes. IndexNow só para
   URLs do site do usuário e só depois de conferir que a chave está publicada nele (`https://site/<chave>.txt`).
6. **Métricas**: X pelo Navigator (perfil do próprio usuário: views, curtidas, respostas, reposts, salvos, seguidores) ou
   API opcional; qualquer rede por números colados ("1.240 impressões, 33 curtidas, 9 salvos").
7. **Relatório da noite**: só números reais (impressões/interações/salvos das últimas 24 h vs. média de 7 dias,
   seguidores e variação, melhor post, respostas aprovadas/publicadas, posts, oportunidades, meta). O lembrete é um
   lembrete diário do **Agendador** (botão na tela), sem cron novo.

## Canais — real × simulado (estado em 08/12/2026)

| Canal | Lê | Publica post | Resposta | Mede |
| --- | --- | --- | --- | --- |
| X | **simulado** (Navigator: `navd_growth.py` + extrator testado só em DOM simulado); API opcional, desligada (conta de API com US$ 0); sem os dois, busca pública **real** sem métricas | **depende** da ferramenta social: API sem saldo (US$ 0,015/post, US$ 0,20 com link); via navegador só com o PR #467 | link de intenção (real, o humano posta) | **simulado** (Navigator) / manual real |
| LinkedIn, Threads, Instagram, Página do Facebook | busca pública **real** (posts indexados, sem métricas) | **depende** da ferramenta social (Meta em App Review; LinkedIn sem app; Threads só via navegador #467) | o usuário abre o post e cola (real) | manual |
| Bluesky | busca pública **real** | não (o app bluesky do motor ainda não existe) | cola | manual |
| Comunidades (Reddit, HN, dev.to, Stack Overflow, Indie Hackers, TabNews) | busca pública **real** | rascunho | o usuário cola (real), nunca link sozinho | manual |
| Site/blog (SEO) | Google Trends RSS + busca **real** | rascunho; IndexNow **simulado** (código + teste, nunca chamado de verdade) | — | manual |

"Real" aqui = usa caminhos que já funcionam em produção (busca DuckDuckGo + Jina do chat, RSS público); nada disso foi
rodado de ponta a ponta com a conta dele ainda, porque o PR é rascunho e a flag está desligada.

## Segurança

- Nada de seguidores/curtidas/views falsos, bots, grupos de engajamento, várias contas, seguir/curtir/DM automático:
  `forbiddenGrowthAsk` recusa no setup e em qualquer texto; o prompt do chat manda recusar em 1 frase.
- Tetos: 10 respostas aprovadas/dia (máx. 30 na config; o usuário só baixa), 1 por autor/dia, nunca o mesmo post nem o
  mesmo texto; 3 posts/rede/dia (máx. 8); 6 rodadas do radar/hora (máx. 20); 2 @ e 2 hashtags por texto; X 280 (link 23).
- Aprovação nunca vem do modelo (`approved` é removido no parser; o servidor exige `approved:true` vindo do cartão).
- Navigator só lê: URL montada no navd (busca/perfil do x.com), script fixo sem clique/digitação/fetch (teste garante),
  uma leitura por vez, até 3 rolagens. Deslogado → `login_required`; captcha/2FA → `challenge`: o radar para o X naquela
  rodada e avisa. O caixinha "Não sou um robô" (PR #521) **não** é acionado por esta leitura.
- Fontes: o modelo só pode citar URLs que o radar leu; post com número sem fonte lida é descartado.

## Ligar e desligar

Servidor (dentro do `VERTAL_GPU_CONFIG`, ou segredo avulso que vence):

| Chave | Padrão | O que faz |
| --- | --- | --- |
| `VERTAL_WEB_GROWTH_ENABLED` | ausente = **desligado** | `"true"` liga |
| `VERTAL_WEB_GROWTH_USER_IDS` | vazio = só a conta do Laércio | `"*"` = todos (decisão dele); lista de UUIDs |
| `VERTAL_WEB_GROWTH_CHARGE` | desligado | `"true"` cobra o radar |
| `VERTAL_WEB_GROWTH_RADAR_CREDITS` | 2 | créditos por rodada (proposta) |
| `VERTAL_WEB_GROWTH_X_READS` | `navigator` | `api` / `web` |
| `VERTAL_WEB_GROWTH_X_API_READS` + `VERTAL_WEB_GROWTH_X_BEARER_ENV` | desligado | API do X paga; nome do segredo do bearer (nunca no código) |
| `VERTAL_WEB_GROWTH_MAX_REPLIES_DAY` / `_MAX_POSTS_DAY` / `_MAX_RADAR_HOUR` | 10 / 3 / 6 | tetos |

Worker: `NAVIGATOR_GROWTH=on` liga a rota interna `/api/navigator/internal/growth` (usa o `NAVIGATOR_INTERNAL_TOKEN`
existente). Template `vertal-browser`: precisa de rebuild para levar `navd_growth.py` + `navd_growth_extract.js`.

Cliente: `VITE_VERTAL_WEB_GROWTH=true` mostra a rota `/crescer` e o link no menu "+"; `VITE_VERTAL_WEB_GROWTH_LIVE=true`
tira o selo "Early access" de `vertal.dev/docs#grow-online`. Sem a flag do servidor nada aparece (404).

Publicar post depende também da flag dos posts automáticos (`SOCIAL_POSTS_ENABLED`/`_USER_IDS`); via navegador, do PR #467.

Migração `20261208190000_web_growth.sql` (3 tabelas novas, RLS só leitura do dono, gravação só pelo servidor). Ao
mesclar no main, a integração do Supabase aplica em produção.

## Preço (PROPOSTA — decisão do Laércio)

- Configurar, ver relatório, aprovar respostas: grátis.
- Radar: **2 créditos por rodada** (= preço de "agent run"), só cobra quando acha algo; cobrança desligada até ele decidir.
- Rascunhos de resposta/post/artigo: incluídos (proposta: grátis dentro do radar).
- Publicar post: preço da ferramenta social (2 créditos; 3 via navegador no PR #467, também proposta).
- Esquadrão de Marketing: 1 crédito por agente (como no PR #514); os dados do radar entram sem custo extra.

## Ponte com o Esquadrão de Marketing (PR #514)

`creative-router` passa `growthContext` para o Esquadrão. Com a flag ligada para a conta e um perfil salvo:

- **espião** e **tendências** recebem as oportunidades reais do radar (últimas 72 h) como DADOS, com as fontes;
- **atendimento** recebe as respostas aprovadas/pendentes (mesmo tom, nada em massa);
- **analista** recebe o relatório real + o aprendizado (só quando há métricas);
- **publicador** recebe os tetos e é orientado a usar o caminho do Crescer na internet.

Esses agentes podem sugerir o handoff `web_growth` (só `radar|drafts|articles|report|list`; publicar e aprovar sempre
passam pelo cartão). Sem a flag, o handoff some do prompt e da resposta — o Esquadrão fica exatamente como antes.
Na outra direção, a ferramenta `web_growth` (op `squad`) devolve ao chat a chamada do Esquadrão com esses agentes.

## Arquivos

- `supabase/functions/_shared/webGrowth/` — `channels.ts` (catálogo e status), `core.ts` (flag, pontuação, tetos,
  trava, prompts, aprendizado, relatório, ferramenta), `edge.ts` (rota), `store.ts` (tabelas), `navigator.ts` (Worker)
- `supabase/migrations/20261208190000_web_growth.sql`
- `worker/navigatorGrowth.ts` (+ 4 linhas em `worker/navigatorRoutes.ts`)
- `infra/vertal-browser/navd_growth.py`, `navd_growth_extract.js` (+ rota `/growth` no `navd.py`, Dockerfile, build)
- `src/lib/webGrowth/` (cliente, textos, executor do chat), `src/pages/WebGrowthPage.tsx`, `src/components/vertal-chat/WebGrowthMenu.tsx`
- Linhas marcadas `WEB_GROWTH` em: `creative-router/index.ts`, `_shared/chatAgent.ts`, `src/lib/chatAgent/runAction.ts`,
  `VertalChat.tsx`, `App.tsx` (lista fechada na guarda do motor: `webGrowthAllow`) e no Esquadrão (`marketingSquad/*`).
- Testes: `src/test/web-growth.test.ts`, `src/test/web-growth-extract.test.ts`.

## Conflitos esperados

- PR #467 (posts via navegador) mexe nas mesmas regiões de `navd.py`, `e2b.Dockerfile`, `build-template.mjs` e
  `worker/navigatorRoutes.ts` (rota interna). Conflito de texto simples; a sessão do navegador do #467 (`socialSession`) e
  a daqui (`growthSession`) podem virar uma só depois que os dois entrarem.
- PR #514 precisa entrar antes (este PR é empilhado nele).

## Ainda não feito / aberto

- Nenhum teste com a conta real (flag desligada; template não reconstruído).
- Leitura do X pelo Navigator testada só em DOM simulado; seletores do X mudam sem aviso.
- Métricas automáticas só no X; outras redes por números colados.
- Página de analytics do X (`analytics.x.com`) não é lida; usamos os números do perfil (views e salvos aparecem nos posts do próprio usuário).
- Relatório da noite chega como lembrete do Agendador que abre a tela; o texto do relatório não é enviado por e-mail.
