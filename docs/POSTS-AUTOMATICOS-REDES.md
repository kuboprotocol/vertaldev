# Posts automáticos nas redes do usuário (Vertal Chat)

O usuário conecta as PRÓPRIAS contas em **Conectores** (Vertal Fluxos, `fluxos_connections`) e pede no chat:
"poste sobre a minha loja a cada 3 horas, girando meus produtos". O chat escreve, mostra o 1º post num
cartão, e com o **Permitir** a série roda sozinha no servidor, com texto novo a cada vez.

**Flag desligada por padrão no código.** Nada muda para ninguém sem `SOCIAL_POSTS_ENABLED=true` + `SOCIAL_POSTS_USER_IDS`.

> **Estado (27/12/2026): ABERTO PARA TODOS pelo navegador.** Decisão do Laércio (27/12/2026 02:21): posts automáticos
> pelo navegador para todas as contas, **3 créditos por post publicado** (reservados na hora de publicar e devolvidos se
> falhar), no mínimo **4 h** entre posts por conta/rede (+ alguns minutos aleatórios) e no máximo **6 por dia** por
> conta/rede. As contas do Laércio seguem isentas (`SOCIAL_POSTS_FREE_USER_IDS`). A publicação pela **API** (conexão do
> Vertal Fluxos, 2 créditos — preço **não decidido**) fica só para `SOCIAL_POSTS_API_USER_IDS`; para os outros o servidor
> manda o post pelo navegador e o cartão mostra isso. Redes além do X dependem de análise das plataformas (tabela abaixo).

## Para o usuário (linguagem simples)

Guia público em **vertal.dev/docs#social-posts** (inglês, como o resto de `/docs`; seção "Social auto-posting"
em `src/pages/DocsPage.tsx`, resumo para buscadores em `DOCS_OVERVIEW` de `src/config/seo.ts`). Enquanto
`VITE_SOCIAL_POSTS_LIVE` não estiver ligada no build, a seção mostra o selo **"Early access"** (ligada em 27/12/2026: sem selo).

1. **Conecte suas contas** em vertal.dev/connectors (as mesmas conexões do Vertal Fluxos). Uma vez só; o Vertal Chat
   e a Dona Maria Pix usam a mesma conexão. Senha de rede social nunca vai para o chat.
2. **Peça no chat:** "escreve um post sobre o meu cardápio novo e publica no X", "posta amanhã às 9h na minha Página",
   "posta sobre a minha loja a cada 3 horas, girando os produtos", "mostra meus posts agendados", "pausa", "retoma", "cancela".
3. **Aprove o 1º post:** um cartão mostra o texto exato e o plano (redes, horário, frequência). Nada sai sem **Permitir**.
   Retomar uma série pausada mostra o cartão de novo. Cada post seguinte da série é escrito de novo (não repete os últimos 12).
4. **Proteções:** pelo navegador (o modo de quase todo mundo): no mínimo **4 h** entre posts na mesma rede, com alguns minutos
   de variação, e até **6 por dia** por rede; pela API: até 12 por rede por dia e no mínimo 1 h. Sempre: até 5 séries; até 3 @menções; X com 280
   caracteres (link conta 23); até 2 novas tentativas se falhar; a série **para e avisa** se a rede marcar spam/restrição,
   se a conexão cair ou se acabarem os créditos.
5. **Redes hoje:** X em acesso antecipado; Página do Facebook e Instagram **dependem da análise da Meta** (só contas de
   teste até lá; Instagram precisa de foto); LinkedIn **em breve** (precisa do app LinkedIn da Vertal, que exige Página
   de empresa); Threads **em breve**; TikTok só vídeo/foto e privado até a auditoria; YouTube sem API de post da
   Comunidade (Shorts só por upload de vídeo).
6. **Créditos:** rascunho, listar, pausar e cancelar são grátis. Cada post publicado **pelo navegador custa 3 créditos**:
   o cartão de aprovação mostra o preço antes de publicar ou ligar a série; se o post falhar, os 3 créditos voltam. Sem
   saldo para o post, nada é publicado nem agendado e o chat diz quanto falta (série que fica sem saldo **para** e avisa).
   **A Dona Maria Pix tem preço próprio, separado** (ver abaixo).

## Variáveis e flags (resumo para operação)

