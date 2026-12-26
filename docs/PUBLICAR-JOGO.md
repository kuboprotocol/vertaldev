# Publicar jogo · itch.io + Steam + versão para PC (2026-12-08)

Pedido do Laércio: quem cria um jogo no Vertal Chat ou no Vibe Code publica no itch.io e na Steam.
Ligado **para todos** desde 10/12/2026 (antes só a conta do Laércio), com cota diária por usuário e interruptor por recurso
(ver "Cotas e interruptores" abaixo e docs/VERTAL-GAME-KIT.md → Rollout para todos).

## Onde aparece

- Tela **/publicar-jogo** (`src/pages/GamePublishPage.tsx`), abas itch.io · Steam · Versão para PC, textos pt-BR/en/es
  (Ajustes → idioma, ou `?lang=`). Também em **/connectors/itchio/setup** (abre na aba itch.io).
- Botão **"Publicar jogo"** na linha das abas do projeto no Vibe Code (`PublishGameButton`).
- Vertal Chat: ferramenta `game_publish` (`status` | `open`), só entra no prompt quando a conversa fala de publicar
  jogo / itch.io / Steam e a conta está liberada (`_shared/gamePublish/chatTool.ts`). Nunca pede senha/chave no chat.

## Como funciona

1. A tela monta o pacote HTML5 do projeto **no navegador**, pelo mesmo caminho do Preview instantâneo
   (cofre `vibe_project_files` ou `projects.generated_code`; React/Vite empacotado com esbuild-wasm), sem o runtime
   do Preview, e zipa com `index.html` na raiz (`src/lib/gamePublish/buildGame.ts`). Pacotes npm continuam vindo do
   esm.sh e o Tailwind do CDN: o jogo precisa de internet (inclusive a versão de PC).
2. Sobe o zip para o bucket privado `game-publish` (URL assinada) e cria o envio (`game_publish_jobs`).
3. O **executor** (`.github/workflows/game-publish.yml` + `scripts/game-publish/runner.mjs`, GitHub Actions) pega o
   envio, autenticado **só pelo token OIDC** do próprio workflow na `main` (sem segredo compartilhado; o servidor
   confere assinatura RS256 pelo JWKS do GitHub, repositório, ref, arquivo do workflow e evento —
   `_shared/gamePublish/oidc.ts`).
   - **itch.io**: `butler push <pasta> usuario/jogo:html5 --if-changed [--userversion]` com a chave de API do usuário.
   - **Steam**: Electron 33.2.1 (zips oficiais, sem compilar) para Windows (`<Nome>.exe`), Linux (`<Nome>`, script que
     chama `<Nome>-bin --no-sandbox`) e macOS (`<Nome>.app`, x64, não assinado); VDFs `app_build`/`depot_build` gerados no
     servidor (`steamVdfs`); `steamcmd +login usuario senha [código] +run_app_build`. Se a Steam pedir Steam Guard, o
     envio fica "Esperando o código", a tela mostra o campo e o executor espera até 10 min.
   - **PC**: as três versões Electron em zip no bucket privado; a tela dá links assinados (1 h).
4. Repositório público: o executor faz `::add-mask::` de chave, usuário, senha, código, título e alvo antes de qualquer
   saída e só imprime resumos já mascarados. Nenhum artefato do GitHub é criado.

Sem `game_publish_github_token` no Vault, o workflow roda pelo **agendamento** (a cada 10 min; o GitHub costuma atrasar).
Com ele, o servidor dispara o workflow na hora (`workflow_dispatch` com `job_id`).

## Segredos e dados

| O quê | Onde | Quanto tempo |
| --- | --- | --- |
| Chave de API do itch.io | `game_publish_accounts.secret` (AES-GCM, `CONNECTOR_ENC_KEY`) | até "Desconectar" |
| App ID, Depot IDs, usuário de build da Steam | `game_publish_accounts.meta` | até "Esquecer" |
| Senha da Steam | `game_publish_jobs.login_secret` (cifrada) | só o envio; apagada no fim ou em 30 min |
| Código Steam Guard | `game_publish_jobs.guard_secret` (cifrado) | uso único (apagado ao ser lido) |

Tabelas sem nenhum acesso para `anon`/`authenticated` (só o servidor). Migration aditiva
`20261209010000_game_publish.sql` (2 tabelas, bucket privado `game-publish` com limite de 200 MB por arquivo,
função `get_game_publish_config()` só para service role).

## Flags e rollback

Servidor (o primeiro com valor vence): segredo avulso / chave no `VERTAL_GPU_CONFIG` → Supabase Vault → padrão.

| Chave (env/`VERTAL_GPU_CONFIG`) | Vault | Efeito |
| --- | --- | --- |
| `VERTAL_GAME_PUBLISH_ENABLED` | `game_publish_enabled` | vazio = **só o Laércio** (padrão); `false` = ninguém; `all` = todos |
| `VERTAL_GAME_PUBLISH_USER_IDS` | `game_publish_user_ids` | uuids; vazio = só o Laércio; `*` = todos |
| — | `game_publish_github_token` | token fine-grained para disparar o workflow na hora |

Cliente (`.env.production`, Workers Builds): `VITE_GAME_PUBLISH=true`, `VITE_GAME_PUBLISH_USER_IDS=<id do Laércio>`.

Rollback:
- esconder tudo: `VITE_GAME_PUBLISH=false` (deploy do Workers);
- desligar o servidor sem deploy: no SQL editor `select vault.create_secret('false', 'game_publish_enabled');`
  (ou `VERTAL_GAME_PUBLISH_ENABLED=false` no `VERTAL_GPU_CONFIG`);
