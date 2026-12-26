# Vertal Apps · Instalar como app

Qualquer app feito no **Vertal Chat** ou no **Vibe Code** (ou já salvo como projeto) pode ser instalado como um app de verdade: ícone próprio, janela própria, abre pela tela inicial, pelo Dock ou pelo menu Iniciar, e funciona sem internet.

Status (06/12/2026): **acesso antecipado, só a conta do Laércio** (`5441b397-7be8-44fc-87e8-8057fdb79a0e`). Abrir para todos é decisão dele.

## Como usar

1. No Vertal Chat, Vibe Code, Builder ou Dashboard, toque na aba **Instalar como app** (borda esquerda da tela).
2. Escolha o app (o projeto aberto já vem marcado; senão aparecem os mais recentes).
3. Veja o cartão **O que este app pode fazer**. Tudo começa desligado. Ligue só o que você confia.
4. **Neste aparelho** → *Preparar e abrir*. O app abre em `vertal.dev/apps/<id>/` e mostra o botão **Instalar** (ou as instruções do aparelho).
5. **No celular ou tablet** (aparece no computador) → *Mostrar QR code*. Aponte a câmera do celular; o código vale 15 minutos.
6. **Meus apps instalados** fica em `vertal.dev/apps/`: abrir, mudar permissões, remover.

## Comparação com o Claude Apps

| | Claude Apps (beta) | Vertal Apps |
|---|---|---|
| Computador (Windows, Mac) | Sim | Sim (Chrome/Edge: botão Instalar; Safari no Mac: Arquivo → Adicionar ao Dock) |
| Linux e ChromeOS | Não | Sim (Chrome/Edge) |
| Celular Android | Não | Sim (Chrome: botão Instalar) |
| iPhone e iPad | Não | Sim (Safari: Compartilhar → Adicionar à Tela de Início; o iOS não tem botão de instalar, então mostramos o passo a passo) |
| Funciona sem internet | Não informado | Sim: o app e as bibliotecas de CDN dele (scripts e CSS) ficam salvos no aparelho |
| Vários apps lado a lado | Sim | Sim: cada app tem escopo, id e ícone próprios |
| Notificações | Sim | Sim, com permissão explícita, inclusive com o app fechado (Web Push; iPhone/iPad: Tela de Início, iOS 16.4+) |
| Atalhos de teclado | Sim | Sim: Ctrl/⌘+K abre o menu do app, Ctrl/⌘+Shift+U procura atualização; atalhos no ícone (Abrir, Permissões) |
| Arquivos | Sim, com acesso total se permitido | Só seletor de arquivos e download, e só com a permissão "Arquivos" |
| Atualização | — | Automática: ao abrir (e ao voltar para o app depois de 10 min) ele busca a versão nova do projeto |
| Compartilhar | — | Recebe links/textos compartilhados (Android/ChromeOS) e pode compartilhar pelo sistema |
| Instalar no celular a partir do PC | — | QR code |
| Segurança | O Claude não revisa os apps; o usuário decide | Cartão de permissões antes de instalar, tudo desligado por padrão, revogável a qualquer hora, app isolado da conta |

## Segurança

- **O app roda isolado.** Ele fica num `iframe` com `sandbox` **sem** `allow-same-origin` e sem `allow-top-navigation` (`sandboxFor` em `src/lib/vertalApps/core.ts`). Não lê o login do Vertal, os tokens, o armazenamento do site, nem outros apps.
- **Tudo passa pela moldura do Vertal** (`src/lib/vertalApps/bridge.ts`): o app pede por `postMessage`, a moldura confere a permissão e valida/corta cada mensagem (`parseBridgeMessage`).
- **Permissões desligadas por padrão**: Notificações, Arquivos, Câmera, Microfone, Localização. Câmera/microfone/localização só entram no `allow` do iframe quando ligadas. Na página `/apps/*` o Worker manda `Permissions-Policy: camera=*, microphone=*, geolocation=*` para que a delegação funcione; o resto do site continua com `camera=()`.
- **Sem permissão de Arquivos**, cliques em campos de arquivo e `showOpenFilePicker` são bloqueados e a pessoa vê o aviso; download só com a permissão (`allow-downloads`).
- **Notificações**: no máximo 1 a cada 3 s por app; o pedido de permissão do navegador só acontece num toque da pessoa na moldura.
- **O Vertal não revisa o código de cada app** (igual ao aviso do Claude). O texto aparece no cartão de permissões e em Meus apps.
- **QR code**: ticket assinado (HMAC-SHA256, chave derivada por HKDF de `SUPABASE_SECRET_KEY` ou de `VERTAL_APPS_TICKET_SECRET` se existir), vale 15 min, só para o dono do projeto e só se ele estiver na allowlist. Depois de usado, sai da barra de endereço.