| Onde | Variável | Padrão | Efeito |
|---|---|---|---|
| Segredo Supabase (edge) | `SOCIAL_POSTS_ENABLED` | desligada | `true` liga a ferramenta `social` e o tick do cron. Qualquer outro valor = o tick não faz nada. |
| Segredo Supabase (edge) | `SOCIAL_POSTS_USER_IDS` | vazia = ninguém | Allowlist (ids ou e-mails, ou `*`) de quem vê a ferramenta no chat. **Hoje `*`** (27/12/2026). |
| Segredo Supabase (edge) | `SOCIAL_POSTS_FREE_USER_IDS` | vazia = todos pagam | Contas que não pagam créditos (hoje as 2 contas do Laércio). |
| Segredo Supabase (edge) | `SOCIAL_POSTS_API_USER_IDS` | vazia = todos da allowlist | Quem publica pela API (Vertal Fluxos). Com lista, os outros publicam pelo navegador. Hoje = contas do Laércio. |
| Segredo Supabase (edge) | `SOCIAL_POSTS_SIMULATE_USER_IDS` | vazia | Só teste: para estas contas o post não vai à rede (sucesso simulado; `#falha-simulada` no texto simula falha). Nunca `*`. |
| Segredo Supabase (edge) | `SOCIAL_POSTS_CRON_KEY` | — | Chave que o pg_cron manda em `x-vertal-social-key` (guardar também no Vault como `social_posts_cron_key`). |
| Segredo Supabase (edge) | `SOCIAL_POSTS_CREDITS` | 2 (proposta) | Créditos por post publicado, todas as redes. |
| Segredo Supabase (edge) | `SOCIAL_POSTS_CREDITS_X_LINK` | = `SOCIAL_POSTS_CREDITS` | Créditos por post no X **com link** (a API do X cobra US$ 0,20 nesse caso). |
| Segredo Supabase (edge) | `SOCIAL_POSTS_SERVICE_ENABLED` | desligada | `true` liga a ponte de serviço para a Dona Maria. |
| Segredo Supabase (edge) | `SOCIAL_POSTS_SERVICE_KEY` | — | Chave que a Dona Maria manda em `x-vertal-social-service` (= `VERTAL_SOCIAL_BRIDGE_KEY` no Railway dela). |
| Segredo Supabase (edge) | `SOCIAL_POSTS_SERVICE_CREDITS` | 0 | Créditos do Vertal Dev cobrados por post vindo da ponte (0 = grátis para o lojista). |
| Build do front (Vite) | `VITE_SOCIAL_POSTS_LIVE` | desligada | Só tira o selo "Early access" da seção em `/docs`. Não liga nada no servidor. **Ligada** em `.env.production` (27/12/2026). |

Migração: `supabase/migrations/20261207010000_social_posts.sql` (aditiva: `social_post_series`, `social_posts`, RLS só
leitura do dono). Cron: job `social-posts-tick` a cada minuto (SQL em "Ligar", abaixo). Sem edge function nova.

## O que o Vertal Chat diz (SOCIAL_READY, 24/12/2026)

Caso real: pedido "posta no X do @Vertaldev a cada 3 horas" → o chat dizia "não consigo, a ferramenta social não está
ligada" e criava só um lembrete no Agendador, sem dizer o que faltava. Agora, quando a conversa fala de postar nas redes,
o `creative-router` confere o estado **real** da conta e põe uma regra perto do pedido
(`supabase/functions/_shared/socialPosts/readiness.ts`, via `socialReadinessEdge` em `edge.ts`):

- **Pronta** (flag ligada para a conta + X `connected` em `fluxos_connections`): o chat usa `{"tool":"social","op":"schedule",...}`;
  o **Permitir** no cartão é a aprovação única e a série publica sozinha. Proibido criar lembrete ou dizer "não consigo".
- **Faltando**: lista curta e em ordem do que falta (liberar a flag; terminar de conectar o X em Conectores; para o dono,
  saldo na API do X). Cliente comum não vê nome de segredo nem custo da API.
