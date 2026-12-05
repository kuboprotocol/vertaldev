# Vibe Code · projeto da conversa + Preview instantâneo (2026-12-05)

Caso real: no celular, o Laércio pediu na conversa do **SunkAI** (projeto `6c8b09cb`) para colocar a logo na navbar.
O agente respondeu "Projeto vazio", recriou um app Vite+React do zero e gravou os 15 arquivos em **outro projeto**
(`36519244`). A aba **Preview** nunca mostrou nenhum app.

## Causas

| Bug | Causa raiz | Correção |
|-----|-----------|----------|
| B — arquivos no projeto errado | O cliente manda `projectId` do "projeto ativo" guardado no navegador (`kubo:workspace:v1`), mesmo quando a conversa aberta é de outro projeto. O `vibe-code-agent` confiava só no `body.projectId`. | Conversa que já tem `project_id` decide o projeto (se o usuário for dono). Passo no chat: "Projeto desta conversa". `_shared/vibeProjectBinding.ts` |
| A — "Projeto vazio" | O app salvo (`projects.generated_code`) só entrava como ponto de partida quando `origin === "vertal_chat"`. Pedido feito no próprio Vibe Code, com cofre vazio, ignorava o app. | Com a flag, cofre vazio + app salvo = ponto de partida para qualquer origem (o patch por trechos continua valendo). |
| C — Preview vazio | `VibeLivePreview` chamava `vibe-e2b-preview`, que clona um repo global (`GITHUB_REPO`) e não recebe `projectId`; os secrets `E2B_API_KEY/GITHUB_TOKEN/GITHUB_REPO` não existem (0 sessões em `vibe_sandbox_sessions`). | Preview instantâneo no navegador: lê o cofre (última versão de cada arquivo) ou o app salvo e mostra num iframe `srcdoc` com sandbox **sem** `allow-same-origin`. CSS/JS locais viram inline; Vite/React/TS é empacotado no navegador com esbuild-wasm (baixado sob demanda do unpkg) e pacotes npm do esm.sh (versões do `package.json`, React deduplicado). Tailwind via CDN. Erro do app → aviso em pt-BR na tela + fila "Corrigir erros". E2B só aparece como botão "Avançado" quando `vibe-e2b-preview` responde `{action:"status"} → available:true`; o Live Preview antigo nunca mais fica "rodando" sem endereço. |

## Flags

- Servidor (`VERTAL_GPU_CONFIG` ou secret avulso): `VERTAL_VIBE_PROJECT_BIND_ENABLED` (desligada por padrão),
  `VERTAL_VIBE_PROJECT_BIND_USER_IDS` (vazio = só a conta do Laércio; `"*"` = todos, decisão dele).
- Cliente (`.env.production`): `VITE_VIBE_INSTANT_PREVIEW=true`, `VITE_VIBE_INSTANT_PREVIEW_USER_IDS` (vazio = só ele; `"*"` = todos).

## Rollback

- Servidor sem deploy: `VERTAL_VIBE_PROJECT_BIND_ENABLED=false` no `VERTAL_GPU_CONFIG`.
- Cliente: `VITE_VIBE_INSTANT_PREVIEW=false` em `.env.production` (Workers Builds) — volta o Live Preview antigo.

## Motor (engine guard)

Só linhas novas marcadas (`VIBE_PROJECT_BIND`, `VIBE_INSTANT_PREVIEW`) em `vibe-code-agent/index.ts`,
`VibeCodeLayout.tsx` e `VibeLivePreview.tsx`, mais UMA linha trocada (lista fechada): a condição do ponto de partida.
Testes: `src/test/vibe-project-binding.test.ts`, `src/test/vibe-instant-preview.test.ts`.

## Limites conhecidos

- Imagens binárias importadas no código (png/jpg dentro de `src/`) viram string vazia no preview; SVG funciona.
- Variáveis `import.meta.env.VITE_*` do app ficam vazias no preview (o app deve tratar a falta delas).
- Sem `allow-same-origin`, `localStorage` do app é em memória (some ao recarregar o preview).