## Como funciona

- **Página do app**: `vertal.dev/apps/<id>/` → `src/main.tsx` monta `src/vertal-apps/VertalAppsRoot.tsx` no lugar do App (o `App.tsx` e o motor ficam intocados).
- **Arquivos do PWA por app** (Worker, `worker/vertalAppsRoutes.ts`):
  - `/apps/<id>/manifest.webmanifest?n=&c=&v=` — `id`, `scope` e `start_url` = `/apps/<id>/`, `display: standalone`, ícones 192/512/maskable/SVG, atalhos, `share_target`.
  - `/apps/<id>/sw.js?v=<versão>` — service worker do app: guarda a página e os arquivos do site para abrir offline, serve a cópia salva do app, mostra notificações. Versão nova = cache novo.
  - `/apps/<id>/icon-*.png` e `icon.svg` — ícone gerado: cor sóbria derivada do nome + iniciais.
  - `POST /apps/api/ticket` e `GET /apps/api/code?t=` — QR code.
- **Código do app**: montado igual ao Preview instantâneo do Vibe Code (`src/lib/vibePreview`, só leitura): app de uma página entra como está, projeto Vite/React é empacotado no navegador. A cópia fica no Cache Storage (`vertal-apps-v1`). Fontes, em ordem: QR code → projeto do dono (sessão + RLS) → app publicado.
- **Dados do app** (o `localStorage` dele) ficam no aparelho, separados por app (`vertal:apps:data:<id>`, até 2 MB).
- **Lista de apps instalados**: `localStorage` do vertal.dev (`vertal:apps:installed:v1`). **Nenhuma tabela nova, nenhuma migração.**

## Onde o código fica (GitMoon por padrão; GitHub opcional)

