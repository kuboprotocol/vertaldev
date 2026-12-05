# Regression tests for bug fixes (vertaldev)

Rule: **every bug fix in this repo ships with a test that reproduces the bug.** The test fails on the code
before the fix and passes after it, so the same bug cannot come back silently.

## How

1. Reproduce the bug in a test first (red), then fix the code (green).
2. Use the runner the code already uses:
   - Frontend, shared modules and scripts: **Vitest** (`npm test`, files in `src/test/` or next to the code as
     `*.test.ts(x)`). Edge-function logic should live in pure modules under `supabase/functions/_shared/` so
     Vitest can import it (see `src/test/vertal-hallmark-design.test.ts` for the pattern).
   - Edge functions that need Deno APIs: **Deno test** (`deno test` next to the function).
   - User flows across pages: **Playwright** (`e2e/`), only when a unit test cannot reproduce it.
3. Name the test after the bug ("does not charge twice when the request is retried"), not after the fix.
4. Keep the test small: the smallest input that showed the bug.

## When a test is not practical

Some bugs only show up in production integrations (a third-party API, a device, a payment provider). Then the
PR description says why there is no automated test and gives the exact manual check, and the logic that *can*
be isolated still gets a unit test.

## Checklist

The PR template (`.github/pull_request_template.md`) has a checkbox "bug fix includes a regression test". The
`Regression test note` workflow (`.github/workflows/regression-test-note.yml`) leaves a **non-blocking** notice
on PRs whose title starts with `fix` but change no test file. It never fails and is not a required check.

The same rule is given to the Vibe Code / Vertal Chat agents for users' apps (see `docs/VERTAL-KARPATHY-RULES.md`,
rule 5), behind `VERTAL_KARPATHY_RULES_ENABLED`.

## Regressions log (examples)

- Vibe Code fast build, live retest 2026-11-30: `App.tsx` imported `./components/AiPanel` but the file was never
  generated (answer with `.jsx` / other case / no `src/` / `AiPanel/index.tsx` was discarded) →
  `src/test/vibe-fast-build.test.ts` › "missing imports: AiPanel regression (live 30/11)" (one test per path shape,
  second round, stub that compiles, case fix of the import, final check falls back).
- Same retest: false "delimitador ']' sem par" on a valid `src/lib/ai.ts` (regex with backticks) →
  "syntax verifier false positive (live 30/11, src/lib/ai.ts)", fixture `src/test/fixtures/vibe-fast-live-ai-ts.txt`.
- Vertal Chat, 2026-11-30 (persona v2.1 live): "compra um domínio pra mim" answered "Quer que eu siga com a compra?"
  (the chat can't buy domains) and sometimes recommended Cloudflare Registrar → `src/test/vertal-domain-desk.test.ts`
  › "não indica Cloudflare/GoDaddy e não pede…" (reply ends with the "Comprar domínio" button to `/domains?tab=buy`).
- VERTAL FLOW AI (/builder), 2026-11-30: "compra um domínio pra mim" / "quero comprar vertalteste.com.br" generated a
  fake domain-registration app → `src/test/vertal-builder-domain.test.ts` › "/builder: compra de domínio não vira app"
  (no code, estimate, "Comprar domínio →" button; "cria um app de busca de domínios" still builds the app).
- Vertal Chat, same day: the reply opened with "Não consigo registrar o domínio por você —" and the closing line said
  the same → same file › "sem repetir \"Não consigo registrar o domínio por você —\"".
- VERTAL FLOW AI (/builder), 2026-12-04 (follow-up to #408): if the screen remounted or the page reloaded before
  the project's first save, the conversation and code were gone (empty builder) and the initial prompt could be sent
  again → `src/test/builder-draft-survives-remount.test.tsx` › "remonta no meio da resposta: mesma conversa, texto
  parcial na tela, pedido inicial NÃO é reenviado" (also: new history entry starts empty; first save goes to
  `/builder/<id>` without reloading from the DB; `/builder/<id>` reloaded mid-reply keeps the partial text).
- Vertal Domains, compra (Entri Sell → GoDaddy), 2026-12-04: login com `?redirect=/domains?...` caía em /dashboard;
  a volta da Entri (`result=success`, `domain=` duplicado) mostrava a busca vazia; o domínio pago não aparecia em Mine
  quando o onSuccess se perdia (janela da GoDaddy fechou em branco) → `src/test/entri-sync.test.ts` (sync com
  `GET /sell/domains?userId=`, `/domains` liberado no login) e `src/test/entri-sell.test.ts` › "reads Entri's return URL".
- Vibe Code · Arquivos (Android), 2026-12-05: escolher uma foto escondia a aba e, ao voltar, a versão nova do site
  (deploy) recarregava a página e o anexo sumia (o PR #428 já tinha corrigido isso no Vertal Chat) →
  `src/test/vibe-files-android-reload.test.tsx` › "deploy novo com o seletor aberto e com a foto na faixa: não
  recarrega; recarrega só depois do envio e da resposta" (também: cancel solta, travas do chat e do Vibe separadas,
  foto "1000012345" vira ".jpg").
- Pedaço velho depois de um deploy (vertal.dev), 2026-12-05: com a aba aberta antes do deploy, abrir o visualizador
  em Vibe Code / Vertal Chat "Meus arquivos" derrubava a tela com "Failed to fetch dynamically imported module
  …/js/ChatFileViewer-DO2X5L3Q.js" (hash da versão anterior, que não existe mais) →
  `src/test/stale-chunk-after-deploy.test.tsx` › "página livre: recarrega UMA vez…" (também: sem loop quando já
  recarregou; com seletor aberto / anexo / Vibe Code respondendo não recarrega, tenta de novo uma vez e mostra
  "Nova versão disponível — recarregar"; erro real ainda vai ao ErrorBoundary; nenhum arquivo usa o `lazy` do React
  direto). Código: `src/lib/staleChunk.ts`, `src/lib/lazyWithRetry.ts`, `src/components/StaleVersionNotice.tsx`.
- Mesmo dia, depois do PR #433: no Firefox um reload da página cortava os imports em andamento ("error loading
  dynamically imported module") e o novo handler recarregava de novo, abortando o reload (e2e
  `redirect-loop.spec.ts` › NS_BINDING_ABORTED) → `src/test/stale-chunk-after-deploy.test.tsx` › "reload/navegação
  corta o import (pedaço ainda existe): NÃO recarrega de novo" e "página saindo (pagehide)…". Agora só recarrega
  quando o servidor confirma que o pedaço sumiu (404/HTML).
