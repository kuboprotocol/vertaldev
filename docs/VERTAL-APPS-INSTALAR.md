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
| Funciona sem internet | Não informado | Sim: o app fica salvo no aparelho e abre offline |
| Vários apps lado a lado | Sim | Sim: cada app tem escopo, id e ícone próprios |
| Notificações | Sim | Sim, com permissão explícita, enquanto o app está aberto (ver limites) |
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
- **GitLab**: a conexão OAuth já existe em Conectores (`/connectors/gitlab`, PR #271, via Vertal Fluxos) e o cartão leva até ela. **O envio do código para o GitLab ainda não existe** no Vertal Dev (nenhuma função escreve num repositório GitLab hoje); fica como próxima etapa e o cartão diz isso.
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

- **Notificação com o app fechado** (push) precisa de servidor de push (VAPID) — não feito nesta versão. Hoje as notificações aparecem enquanto o app está aberto ou em segundo plano recente.
- **Offline de bibliotecas externas**: o código do app fica salvo; bibliotecas que o app baixa de CDN (esm.sh, Tailwind CDN) vêm do cache do navegador depois do primeiro uso, sem garantia em todo aparelho.
- **Câmera/microfone em iframe isolado** dependem do navegador aceitar a delegação; não testado em aparelho real.
- **App não publicado no celular**: depois do QR, as atualizações automáticas no celular precisam que o Laércio esteja logado no vertal.dev nesse celular, ou que o app esteja publicado; senão, é só ler um QR novo.
- **Firefox no computador** não instala PWA: mostramos para usar Chrome, Edge ou Safari.
- **Remover** em Meus apps limpa o app do aparelho; o ícone na tela inicial sai pelo sistema (segurar o ícone → Desinstalar).

## Rollback

- Sem deploy de código: `VITE_VERTAL_APPS_INSTALL=false` em `.env.production` (build do Workers) e/ou `VERTAL_APPS_INSTALL_ENABLED=""` no `wrangler.jsonc`.
- Total: reverter o squash do PR. Não há tabela nem migração para desfazer.

## Arquivos

- `src/lib/vertalApps/` — `core.ts`, `bridge.ts`, `flags.ts`, `i18n.ts`, `snapshot.ts`, `launcher.ts`, `head.ts`, `codeStore.ts`
- `src/vertal-apps/` — `VertalAppsRoot.tsx`, `AppShell.tsx`, `MyApps.tsx`, `InstallLauncher.tsx`, `PermissionsList.tsx`, `CodeStorage.tsx`, `installPrompt.ts`
- `worker/vertalAppsRoutes.ts` (+ linhas novas em `worker/index.ts`)
- `src/main.tsx`: linhas novas + a linha do `render` ganhou o ramo `IS_VERTAL_APP` (falso com a flag desligada, então o comportamento é o mesmo)
- Testes: `src/test/vertal-apps-install.test.ts`, `src/test/vertal-apps-code-store.test.ts`, `worker/vertalAppsRoutes.test.ts`
