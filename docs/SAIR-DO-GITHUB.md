# Sair do GitHub — vertaldev publicado pelo GitMoon

Objetivo: o código do Vertal Dev vive no GitMoon (`kuboprotocol/vertal-dev`), quem publica o vertal.dev é o
**GitMoon Action** (serviço `gitmoon-action` no Railway, projeto Gitmoom) e o GitHub fica só como cópia de segurança.

## Etapa A — transição (em andamento, 20/12/2026)

- **Espelho GitHub → GitMoon**: o repositório `vertal-dev` do GitMoon tem um espelho de entrada (pull mirror) de
  `https://github.com/kuboprotocol/vertaldev`, a cada 15 minutos, sem apagar branches (prune desligado).
  Para trazer na hora: aba **Mirrors** do repositório no GitMoon → **Sync now**.
- **Publicação**: `.gitmoom/workflows/publicar.yml`. Cada push na `main` do GitMoon roda:
  1. Banco: `supabase db push --dry-run` (só confere; o banco recebe as migrações pela integração Supabase do GitHub).
  2. Site: `npm ci` → `npm run build:cloudflare` → `wrangler deploy` no Worker `vertaldev`.
  O modo vem da variável `VAR_VERTAL_PUBLISH_MODE` do motor: vazio/`teste` = versão enviada sem tráfego;
  `publicar` = vai ao ar. Migrações só são aplicadas com `VAR_VERTAL_MIGRATIONS=aplicar` e uma conexão com escrita.
- **Verificação**: `.gitmoom/workflows/verificar.yml` (typecheck + Vitest), depois de cada push na `main`.
- O Cloudflare Workers Builds (deploy automático a partir do GitHub) é desligado quando o GitMoon passa a publicar,
  para não haver duas origens pondo versões diferentes no ar.
- O motor só roda workflows de push na `main` (`ENGINE_PUSH_BRANCHES=main`), para o espelho não baixar o código a
  cada branch que ele mover.

Enquanto durar a etapa A, os pull requests continuam no GitHub; o que entra na `main` de lá chega ao GitMoon em até
15 minutos e o GitMoon publica.

## Etapa B — tudo pelo GitMoon (próxima rodada)

1. **Agentes mesclam direto no GitMoon**: branches e pull requests em `gitmoon.dev/kuboprotocol/vertal-dev`
   (API `/api/v1/repos/{repo}/pulls`, MCP do GitMoon). Nenhum PR novo no GitHub.
2. **Inverter o espelho**: desligar o pull mirror e criar um **push mirror** GitMoon → GitHub (o GitHub vira cópia).
   Precisa de um token do GitHub com escrita só neste repositório.
3. **Portar o que ainda roda no GitHub Actions** (abaixo) para `.gitmoom/workflows`, um por vez, e desligar o do
   GitHub só depois que o do GitMoon passar uma vez.
4. **Checagem de pull request no motor**: pronto desde 21/12 (gitmoom PR #97). O motor roda `on: pull_request` dos
   PRs do GitMoon (sem segredos). Vale quando os PRs do vertaldev passarem a ser abertos no GitMoon (passo 1);
   enquanto os PRs forem no GitHub, as checagens de PR de lá continuam.
5. **Agendamentos**: pronto desde 21/12 (gitmoom PR #97). `on: schedule` com cron em UTC, lido da `main`.

### Workflows do vertaldev no GitHub Actions (28)

| Workflow | Situação |
| --- | --- |
| `ci.yml` (typecheck, testes, preview-health) | Portado: `verificar.yml` (typecheck + Vitest) e `verificar-e2e.yml` (redirect-loop no Chromium e Firefox), em push na main. Checagem de PR fica no GitHub enquanto os PRs forem lá. |
| `vitest.yml` | Portado: `verificar.yml`. Idem. |
| `e2e.yml` (job playwright) | Portado: `verificar-e2e.yml` (suíte principal no Chromium). Os jobs redirect-hash/fuzz/cross-browser ficam no GitHub por enquanto. |
| Cloudflare Workers Builds (fora do Actions) | Substituído por `publicar.yml`. |
| `deploy.yml` (Edge Functions do Supabase) | A portar: precisa de um token do Supabase com deploy de funções no motor. |
| `game-publish.yml` (agendado, ~10 min) | A portar: o executor se autentica na fila do Vertal com o token OIDC do GitHub Actions; precisa de outra forma de autenticação no `creative-router` (ex.: token do motor) e deploy da função. |
| `secret-scan.yml` (TruffleHog, também agendado) | Portado: `secret-scan.yml` (push na main + segunda 06:23 UTC, histórico inteiro). |
| `indexnow.yml` | Portado: `sitemap-indexnow.yml`. A API do Bing (opcional) só roda com `SECRET_BING_WEBMASTER_API_KEY` no motor. |
| `post-migration-security.yml`, `env-check.yml`, `rerun-concurrency.yml` | A portar: usam segredos do Supabase. |
| `preflight-fuzz.yml`, `wgsl-sanitizer.yml`, `redirect-loop-ci.yml` | A portar: a imagem do motor já tem Deno e as bibliotecas do Playwright (21/12). |
| `bullets-ci.yml`, `verify-deploy-configs.yml`, `verify-fc-summary.yml`, `chain-studio.yml`, `trade-ai-security.yml`, `vertal-chat-extension.yml`, `vertal-code-ai-guard.yml`, `regression-test-note.yml` | A portar (scripts de verificação). |
| `vertal-dev-android.yml`, `vertal-node-android.yml`, `vertal-node-capacitor.yml`, `vertal-node-emulator-test.yml` | A portar: precisam de Android SDK/emulador (imagem própria). |
| `kubo-agent-release.yml` | A portar: assinatura Apple/Windows; provavelmente fica num executor próprio. |
| `apply-branch-protection.yml`, `branch-protection.yml` | Deixam de existir: no GitMoon a proteção de branch é regra do próprio repositório. |

### Outros repositórios que ainda usam GitHub Actions (levantamento de 20/12/2026)

| Repositório | Workflows ativos | Observação |
| --- | --- | --- |
| `kuboprotocol/gitmoom` (o próprio GitMoon) | 6 | Privado; o orçamento do Actions acabou em 20/12 e o CI parou. Primeiro da fila. |
| `kuboprotocol/vertal` | 6 | Privado. |
| `kuboprotocol/Vertal2Kubo` | 5 | Privado. |
| `kuboprotocol/automatisch` | 5 | Público. |
| `kuboprotocol/splittpecas` | 3 | Privado. |
| `kuboprotocol/maria-pay` | 3 | Público. |
| `kuboprotocol/vertal-ai-grid` | 2 | Privado. |
| `kuboprotocol/gitmoon-contracts` | 2 | Público. |
| `kuboprotocol/MusKAI`, `dona-maria`, `VERTAL-COMPANY`, `vertaldephin.Knowledge-API`, `dona-maria-pix` | 1 cada | |

Ordem no motor: os workflows de um push rodam em ordem alfabética do arquivo, um por vez. Por isso
`publicar.yml` vem primeiro e os outros têm nomes que caem depois dele (`secret-scan`, `sitemap-indexnow`,
`verificar-e2e`, `verificar`).

Custo: o vertaldev é público, e o GitHub Actions não cobra minutos de repositório público. O que gasta orçamento
são os privados (gitmoom, vertal, Vertal2Kubo, splittpecas, vertal-ai-grid...), que vêm antes na fila.

Regras que valem em todas as etapas: nenhum segredo em arquivo do repositório (o motor lê `SECRET_<NOME>` do
Railway); a conexão do banco do motor é só leitura; nada é apagado no GitHub.
