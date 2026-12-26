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

- Servidor (`VERTAL_GPU_CONFIG` ou secret avulso): `VERTAL_VIBE_PROJECT_BIND_ENABLED` (desligada por padrão;
  `true` = só a lista; `all`/`todos`/`*` = todos os usuários), `VERTAL_VIBE_PROJECT_BIND_USER_IDS` (vazio = só a
  conta do Laércio; `"*"` = todos). O projeto Supabase está no limite de 100 secrets, por isso "todos" usa o valor
  `all` no secret existente em vez de criar `_USER_IDS`.
- Cliente (`.env.production`): `VITE_VIBE_INSTANT_PREVIEW=true`, `VITE_VIBE_INSTANT_PREVIEW_USER_IDS` (vazio = só ele; `"*"` = todos).

## Rollback

Liberado para TODOS em 05/12/2026 (~07:30 BRT, aprovado pelo Laércio): secret avulso
`VERTAL_VIBE_PROJECT_BIND_ENABLED=all` + `VITE_VIBE_INSTANT_PREVIEW_USER_IDS=*` em `.env.production`.

- Servidor, sem deploy (secret avulso no Supabase, vence o `VERTAL_GPU_CONFIG`):
  - desligar para todos: `VERTAL_VIBE_PROJECT_BIND_ENABLED=false`;
  - voltar só para a conta do Laércio: `VERTAL_VIBE_PROJECT_BIND_ENABLED=true` (sem `_USER_IDS` = só `5441b397-7be8-44fc-87e8-8057fdb79a0e`).
- Cliente (`.env.production`, Workers Builds):
  - voltar só para ele: `VITE_VIBE_INSTANT_PREVIEW_USER_IDS=5441b397-7be8-44fc-87e8-8057fdb79a0e`;
  - desligar de vez: `VITE_VIBE_INSTANT_PREVIEW=false` — volta o Live Preview antigo.

## Motor (engine guard)

Só linhas novas marcadas (`VIBE_PROJECT_BIND`, `VIBE_INSTANT_PREVIEW`) em `vibe-code-agent/index.ts`,
`VibeCodeLayout.tsx` e `VibeLivePreview.tsx`, mais UMA linha trocada (lista fechada): a condição do ponto de partida.
Testes: `src/test/vibe-project-binding.test.ts`, `src/test/vibe-instant-preview.test.ts`.

## Limites conhecidos

- Imagens binárias importadas no código (png/jpg dentro de `src/`) viram string vazia no preview; SVG funciona.
- Variáveis do app: desde 07/12/2026 o preview usa .env do projeto + variáveis públicas do Cofre e substitutos só no preview; ver docs/VIBE-CODE-PREVIEW-AMBIENTE-E-CONTINUIDADE.md.
- Sem `allow-same-origin`, `localStorage` do app é em memória (some ao recarregar o preview).