- **Sempre**: recusa seguidores/curtidas/follows/respostas automáticas em massa e **não promete série pelo navegador**
  (as [regras de automação do X](https://help.x.com/en/rules-and-policies/x-automation) proíbem "non-API-based forms of
  automation, such as scripting the website", com risco de suspensão permanente). Um post agora pelo navegador, aprovado, pode.
- Kill switch: `VERTAL_SOCIAL_READY=off`. Engine guard: só linhas novas marcadas `SOCIAL_READY` no `creative-router`.

Estado conferido em 24/12/2026 (conta do Laércio): conexão `twitter` em `pending` desde 26/11 (o login no X não terminou),
nenhuma série/post, sem job `social-posts-tick` no pg_cron, flags `SOCIAL_POSTS_*` desligadas.

## Plano B pelo navegador quando a API do X está sem saldo (SOCIAL_BROWSER_FALLBACK, 24/12/2026)

Pedido do Laércio: sem saldo na API do X, o agente publica pelo navegador. Limites (`_shared/socialPosts/browserFallback.ts`):

- Só **um post por vez**, só com o usuário no chat e só depois do **sim dele para aquele post**. O `publish` que falha por
  falta de saldo da API do X (`payment` vindo da API, não da falta de créditos do Vertal) volta com `fallback`: o chat explica,
  pergunta e, com o sim, chama `navigator run` em `https://x.com/compose/post` com o texto exato (tarefa fixa: digitar,
  conferir, postar uma vez, devolver o link; não curtir, seguir nem responder).
- **A série nunca cai no navegador.** O cron para a série e o aviso diz que o plano B existe quando o usuário estiver no chat.
  As regras de automação do X proíbem automatizar o site por script; um post por vez, pedido e confirmado pelo dono da
  conta, é o mais perto disso que o Vertal faz, e ainda tem risco para a conta.
- A regra "Postagem automática no X" (readiness) passa a citar o plano B. Kill switch: `VERTAL_SOCIAL_BROWSER_FALLBACK=off`.

## Peças

| Peça | Arquivo |
|---|---|
| Regras puras (redes, limites, X conta link = 23, menções ≤ 3, rodízio, erros, preço proposto, flag) | `supabase/functions/_shared/socialPosts/core.ts` |
| Operações do chat + rodada do cron (aprovação, tentativas, parar em spam) | `supabase/functions/_shared/socialPosts/handler.ts` |
| Ligação Supabase (tabelas, Vertal Fluxos, IA, créditos, aviso no chat, tick) | `supabase/functions/_shared/socialPosts/edge.ts` |
| Ferramenta `social` do chat (prompt, regras, parser) | `supabase/functions/_shared/socialPosts/chatTool.ts` |
| Cliente (cartão de aprovação) | `src/lib/socialPosts/runSocial.ts` |
| Tabelas `social_post_series`, `social_posts` (RLS: só leitura do dono) | `supabase/migrations/20261207010000_social_posts.sql` |
| Testes (30) | `src/lib/socialPosts/*.test.ts` |

Sem edge function nova (o projeto está no teto): o chat usa `creative-router` com `tool: "social_posts"`, e o
pg_cron chama o mesmo `creative-router` com o cabeçalho `x-vertal-social-key`.

## Ferramenta no chat

`{"tool":"social","op":"networks|compose|publish|schedule|list|pause|resume|cancel", ...}`

- `compose` (grátis): rascunho por rede (IA + ajuste ao limite + sem repetir os últimos 12 posts; plano B sem IA).
- `publish`: cartão com o texto exato → só então `approved: true` vai ao servidor.
- `schedule`: uma vez (`text` + `startAt`) ou série (`items[]` + `everyHours ≥ 1`). O cartão mostra o 1º rascunho
  real e o plano; aprovado, o 1º post é exatamente o do cartão e os seguintes são gerados de novo a cada vez.
- `list`, `pause`, `cancel` (sem cartão), `resume` (com cartão).
- `approved` vindo do modelo é descartado pelo parser: só o cartão liga.

## Rodada do cron

- Pega até 20 séries vencidas; trava cada uma (empurra `next_run_at` 10 min, com condição) para não rodar duas vezes.
- Cobra por post (chave idempotente `social:<série>:<execução>:<rede>:<tentativa>`), publica pelo Vertal Fluxos,
  devolve os créditos se falhar.
- Texto repetido (X recusa duplicado): gera outro na hora.
- Erro passageiro / limite: no máximo **2** novas tentativas (5 min, 20 min); depois avisa no chat e segue no próximo horário.
- **Spam/restrição, conexão caída, sem saldo**: PARA a série (`stopped`) e avisa na conversa. Só volta com "retomar" + cartão.
- Teto: 12 posts por rede por usuário em 24 h; intervalo mínimo 1 h; até 5 séries por usuário; ≤ 3 @menções.

## Redes: o que funciona hoje

| Rede | Estado | Como publica | O que falta |
|---|---|---|---|
| **X** | pronto no código | app `twitter` do Fluxos (app X "Vertal Dev", OAuth 1.0a), ação `createTweet` (POST /2/tweets) | **Saldo na API do X**: a conta de desenvolvedor está em Pay Per Use com US$ 0 (sem plano grátis). Sem saldo a API recusa e a série para com aviso. |
| **Página do Facebook** | pronto no código | app `facebook`, `createPagePost` | App Meta "Vertal Dev" está em **modo de desenvolvimento**: só funciona para quem tem papel no app. Para clientes: verificação da empresa + **App Review** de `pages_manage_posts`/`pages_read_engagement` + modo Live. |
| **Instagram** | pronto no código | app `instagram`, `publishImage` (só com foto JPEG pública) | Mesmo app Meta: **App Review** de `instagram_business_content_publish` (ou `instagram_content_publish`), conta profissional. Texto puro não existe no Instagram. |
| **LinkedIn** | pronto no código (perfil) | app `linkedin`, `createTextPost`/`createLinkPost` | **Não há cliente LinkedIn do Vertal**: o LinkedIn só cria app de desenvolvedor ligado a uma Página de empresa, e a conta kuboprotocol não conseguiu criar Página. Hoje cada cliente só conecta com o próprio app (formulário). Com uma Página: criar o app, produto "Share on LinkedIn" (w_member_social, sem análise), segredos `FLUXOS_OAUTH_LINKEDIN_ID/_SECRET`. |
| **Bluesky** | falta app no motor | senha de app (grátis, sem análise) | PR rascunho no fork `kuboprotocol/automatisch` (app `bluesky`); depois mudar o status para `ready` em `core.ts`. |
| **Threads** | não feito | Threads API (`threads_content_publish`) | Adicionar o caso de uso Threads no app da Meta + app `threads` no motor; análise para clientes de fora. |
| **TikTok** | sem API de texto | Content Posting API só vídeo/foto | Auditoria do TikTok; sem ela os posts saem **privados** (SELF_ONLY). |
| **YouTube** | sem API | não há API de posts da Comunidade; Shorts = upload de vídeo | Verificação do app Google para vídeo público; cota de upload. |

## Custo da API do X (docs.x.com/x-api/getting-started/pricing, lido em 06/12/2026)

- Não existe mais plano grátis/assinatura: **pago por uso**, créditos comprados no Developer Console (dono do app paga).
- **Post sem link: US$ 0,015** · **Post com link: US$ 0,20** (13x).
- Limites: POST /2/tweets **100 por 15 min por usuário** e **10.000 por 24 h por app**.
- Exemplo: 1 cliente com série a cada 3 h com link = 8 posts/dia × US$ 0,20 = **US$ 1,60/dia ≈ US$ 48/mês**.
  Sem link: 8 × 0,015 = US$ 0,12/dia ≈ US$ 3,60/mês.
- Bônus (opcional, exige cartão): US$ 20 no 1º crédito comprado + até US$ 50 na 1ª recarga automática.

## Créditos

- **Navegador: 3 créditos por post — PREÇO ATIVO** (decisão do Laércio, 27/12/2026). Ver "Modo via navegador".
- API (proposta, **não decidida**): igual ao Vertal Fluxos, **2 créditos por post publicado**, devolvidos se falhar.
  Só vale para `SOCIAL_POSTS_API_USER_IDS` (hoje as contas isentas do Laércio). Rascunho/listar/pausar grátis.
- Ajustável sem código: `SOCIAL_POSTS_CREDITS` (todas as redes) e `SOCIAL_POSTS_CREDITS_X_LINK` (X com link).
- Recomendação: X **com link** mais caro que os outros (a API custa US$ 0,20 por post) — definir pelo valor do crédito.

## Ligar (quando aprovado)

1. Merge + aplicar a migração `20261207010000_social_posts.sql`.
2. Segredos: `SOCIAL_POSTS_ENABLED=true`, `SOCIAL_POSTS_USER_IDS=<seu id ou e-mail>`, `SOCIAL_POSTS_CRON_KEY=<aleatória>`.
3. Job do pg_cron (à mão, a cada 5 minutos — é o que está no ar, job `social-posts-tick`):

O `creative-router` tem `verify_jwt = true`: sem `Authorization: Bearer <chave anon>` o gateway do Supabase responde
401 antes de chegar ao código. A chave **anon** é pública (é a mesma do front, `VITE_SUPABASE_PUBLISHABLE_KEY`); a
proteção de verdade é o `x-vertal-social-key`.

```sql
select vault.create_secret('<mesma chave>', 'social_posts_cron_key');
select cron.schedule('social-posts-tick', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://sccizjlpwezsgaxkclot.supabase.co/functions/v1/creative-router',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer <CHAVE ANON DO PROJETO>',
      'x-vertal-social-key', (select decrypted_secret from vault.decrypted_secrets where name = 'social_posts_cron_key')),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000)
$$);
```

Conferir: `select status_code, left(content::text, 80) from net._http_response order by id desc limit 3;` → 202
(`{"ok":true,"queued":true}`). 401 = faltou o `Authorization` anon ou a `x-vertal-social-key` não bate.

Desligar tudo na hora: `SOCIAL_POSTS_ENABLED=false` (o tick não faz nada) ou `select cron.unschedule('social-posts-tick');`.
Tirar alguém da allowlist esconde a ferramenta, mas séries já ligadas dessa pessoa continuam até `SOCIAL_POSTS_ENABLED=false`
ou cancelamento (`update social_post_series set status='cancelled' where user_id=…`).

## Dona Maria usa as MESMAS conexões (sem OAuth novo)

A Dona Maria entra com a conta Vertal (`users.vertal_user_id` = `auth.users.id` daqui). Para publicar, ela chama o
`creative-router` com `x-vertal-social-service: <SOCIAL_POSTS_SERVICE_KEY>` e `{ userId, op: "networks" | "publish", ... }`.
O lojista conecta X/Facebook/Instagram/LinkedIn uma vez em vertal.dev/connectors e as duas apps usam a mesma conexão.
Liga com `SOCIAL_POSTS_SERVICE_ENABLED=true`; créditos do Vertal Dev nessa ponte: `SOCIAL_POSTS_SERVICE_CREDITS` (padrão 0).
O "sim" é o cartão da Dona Maria; a série e o agendador ficam no Railway da Dona Maria.

**Preço da Dona Maria é separado do Vertal Dev** (decisão do Laércio, 06/12/2026): na Dona Maria só existem WhatsApp,
Facebook e Instagram (sem X); postar agora é grátis; o automático (agendado/série) é um plano próprio da Dona Maria:
Brasil R$ 50 (até 3 posts por dia em cada rede), fora do Brasil US$ 20 (até 6), período mensal (suposição). Cobrado
pela Dona Maria (Pix Maria Pay / Stripe), não em créditos do Vertal Dev: por isso a ponte fica com
`SOCIAL_POSTS_SERVICE_CREDITS=0`. Detalhes em kuboprotocol/dona-maria `docs/POSTS-AUTOMATICOS.md` (PR rascunho #18; a base #16 já está na main).
O WhatsApp da Dona Maria não passa por esta ponte (usa a API oficial do WhatsApp da própria Dona Maria).

## OAuth de cada rede hoje (conferido em 06/12/2026)

| Rede | Conectar hoje? | Permissão de postar | O que falta |
|---|---|---|---|
| X | Sim — app "Vertal Dev" (ID 33675462), OAuth 1.0a **Read and write**, callbacks vertal.dev/fluxos/oauth/twitter e /x já cadastrados (console.x.com) | Sim | **US$ 0,00 de saldo, sem cartão** (Pay Per Use): o login funciona, mas POST /2/tweets é recusado até comprar créditos. |
| Facebook (Página) | Só para quem tem papel no app Meta "Vertal Dev" (modo desenvolvimento) | Escopo `pages_manage_posts` já pedido | Verificação da empresa + App Review de pages_manage_posts/pages_read_engagement + modo Live. |
| Instagram | Idem (modo desenvolvimento) | Escopo `instagram_content_publish` já pedido | App Review do instagram_content_publish (e/ou config_id do Unified Login) + modo Live. |
| LinkedIn | Só com o app do próprio cliente | `w_member_social` no app do motor | **Não há cliente LinkedIn do Vertal** (LinkedIn exige Página de empresa para criar o app). |
| Threads | Não | — | Não existe conector; exige caso de uso Threads no app Meta + análise. |
| TikTok | Não (só TikTok Ads, sem postar) | — | Content Posting API não ligada; auditoria do TikTok para posts públicos. |
| YouTube | Sim para usuários de teste (cliente Google "Vertal Fluxos" em Testing, até 100) | Escopo `youtube.upload` já pedido | Não há ação de postar (sem API de Comunidade; Shorts = upload de vídeo); verificação do Google para público geral. |

Nenhum desses é falta de escopo ou de URL de volta no código: os escopos de postar já estão no motor e as URLs já
estão cadastradas no X. O que falta é saldo (X), análise/modo Live (Meta), cliente (LinkedIn) ou não existe API (TikTok/YouTube/Threads).


## Modo via navegador (Vertal Navigator) — mesclado em 26/12/2026, ABERTO PARA TODOS em 27/12/2026

Quando o usuário pede ("posta pelo navegador") ou aceita a oferta do chat porque a API não está disponível (X sem
saldo de API, Meta em análise, LinkedIn sem app, Threads sem API), o post sai do **navegador do próprio usuário** no
Vertal Navigator, com a sessão (cookies) que ele mesmo abriu na rede. Igual ao que o Hark faz para a Vertal no X.

**Desligado por padrão no código.** Precisa de TUDO isto: `SOCIAL_POSTS_ENABLED` + allowlist (já existentes), a flag do
Navigator/KYC do usuário (`VERTAL_KYC_HANDOFF_ENABLED` + `VERTAL_KYC_HANDOFF_USER_IDS`), o cartão seguro de login do
Navigator (`VERTAL_NAV_LOGIN_CARD_USER_IDS`) e, no Worker, `NAVIGATOR_SOCIAL=on`. **Hoje (27/12/2026) tudo isso está
em `*`** (servidor em `VERTAL_GPU_CONFIG`; front `VITE_VERTAL_KYC_HANDOFF_USER_IDS=*` e
`VITE_VERTAL_NAV_LOGIN_CARD_USER_IDS=*` em `.env.production`).

**Cartão de aprovação único:** a série só nasce depois do **Permitir**, e o mesmo pedido não cria série duplicada:
o chat não abre um 2º cartão enquanto o 1º está aberto (nem nos 15 min depois de criar), e o servidor recusa
(`409 duplicate_series`, devolvendo a série que já existe) um 2º `schedule` aprovado na mesma conversa e rede nos
últimos 15 min (antes, o cartão aparecia 2 vezes e criava uma 2ª série). Antes do cartão o chat consulta `op: "quote"`
(grátis): entrega (navegador/API), preço por rodada e se o saldo basta — sem saldo, nem abre o cartão.

### Como funciona

1. **1ª vez (login):** o chat chama `social browser_login` → abre o cartão ao vivo do Navigator na página de login da
   rede. O usuário entra sozinho: senha e código 2FA só no **cartão seguro** (`request_login` / `request_user_code`);
   o agente nunca vê nem guarda (só o Cofre, se o próprio usuário marcar "salvar"). Ao terminar, os cookies ficam no
   perfil cifrado do Navigator (`navigator_profiles`), como em qualquer tarefa.
2. **Cada post:** cartão de aprovação com o texto exato ("PUBLICAR · X · pelo navegador") → `publish` com
   `via:"browser"` → `creative-router` cobra o post e chama o Worker `POST /api/navigator/internal/social`
   (cabeçalho `x-navigator-token` = `NAVIGATOR_INTERNAL_TOKEN`) → o Worker reaproveita o navegador vivo do usuário ou
   abre um com os cookies dele → navd `POST /social` executa o **fluxo fixo da rede** (sem IA): abre o compositor,
   digita o texto, **confere o texto no editor** (diferente = não publica), anexa a foto, clica em publicar, espera
   a confirmação da rede e pega o link do post → o Worker salva os cookies e fecha o navegador que abriu.
3. **Série/agendado:** o cron (`social-posts-tick`) faz o mesmo a cada horário, no máximo **2 séries pelo navegador
   por rodada** (a VM tem poucas vagas de navegador). Texto novo a cada vez, mesmas regras do modo API.
4. **Deslogado, captcha, 2FA ou "confirme que é você":** o navd nunca digita senha/código. Devolve
   `login_required`/`challenge` → a série **pausa** (`status=paused`) e o chat avisa: "entre no X pelo navegador e
   depois diga retomar". Retomar mostra o cartão de novo.
5. **Aviso de spam / ação bloqueada / conta restrita:** a série **para** (`stopped`) e avisa.
6. **Cliquei em publicar e a rede não confirmou** (ou o navd não respondeu depois do clique): **não repete** (o post
   pode ter saído), avisa para conferir e segue no próximo horário. Erros antes do clique (página não carregou,
   navegador ocupado, sem vaga) contam como passageiros: no máximo 2 novas tentativas (5 e 20 min).
7. **Regras iguais ao modo API:** cartão antes do 1º post, texto novo a cada vez (sem repetir os últimos 12), X com
   280 (link = 23), no máximo 3 @menções, 12 posts por rede por dia, intervalo mínimo de 1 h, até 5 séries.

### Redes (fluxos em `infra/vertal-browser/navd_social.py`)

| Rede | Fluxo | Testado |
|---|---|---|
| **X** | Site novo (dez/2026, `abs.twimg.com/x-web`): `x.com/home` → `<textarea aria-label="What's happening?">` no `<form>` (`div[data-composer]`) → foto `form input[type=file]` → botão "Post" (type=button) do formulário, Ctrl+Enter de reserva → confirma pelo aviso "Your post was sent" (link `/status/`) ou pela caixa esvaziada; link pelo perfil, só o post cujo texto bate. Seletores do site antigo (`tweetTextarea_0`, `tweetButton`, toast) ficam como reserva. Logado e sem caixa → `ui_not_found` com "o X mudou o site". | Página simulada (site novo e antigo: texto exato, foto, prévia, Ctrl+Enter, clique que não envia, site mudado, aviso de spam, editor que muda o texto, deslogado) + prévia (dryRun) no X real logado (@Vertaldev, 28/12/2026): login, texto exato e botão conferidos, nada publicado. |
| **Instagram** | `instagram.com` → "Nova publicação"/"Criar" → foto no diálogo → Avançar ×2 → legenda → Compartilhar → "Seu post foi compartilhado" (link pelo perfil) | Página simulada. Exige foto. **Não testado em conta real.** |
| **Página do Facebook** | endereço da Página (`target.pageUrl`) → "Alternar agora" se pedir → "No que você está pensando?" → texto → (Avançar) → Publicar → diálogo some; link `/posts/` no feed | Página simulada. **Não testado em conta real** (o fluxo de "alternar para a Página" varia por conta). |
| **LinkedIn** | `linkedin.com/feed` → "Começar publicação" → editor `ql-editor` → Publicar → "Publicação feita · Ver publicação" (`/feed/update/`) | Página simulada. Perfil pessoal. **Não testado em conta real.** |
| **Threads** | `threads.com` → "Novidades?" → texto → Publicar → "Publicado · Ver" (`/post/`) | Página simulada. **Não testado em conta real.** |
| TikTok, YouTube, Bluesky | sem fluxo | — |

Os seletores das redes mudam sem aviso; quando um passo não acha o botão, o post falha como passageiro (sem publicar)
e o erro diz o passo (`step`). Testes: `python3 -m unittest infra/vertal-browser/test_navd_social.py` (precisa de
Chromium; `VTL_CHROME` ou o headless shell do Playwright). `dryRun:true` no navd faz tudo menos o clique final.

### Peças

| Peça | Arquivo |
|---|---|
| Fluxos por rede, verificação do texto, classificação de login/captcha/spam (Python, sem IA) | `infra/vertal-browser/navd_social.py` (+ `test_navd_social.py`) |
| Rota do navd `POST /social` (`op: post | check`, `dryRun`), foto baixada só de https público até 8 MB | `infra/vertal-browser/navd.py` |
| Rota interna do Worker (abre/reaproveita o navegador do usuário, salva cookies, auditoria `auto_action`) | `worker/navigatorRoutes.ts` (`handleInternalSocial`, teste `worker/navigatorSocial.test.ts`) |
| Modo no servidor (delivery, `BROWSER_FLOWS`, créditos, pausa no login, `uncertain`) | `supabase/functions/_shared/socialPosts/{core,handler,edge}.ts` |
| Ferramenta do chat: `via:"browser"`, `browser_login`, `browser_check` | `supabase/functions/_shared/socialPosts/chatTool.ts`, `src/lib/socialPosts/runSocial.ts`, `src/lib/chatAgent/runAction.ts` |
| Vibe Code: `/postar` (API ou navegador, `/postar entrar <rede>`) | `src/lib/socialPosts/vibeCommand.ts`, `src/components/vibe-code/VibeCodeAgentChat.tsx` |
| Testes | `src/lib/socialPosts/browserMode.test.ts`, `vibeCommand.test.ts` |

Sem migração nova (`delivery` fica em `social_post_series.spec`, o link do post em `social_posts.external_id`) e sem
edge function nova.

### Variáveis

| Onde | Variável | Padrão | Efeito |
|---|---|---|---|
| Worker (Cloudflare) | `NAVIGATOR_SOCIAL` | desligada | `on` liga `POST /api/navigator/internal/social`. Fora disso: 404. |
| Worker + Supabase | `NAVIGATOR_INTERNAL_TOKEN` | já existe | O `creative-router` manda no cabeçalho `x-navigator-token` (o mesmo token do kubo-secrets). |
| Segredo Supabase (edge) | `NAVIGATOR_WORKER_URL` | `https://vertal.dev` | Onde o `creative-router` chama o Worker. |
| Segredo Supabase (edge) | `SOCIAL_POSTS_CREDITS_BROWSER` | 3 (**ativo**) | Créditos por post pelo navegador. |
| `VERTAL_GPU_CONFIG` / segredo | `VERTAL_KYC_HANDOFF_ENABLED` + `_USER_IDS` | conta do Laércio | Quem pode usar o modo via navegador (mesma flag do Navigator/KYC). Hoje `*`. |
| `VERTAL_GPU_CONFIG` / segredo | `VERTAL_NAV_LOGIN_CARD_USER_IDS` | conta do Laércio | Cartão seguro de login no Navigator (usuário entra na rede). Hoje `*`. |

### Créditos (ATIVO — decisão do Laércio, 27/12/2026)

- **3 créditos por post pelo navegador**, devolvidos se falhar (`SOCIAL_POSTS_CREDITS_BROWSER`). O débito acontece no
  momento de publicar, com chave idempotente por post (`social:<série>:<rodada>:<rede>:<tentativa>`); falhou = estorno
  com a mesma chave. Antes de publicar/criar/retomar o servidor confere o saldo (402 `insufficient_credits`, nada
  acontece); se o débito for recusado na hora da rodada, a série **para** e avisa no chat ("faltaram créditos"). Conta: um post leva
  ~1–3 min de Navigator (1 crédito/min no uso normal) + VM; a rota interna **não** cobra minutos à parte.
- Sem custo de API do X (US$ 0,015/US$ 0,20 por post) — por isso não há a taxa extra de "X com link".
- `browser_check` e `browser_login` são grátis na ferramenta (o login no Navigator cobra os minutos normais da sessão).

### Riscos

- **Termos das redes (o maior risco):** X, Meta (Facebook/Instagram/Threads) e LinkedIn proíbem ou limitam acesso e
  ações automatizadas fora das APIs oficiais nos termos de uso/regras de automação (ex.: X "automation rules" e
  termos sobre acesso por meios não publicados; Meta: sem coleta/ações automatizadas sem permissão; LinkedIn User
  Agreement: sem bots/métodos automatizados). Postar pelo navegador com a conta do próprio usuário, no ritmo humano,
  com aprovação e limites baixos reduz o risco, mas **a rede pode limitar, pedir verificação ou suspender a conta**.
  O cliente precisa aceitar isso (texto no `/docs` e no cartão). Aberto para todos em 27/12/2026 por decisão do Laércio;
  o aviso continua no `/docs`.
- **IP de datacenter:** o navegador roda na VM da Oracle (vertalrun.com). Redes desconfiam de login vindo de nuvem:
  é provável pedir captcha/código com mais frequência (aí a série pausa e pede login).
- **Seletores mudam:** um passo que some quebra o fluxo (falha sem publicar). Testado só em página simulada.
- **Post duplicado:** se a rede publicar e não mostrar confirmação, o servidor não repete (evita duplicar), mas o
  post fica como falha até o usuário conferir.
- **Capacidade:** a VM tem poucas vagas de navegador (`NAVIGATOR_MAX_SESSIONS`); séries concorrem com o uso do chat.
  Rodada limita 2 séries pelo navegador; sem vaga = tentativa passageira.
- **Cloudflare Bot Fight Mode** no vertal.dev pode desafiar a chamada `creative-router → vertal.dev/api/...`
  (Supabase sai de IP de nuvem). Conferir no 1º teste; se bloquear, liberar o caminho `/api/navigator/internal/*`
  numa regra do WAF (ou chamar o `*.workers.dev`).

### Para testar na conta do Laércio (depois do merge)

1. Rebuild do template `vertal-browser` (leva `navd.py` + `navd_social.py`) — ver docs/VERTAL_NAVIGATOR.md.
2. Deploy do Worker (merge → Workers Builds) e do `creative-router` (CI no merge).
3. Worker: `NAVIGATOR_SOCIAL=on`. Supabase: `SOCIAL_POSTS_ENABLED=true`, `SOCIAL_POSTS_USER_IDS=<seu id>`,
   (opcional) `SOCIAL_POSTS_CREDITS_BROWSER`. A flag do KYC já está na sua conta. Para séries: cron do "Ligar" acima.
4. No Vertal Chat: "entrar no X pelo navegador" → entre no cartão. Depois: "posta pelo navegador no X: <texto>" →
   aprove o cartão. Para testar sem publicar, use o navd com `dryRun` (ou "confere se estou logado no X").
5. Vibe Code: `/postar entrar x`, depois `/postar x navegador <texto>`.

## Série pelo navegador com anti-bloqueio (SOCIAL_BROWSER, 26/12/2026)

Pedido do Laércio: "o chat do Vertal Dev não consegue republicar no automático no X, igual ao Hark; que ele consiga. Para não
ser pego pelo X, a cada 4 horas e não a cada 3". O que mudou em relação ao plano B de 24/12 (um post por vez):

- **Série de verdade pelo navegador** para quem tem os posts automáticos liberados (SOCIAL_POSTS_*) E o Navigator
  (VERTAL_KYC_HANDOFF_*, padrão = conta do Laércio). O chat recebe a regra "PRONTA PELO NAVEGADOR" e usa
  `{"tool":"social","op":"schedule","via":"browser","networks":["x"],"items":[…],"everyHours":4}`. O Permitir do cartão liga
  a série; o cron (`social-posts-tick`, a cada 5 min) publica com a sessão do próprio usuário no Vertal Navigator.
- **Anti-bloqueio (servidor):** série pelo navegador no mínimo e por padrão a cada 4 h (pedido menor vira 4 h); o próximo
  horário conta a partir do post real + 3 a 17 minutos aleatórios; no máximo 1 post por conta e rede a cada 4 h (vale entre
  séries e para o "publicar agora": responde `min_gap`); teto de 6 por dia; texto novo a cada post (rascunho evita os 12
  últimos e repete a geração se o X disser "duplicado"); aviso de spam/conta restrita PARA a série.
- **Login:** ao ligar a série, o servidor confere o login no X pelo navegador. Deslogado → a série nasce PAUSADA e o chat abre
  o Navigator na página de login com o cartão seguro (NAV_LOGIN_CARD, PR #541): usuário/senha e depois o código, digitados
  só pelo usuário. Depois do login ele diz "retomar a série". Login/captcha/2FA no meio da série → pausa e avisa igual.
- **Preço:** proposta de 3 créditos por post pelo navegador (`SOCIAL_POSTS_CREDITS_BROWSER`). Contas isentas:
  `SOCIAL_POSTS_FREE_USER_IDS` (as contas admin do Laércio).
- **Flags** (segredo avulso ou chave dentro de VERTAL_GPU_CONFIG; o avulso vence): `SOCIAL_POSTS_ENABLED`,
  `SOCIAL_POSTS_USER_IDS` (lista; "*" = todos), `SOCIAL_POSTS_CRON_KEY` (= segredo `social_posts_cron_key` do Vault, usado pelo
  pg_cron), `SOCIAL_POSTS_FREE_USER_IDS`, `SOCIAL_POSTS_CREDITS_BROWSER`. Kill switch só da série pelo chat:
  `VERTAL_SOCIAL_BROWSER_SERIES=off`. Worker: `NAVIGATOR_SOCIAL="on"` em wrangler.jsonc (rota interna com token).
- **Risco:** as regras de automação do X preferem a API e podem suspender contas que automatizam o site. O intervalo de 4 h, a
  variação de minutos, o texto sempre novo e a parada no primeiro aviso de spam reduzem o risco, mas não o eliminam. O chat
  avisa isso uma vez ao ligar a série.
- **Rollback:** `SOCIAL_POSTS_ENABLED="false"` no VERTAL_GPU_CONFIG (o tick para na hora) e/ou desligar o job
  `social-posts-tick` do pg_cron (`select cron.unschedule('social-posts-tick')`).
