# Vibe Code · Preview com variáveis/servidor + continuidade do trabalho (2026-12-07)

Relato do Laércio (07/12 21:46): "Ao integrar rota do servidor no SunKAI está dando erro no preview… o chat que está
implantando mais demora e perde o que está implementando". Ampliado às 21:57: a correção vale para QUALQUER app/landing
feita no Vibe Code ou pelo Vertal Chat.

## Bug 1 — Preview quebrava com "supabaseUrl is required"

**Causa:** o Preview instantâneo (srcdoc + esbuild-wasm, PR #415/#416) definia `import.meta.env` só com
MODE/DEV/PROD. Todo `import.meta.env.VITE_*` / `process.env.NEXT_PUBLIC_*` virava `undefined`; um SDK criado no
carregamento do módulo (Supabase `createClient("", "")`, Firebase `getAuth`) derrubava o app inteiro, e o erro ia para a
fila "Corrigir erros" como se fosse bug do código.

**Correção (`src/lib/vibePreview/env.ts`, `vaultEnv.ts`, `bundle.ts`, `buildPreview.ts`, `VibeInstantPreview.tsx`):**
- Valores reais: `.env`, `.env.local`, `.env.development(.local)` do projeto + variáveis PÚBLICAS guardadas no Cofre de
  segredos (nova ação `kubo-secrets` `public_env`, só nomes `VITE_|NEXT_PUBLIC_|REACT_APP_|PUBLIC_|EXPO_PUBLIC_|GATSBY_`;
  segredo de servidor nunca sai). `import.meta.env` e `process.env` recebem as mesmas variáveis.
- Variável de configuração que falta (URL, KEY, ID, DOMAIN…) recebe substituto **só no Preview**
  (`https://preview-sem-backend.vertal.invalid` / `preview-sem-backend`): a tela abre; chamadas ao servidor falham na hora.
  Texto comum (título, slogan) fica sem valor para o app usar o próprio padrão. App publicado (/app/<id>) recebe só valores
  reais (.env), nunca substituto.
- Faixa no topo do Preview diz quais variáveis faltam e quais rotas de servidor não rodam ali.
- Erro de configuração/servidor ausente (supabaseUrl/Key, Firebase invalid-api-key, VITE_…, falha de rede com rota de
  servidor) vira `vibe-preview-notice`: aviso amigável e **não** entra na fila de correções do agente.
- Rotas de servidor (supabase/functions, api/, server/, Express, app/api/*/route.ts) são detectadas; quando o sandbox
  completo (E2B "Avançado") estiver configurado, o Preview troca para ele sozinho (uma vez por projeto). Hoje o E2B
  não está configurado em produção (sem E2B_API_KEY), então fica o aviso.
- Projetos sem `<script type=module>`: estilo Next (`app/page.tsx`, `pages/index.tsx`, shims leves de next/link,
  next/image, next/navigation, next/router, next/head, next/script, next/dynamic, next/font/*, alias `@/` na raiz),
  CRA (`public/index.html` + `src/index.js`, JSX em `.js`) e só `src/main.tsx`.
- Testes: `src/test/vibe-preview-template-matrix.test.ts` (roda o app num DOM: React/Vite, Vite+Supabase sem/com .env,
  Vite+API/Express, landing estática, estilo Next, Vite+Firebase, CRA) e `src/test/vibe-preview-env.test.ts`.

## Bug 2 — o chat demorava e perdia o que estava implementando

**Causas (medidas no banco, conversa do chat b6221e12):**
1. Pelo Vertal Chat o Vibe Code roda em "preview": os arquivos ficam PARA REVISAR (passos `diff`), não vão para o cofre.
   No pedido seguinte o agente lia só o cofre → refazia tudo (3 arquivos 2×, depois 16 do zero).
2. Na 3ª volta o chat abriu outra conversa do Vibe Code (op "start" sem projectId) → sem projeto, o app foi "montado" do
   zero e o "Aplicar" gravou no projeto ativo velho do navegador.
3. "Aplicar" no Vibe Code só pegava os arquivos da última mensagem.

**Correção (`supabase/functions/_shared/vibeContinuity.ts` + `vibeContinuityStore.ts`, 4 linhas `VIBE_CONTINUITY` no
`vibe-code-agent`):**
- `VERTAL_VIBE_STAGED_CARRY`: preparados e não aplicados da conversa viram ponto de partida (read_file lê a versão
  preparada, a entrega inclui todos, o caminho rápido "app novo" não recria do zero). Some só com Aplicar ou pedido de
  descartar. Como a última mensagem traz tudo, o "Aplicar" grava o conjunto inteiro.
- `VERTAL_CHAT_HANDOFF_REUSE`: pedido do chat sem conversa, da mesma conversa do chat que já delegou para um projeto
  (≤12 h), continua naquela conversa/projeto (evento `conversation` para o cartão do chat), exceto pedido de app novo.
- `VERTAL_VIBE_ENV_WIRING`: regra em mensagem separada (código que não quebra sem variáveis; servidor honesto) e
  `.env.example` automático com as variáveis públicas que o código lê e o projeto não declara.
- Teste: `src/test/vibe-continuity.test.ts`.

## Rollback (sem deploy)
Secret avulso ou chave no `VERTAL_GPU_CONFIG` = `"false"`: `VERTAL_VIBE_STAGED_CARRY`, `VERTAL_CHAT_HANDOFF_REUSE`,
`VERTAL_VIBE_ENV_WIRING`. Preview: reverter o squash (só front) ou `VITE_VIBE_INSTANT_PREVIEW=false`.
