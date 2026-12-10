# Vibe Code · correções do teste ao vivo do app Fabi (10/12/2026)

Achadas construindo o app "Fabi – Psic Chat IA" com o próprio Vertal.dev (Chat → Vibe Code, conta do Laércio).

| # | Erro | Reproduzir | Correção | Interruptor |
|---|------|-----------|----------|-------------|
| 1 | Build rápido entregou 6 telas vazias ("versão mínima") e a resposta disse que tudo estava pronto; auditoria de design deu 100/100 em esqueletos. | Pedido de app com 5 telas + SOS: plano com 14 arquivos sem `src/App.tsx`; App veio na 2ª rodada de "arquivos importados" e as 7 telas que ele importa ficaram sem rodada. | As 2 tentativas agora são por arquivo (até 5 rodadas no total); plano aceita até 18 arquivos e nunca corta package.json/index.html/main/App; esqueleto que sobrar é nomeado na resposta. `_shared/vibeFastBuild.ts`. | mesmo do Vibe rápido (VERTAL_VIBE_FAST_ENABLED) |
| 2 | Apps do Vibe Code nunca chegavam ao GitMoon. | Aplicar qualquer app do Vibe Code: `vibe_project_files` grava, `projects.generated_code` fica nulo e o `gitmoon-sync` pulava como `no_code`. | Resolvido no PR #603 (VIBE_GITMOON: gatilho `vibe_checkpoints_gitmoon_sync` a cada checkpoint do cofre). O autosave paralelo deste PR foi retirado para não sincronizar duas vezes. | `drop trigger if exists vibe_checkpoints_gitmoon_sync on public.vibe_checkpoints;` |

Testes: `src/test/vibe-fast-build.test.ts` (FABI_FIX).

Rótulos em inglês na moldura do Vibe Code (achado no mesmo teste) já foram corrigidos em paralelo pelo PR #597 (VIBE_UI_I18N).