- parar o executor: desativar o workflow "Publicar jogo (executor)" em Actions.

## O que o criador precisa fazer

- **itch.io**: gerar a chave em itch.io → Settings → API keys; criar a página do jogo (tipo HTML) no itch.io — o butler
  não cria página. No primeiro envio, marcar o arquivo como "This file will be played in the browser" e salvar.
- **Steam** (não existe OAuth de publicação): conta de parceiro Steamworks própria, taxa **Steam Direct US$ 100 por jogo**
  paga por ele à Valve, App ID + um Depot ID por sistema, uma conta Steam de build com permissão de publicar, e em
  Steamworks → Instalação → Opções de inicialização apontar para `<Nome>.exe`, `<Nome>` e `<Nome>.app` (a tela mostra).
  A branch padrão só se liga pelo site do Steamworks; o envio pode ligar uma branch como `beta`.

## Limites conhecidos

- Versões de PC: cada zip Electron tem ~100 MB. O limite **global** do Storage do projeto precisa ser ≥ 200 MB
  (Supabase → Storage → Settings, ou Management API `PATCH /v1/projects/<ref>/config/storage {fileSizeLimit}`); com 50 MB o
  envio falha em `upload windows 400 (... grande demais para o Storage)`. A migration `20261209050000_storage_explicit_limits`
  fixa 50 MB nos buckets que não tinham limite próprio, para que subir o global só afete o `game-publish` (e o `office-files`, 100 MB).

- itch.io OAuth não foi feito: o OAuth do itch.io só dá `profile:me` e não serve para enviar builds; e cadastrar o app
  OAuth exige a conta do itch.io do dono. O caminho por chave de API cobre o envio.
- "Entrar com a Steam" (OpenID 2.0) não foi feito: não ajuda a publicar (o SteamPipe usa a conta de build).
- Imagens binárias do projeto (png/jpg no cofre) não entram no pacote, como no Preview; SVG/JSON entram.
- macOS: app x64 sem assinatura/notarização.

## Web (link público) · PUBLISH_WEB_VAULT (2026-12-09)

Aba **Web** na tela /publicar-jogo: monta o HTML do projeto pelo mesmo caminho do Preview (`buildGamePackage`) e chama
`cloudflare-publish` com `{ project_id, html }`. O servidor só aceita `html` quando o projeto **não tem** `generated_code`,
**tem** arquivos no cofre (`vibe_project_files`) e a conta está liberada. Publica no Worker de sempre
(`https://vertal-<slug>-<id8>.<conta>.workers.dev`); publicar de novo atualiza o mesmo link.

| Chave (env/`VERTAL_GPU_CONFIG`) | Efeito |
| --- | --- |
| `VERTAL_PUBLISH_WEB_VAULT_ENABLED` | vazio = só o Laércio; `false` = ninguém; `all` = todos |
| `VERTAL_PUBLISH_WEB_VAULT_USER_IDS` | uuids; vazio = só o Laércio; `*` = todos |

Desligada = `cloudflare-publish` igual a antes (projeto sem `generated_code` → `no_code`).


## Android (2026-12-09)

Aba **Android** / botão **Exportar Android** no Vibe Code: o executor monta um APK (chave de teste, instala direto) e um AAB sem assinatura (para a Google Play, assinado pelo criador no Play Console) com o Android SDK do runner (`scripts/game-publish/android.mjs`). Nada é enviado para a Play; conta da Play (US$ 25) e chave de upload são do criador. Links de download assinados como na versão para PC.


## Cotas e interruptores (10/12/2026)

Por usuário por dia (UTC): PC 3, Android 3, Steam 5, itch.io 10, link web 20, teste online 20 (conta do Laércio 10×).
Passou do teto → `daily_quota` (429) e a tela explica que libera amanhã. Ajuste sem deploy: `VERTAL_VGK_QUOTAS` no
`VERTAL_GPU_CONFIG` (ex.: `{"build_android":5}`). Pausar um tipo de envio para todos: `VERTAL_VGK_KILL` = `desktop`, `android`,
`steam`, `itch`, `web` (lista; `all` = tudo) → `feature_paused` (503). Builds não cobram crédito (executor do GitHub).
Cada criador continua usando a própria conta: Steamworks (Steam Direct US$ 100 por jogo, pago por ele), chave de API do itch.io,
e conta/chave de upload da Google Play (o Vertal não envia nada para a Play).


## Apps comuns (fase 7, 2026-12-10)

O mesmo botão **Exportar Android** e a aba **Versão para PC** servem para qualquer app web do Vibe Code. A tela detecta se o
projeto é jogo (`isGame`); se não for, manda `app_kind: "app"` e o executor monta um app comum: Android sem tela cheia, gira com o
aparelho, voltar do sistema = histórico do app (`dev.vertal.apps.*`); no PC, janela de app 1280×800 com fundo branco. Mesmas cotas
(`build_android`, `build_desktop`) e interruptores. Ver docs/TECNOLOGIAS-ABSORVIDAS.md.

## Executor no GitMoon Action (2026-12-22)

O executor também roda no motor do GitMoon (`.gitmoom/workflows/game-publish.yml`, a cada 10 min), no lugar do
GitHub Actions. Ele se autentica no creative-router com o cabeçalho `x-vertal-game-runner-key`: a chave é o segredo
`GAME_PUBLISH_RUNNER_KEY` do motor e fica no Supabase Vault como `game_publish_runner_key` (lida por
`get_game_publish_config`). Fora do GitHub o executor não escreve `::add-mask::` (a linha mostraria o segredo);
todo segredo e nome do usuário vira `***` pelo próprio executor antes de qualquer saída.
