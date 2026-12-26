# Checagens do vertaldev no GitMoon (no lugar do GitHub Actions)

As checagens que o GitHub Actions fazia em cada PR e em cada push na `main` agora rodam no **GitMoon Action**
(motor do GitMoon, serviço `gitmoon-action` no Railway), a partir de `.gitmoom/workflows/`.

## Como funciona

1. O PR continua sendo aberto no GitHub (`kuboprotocol/vertaldev`).
2. O espelho do GitMoon (pull mirror, a cada 15 min) traz o branch do PR para `kuboprotocol/vertal-dev` no GitMoon.
3. O motor recebe o push do branch (`ENGINE_PUSH_BRANCHES` inclui `kuboprotocol/vertal-dev=**`) e roda:
   - `secret-scan.yml` — TruffleHog nos commits novos (antes: `secret-scan.yml` do GitHub)
   - `verificar-checagens.yml` — render.yaml, WGSL sanitizer, preflight CORS fuzz, verify-fc-summary, env-check,
     lint de segurança das migrations, Trade AI (segredos + npm audit), Chain Studio (templates + Foundry),
     extensão do Vertal Chat, guarda do Vertal Code AI e nota de teste de regressão
   - `verificar-e2e.yml` — Playwright (suíte principal, redirect-loop, redirect-cache: hash, fuzz e Firefox)
   - `verificar.yml` — `tsc --noEmit` + Vitest inteiro
4. Cada workflow vira um **status no commit** do GitMoon, no mesmo SHA do commit do GitHub.

Na `main`, os mesmos workflows rodam depois de `publicar.yml` (o motor roda os workflows em ordem alfabética, e a
publicação da main passa na frente das checagens de branch na fila).

## Ver o resultado antes do merge (agentes e pessoas)

- Painel: https://gitmoon.dev/dashboard/actions (repositório `vertal-dev`).
- API do GitMoon, com uma chave que leia o repositório (`repo:read`):

```bash
curl -s -H "Authorization: Bearer $GITMOON_API_KEY" \
  "https://gitmoon.dev/api/v1/repos/kuboprotocol%2Fvertal-dev/commits/$SHA/status"
```

  `state` = `success` | `failure` | `pending`; `statuses[]` traz um item por workflow (`context` = nome do workflow).
- Regra para os agentes: antes de fazer merge de um PR no GitHub, esperar o espelho trazer o SHA (até ~15 min) e só
  fazer merge com todos os status `success` no GitMoon.

## O que ainda fica no GitHub

- Workflows que dependem do próprio GitHub (proteção de branch, comentários em PR) foram desativados, não apagados.
- Diferenças conhecidas: o motor não filtra por `paths` (tudo roda em todo push), roda só Deno 2.x (o GitHub rodava
  1.x, 2.x e canary no WGSL) e não tem WebKit (o redirect-cache roda no Firefox).
- A nota de teste de regressão usa o nome do branch (`fix/...`), não o título do PR.