- **GitMoon é o padrão e é automático**, igual ao resto do Vertal Dev: o gatilho `projects_gitmoon_sync` chama a edge function `gitmoon-sync`, que guarda cada app num repositório privado do dono no GitMoon (um commit por versão salva; arquivos do Vibe Code + app salvo). **Nada foi duplicado.**
- O que o Vertal Apps acrescenta: ao **preparar** um app e a cada **versão nova** encontrada pelo app instalado (no aparelho do dono), ele chama a MESMA função `gitmoon-sync` com `{ project_id }` (caminho do dono; código igual é pulado). Isso cobre também versões do Vibe Code que mudaram só arquivos (o gatilho do banco dispara só quando `generated_code` muda). Se a pessoa pausou a sincronização automática em Conectores › GitMoon, a pausa é respeitada.
- **Selo no cartão de instalação** (e no menu do app instalado, no aparelho do dono): "Guardado no GitMoon · <commit>" com link, "Guardando no GitMoon…", "Sincronização pausada", "Não deu para guardar agora" ou "GitMoon indisponível nesta conta" (o conector GitMoon segue com a própria liberação, `vertal_ecosystem_config.gitmoon_connector`).
- **GitHub (opcional, aditivo)**: quem conectou o GitHub por OAuth (`/connectors/github`, PRs #261/#262) vê **Enviar para o GitHub**: a edge function existente `github-repos` (op `export_project`) cria/atualiza um repositório **privado** `<nome-do-app>-<8 primeiros do id>` na conta da pessoa. Só roda depois do clique. Sem GitHub conectado, aparece **Conectar GitHub**.
- **GitLab (opcional, aditivo, 06/12/2026)**: botão **Enviar para o GitLab** no cartão, espelhando o do GitHub. Usa o MESMO app OAuth do GitLab que o Vertal Fluxos já tem (gitlab.com, PR #271: client id no código, segredo `FLUXOS_OAUTH_GITLAB_SECRET`, redirect `https://vertal.dev/fluxos/oauth/gitlab`), com escopos `api` + `read_user` (a API de commits e de criar projeto exige `api`; `write_repository` só vale para git por HTTP). Como o token do Fluxos fica preso no motor do Fluxos, o Vertal Apps tem uma **conexão própria** (consentimento separado, PKCE S256 + state `vapps.` de uso único, 20 min), guardada cifrada (`CONNECTOR_ENC_KEY`) em `api_credentials` com `connector_slug = vertal-apps-gitlab` — **sem tabela nova, sem migração, sem segredo novo**. A conexão do Fluxos não é tocada; a página `/fluxos/oauth/gitlab` só desvia quando o `state` começa com `vapps.`.
  - Envio: cria (ou usa) um projeto **privado** `<nome-do-app>-<8 primeiros do id>` no namespace da pessoa e faz **um commit** pela API (`POST /projects/:id/repository/commits` com `actions`: `create` para arquivo novo, `update` para existente; **nunca apaga** arquivo do repositório). Só roda depois do clique.
  - Token: renova 2 min antes de vencer (o GitLab troca o refresh token a cada renovação; o novo é guardado); 401 no meio = renova uma vez e repete. Token sem `api` = pede novo consentimento (`reconsent_required`) sem desfazer a conexão.
  - Erros em pt/en/es (`src/lib/vertalApps/gitlab.ts`). GitMoon continua o padrão automático.
  - Servidor: dentro da edge function existente `github-repos` (ops `gitlab_*`, tratadas antes da conexão do GitHub), porque o plano do Supabase não deixa criar função nova. Lógica pura em `supabase/functions/_shared/vertalAppsGitlab.ts`.
  - Flags: navegador `VITE_VERTAL_APPS_GITLAB_PUSH`; servidor `VERTAL_APPS_GITLAB_PUSH_ENABLED` / `VERTAL_APPS_GITLAB_PUSH_USER_IDS` (variável ou chave no `VERTAL_GPU_CONFIG`; padrão = ligado só para a conta do Laércio).
  - Testado só com GitLab simulado (`src/test/vertal-apps-gitlab.test.ts`). A conta do Laércio não tem conexão GitLab concluída (a do Fluxos está "pending"), então o teste real fica para quando ele tocar em **Conectar GitLab** no cartão.
- Arquivos: `src/lib/vertalApps/codeStore.ts`, `src/vertal-apps/CodeStorage.tsx`, teste `src/test/vertal-apps-code-store.test.ts`. Mesma flag (`VITE_VERTAL_APPS_INSTALL*`), só a conta do Laércio.

## Flags

| Onde | Chave | Valor hoje | Efeito |
|---|---|---|---|
| `.env.production` | `VITE_VERTAL_APPS_INSTALL` | `true` | Liga o código no site. `false` = botão some e `/apps/*` volta a ser 404 (como antes). |
| `.env.production` | `VITE_VERTAL_APPS_INSTALL_USER_IDS` | vazio | Vazio = só o Laércio vê o botão. `*` = todos (decisão dele). |
| `wrangler.jsonc` (vars) | `VERTAL_APPS_INSTALL_ENABLED` | `true` | Liga manifesto/SW/ícones/QR no Worker. Vazio = desligado. |
| `wrangler.jsonc` (vars) | `VERTAL_APPS_INSTALL_USER_IDS` | vazio | Quem pode gerar QR. Vazio = só o Laércio. |
| Segredo do Worker (opcional) | `VERTAL_APPS_TICKET_SECRET` | — | Chave própria do QR. Sem ela usa `SUPABASE_SECRET_KEY` (derivada). |

## Plataformas verificadas

- Testes automáticos (`src/test/vertal-apps-install.test.ts`, `worker/vertalAppsRoutes.test.ts`): manifesto, ícones PNG válidos, SW, ticket, isolamento, permissões, plataforma por user agent (Android RMX3933 Chrome, iPhone, iPad, Mac Safari, Windows Chrome/Edge, ChromeOS, Linux Firefox), textos pt/en/es, engine guard.
- Em aparelho real: **ainda não**. Falta o teste do Laércio no Android (RMX3933, Chrome) e no PC.

## Limites conhecidos

- **Notificação com o app fechado**: feita (ver abaixo). No iPhone/iPad só chega com o app na Tela de Início e iOS/iPadOS 16.4+; o Safari pode descartar assinaturas de apps pouco abertos. Sem `pushsubscriptionchange` ainda: se o navegador trocar a assinatura, ela volta na próxima vez que o app abrir.
- **Bibliotecas externas offline**: feita para `<script src>` clássico e `<link rel="stylesheet">` (ver abaixo). Ainda dependem de internet: `<script type="module">`/`import` de esm.sh (os imports internos do módulo), fontes e imagens que o CSS carrega.
- **Câmera/microfone em iframe isolado** dependem do navegador aceitar a delegação; não testado em aparelho real.
- **App não publicado no celular**: depois do QR, as atualizações automáticas no celular precisam que o Laércio esteja logado no vertal.dev nesse celular, ou que o app esteja publicado; senão, é só ler um QR novo.
- **Firefox no computador** não instala PWA: mostramos para usar Chrome, Edge ou Safari.
- **Remover** em Meus apps limpa o app do aparelho; o ícone na tela inicial sai pelo sistema (segurar o ícone → Desinstalar).

## Notificações com o app fechado (Web Push)

- O dono liga **Notificações** no cartão de permissões (opt-in; nada é assinado sem isso). O app instalado então assina o
  serviço de push do navegador com a chave pública VAPID e manda a assinatura para `POST /apps/api/push/subscribe`.
  Desligar a permissão (ou remover o app) desassina.
- O dono envia pelo menu do app (**Avisar quem instalou**): `POST /apps/api/push/send` com a sessão dele; o Worker confere
  que o projeto é dele e que ele está na lista, cifra a mensagem para cada aparelho (RFC 8291, `aes128gcm`) e assina com
  VAPID (RFC 8292, ES256), tudo com WebCrypto, sem biblioteca. Aparelho que sumiu (404/410) sai da lista. No máximo
  1 envio a cada 10 s por app; até 200 aparelhos por app; título 120 e texto 400 caracteres; link só dentro do app.
- O service worker do app (`/apps/<id>/sw.js`) ganha o tratamento de `push` só com a flag ligada e mostra o aviso com o
  ícone do app; tocar abre o app.
- Guardado no **Workers KV** `VERTAL_APPS_PUSH` (namespace `vertaldev-vertal-apps-push`, plano grátis, uma chave por app).
  **Sem tabela, sem migração, nada no Supabase.** Só endpoints de serviços de push conhecidos (Google, Mozilla, Apple,
  Microsoft) são aceitos. Só apps de donos da lista do "Instalar como app" recebem assinaturas.
- Chaves VAPID geradas em 06/12/2026: pública em `wrangler.jsonc` (`VERTAL_APPS_VAPID_PUBLIC_KEY`); privada só como
  **segredo do Worker** `VERTAL_APPS_VAPID_PRIVATE_KEY` (já gravado no Worker `vertaldev`; não está no repositório).
- iPhone/iPad: Web Push só para app adicionado à Tela de Início, iOS/iPadOS **16.4 ou mais novo** (o cartão avisa).
- Arquivos: `worker/vertalAppsPush.ts`, `src/lib/vertalApps/push.ts`, teste `worker/vertalAppsPush.test.ts` (o teste
  decifra a mensagem do lado do aparelho e confere a assinatura VAPID).

## Bibliotecas externas offline

- O app roda num iframe de origem opaca, e o navegador não deixa o service worker do vertal.dev atender os pedidos dele;
  por isso o cache do SW não servia as bibliotecas do CDN offline.
- Agora, ao preparar o app (e a cada versão nova), a moldura baixa os `<script src>` clássicos e os `<link rel="stylesheet">`
  https do app e guarda no Cache Storage (`vertal-apps-libs-<id>-<versão>`; versão nova = cache novo, o antigo é apagado;
  remover o app apaga também). Ao abrir, a própria tag passa a apontar para um `data:` com o conteúdo guardado
  (cache-first; `defer`, `async`, `media` e a ordem continuam iguais). `url()` do CSS vira endereço absoluto.
- Limites: 30 arquivos, 3 MB por arquivo, 12 MB por app; só https; `integrity` (SRI) é conferido ao guardar.
- Arquivo: `src/lib/vertalApps/offlineDeps.ts`, teste `src/test/vertal-apps-offline-push.test.ts`.

## Flags (06/12/2026, limites do #465)

| Onde | Chave | Valor | Efeito |
|---|---|---|---|
| `.env.production` | `VITE_VERTAL_APPS_PUSH` | `true` | Assinatura opt-in e envio do dono no app instalado. |
| `.env.production` | `VITE_VERTAL_APPS_OFFLINE_LIBS` | `true` | Bibliotecas de CDN guardadas e usadas offline. |
| `.env.production` | `VITE_VERTAL_APPS_GITLAB_PUSH` | `true` | Botão Enviar para o GitLab / Conectar GitLab no cartão. |
| `wrangler.jsonc` | `VERTAL_APPS_PUSH_ENABLED` | `true` | Rotas `/apps/api/push/*` e push no SW. Só donos da lista `VERTAL_APPS_INSTALL_USER_IDS` (vazia = só o Laércio). |
| `wrangler.jsonc` | `VERTAL_APPS_VAPID_PUBLIC_KEY` / `_SUBJECT` | chave / `mailto:contato@vertal.dev` | VAPID. |
| Segredo do Worker | `VERTAL_APPS_VAPID_PRIVATE_KEY` | (gravado) | Assina o VAPID. |
| `VERTAL_GPU_CONFIG` (opcional) | `VERTAL_APPS_GITLAB_PUSH_ENABLED` / `_USER_IDS` | ausente = ligado só para o Laércio | Servidor do GitLab. `"*"` = todos. |

Tudo continua atrás do botão "Instalar como app", que só a conta do Laércio vê. Rollback: trocar por `false`/vazio ou
reverter o squash; nada no banco para desfazer (o KV pode ficar).

## Rollback

- Sem deploy de código: `VITE_VERTAL_APPS_INSTALL=false` em `.env.production` (build do Workers) e/ou `VERTAL_APPS_INSTALL_ENABLED=""` no `wrangler.jsonc`.
- Total: reverter o squash do PR. Não há tabela nem migração para desfazer.

## Arquivos

- `src/lib/vertalApps/` — `core.ts`, `bridge.ts`, `flags.ts`, `i18n.ts`, `snapshot.ts`, `launcher.ts`, `head.ts`, `codeStore.ts`
- `src/vertal-apps/` — `VertalAppsRoot.tsx`, `AppShell.tsx`, `MyApps.tsx`, `InstallLauncher.tsx`, `PermissionsList.tsx`, `CodeStorage.tsx`, `installPrompt.ts`
- `worker/vertalAppsRoutes.ts` (+ linhas novas em `worker/index.ts`)
- `src/main.tsx`: linhas novas + a linha do `render` ganhou o ramo `IS_VERTAL_APP` (falso com a flag desligada, então o comportamento é o mesmo)
- Testes: `src/test/vertal-apps-install.test.ts`, `src/test/vertal-apps-code-store.test.ts`, `worker/vertalAppsRoutes.test.ts`
- Limites do #465 (06/12/2026): `worker/vertalAppsPush.ts`, `src/lib/vertalApps/push.ts`, `src/lib/vertalApps/offlineDeps.ts`, `src/lib/vertalApps/gitlab.ts`, `supabase/functions/_shared/vertalAppsGitlab.ts` (+ linhas novas em `supabase/functions/github-repos/index.ts`, `src/pages/FluxosOAuthCallbackPage.tsx`, `AppShell.tsx`, `CodeStorage.tsx`, `snapshot.ts`, `i18n.ts`, `worker/index.ts`, `worker/vertalAppsRoutes.ts`); testes `worker/vertalAppsPush.test.ts`, `src/test/vertal-apps-gitlab.test.ts`, `src/test/vertal-apps-offline-push.test.ts`
