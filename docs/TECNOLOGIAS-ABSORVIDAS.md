# Tecnologias absorvidas · do Vertal Game Kit para todo o Vertal Dev

Pedido do Laércio (2026-12-10 12:16 BRT): "integrando também ao Vertal Dev as tecnologias que vamos criando e absorvendo".
Regra: o que nasce no Game Kit e serve para qualquer app vira recurso de todos os apps do Vibe Code e do Vertal Chat,
com as cotas e os preços que já existem (nenhum preço novo), atrás de interruptor do admin e sem mexer no motor de jogo.

## O que já foi absorvido (Fase 7, 2026-12-10)

| Tecnologia do kit | Origem no kit | Onde vive agora (apps) | Cota / preço | Desligar sem deploy |
| --- | --- | --- | --- | --- |
| **QA visual por visão própria** (Vertal Omni, confiança + gravidade, só grave+certo vai para "Corrigir erros") | `game_qa` (`_shared/vibeGameKit/qa.ts`, `qaServer.ts`, v3.6–3.6.2) | `creative-router` tool **`app_qa`** (`_shared/vibeAppKit/appQa.ts`, `appQaServer.ts`); Preview do Vibe Code: selo **QA visual** + botão **Checar visual** (`src/components/vibe-preview/AppVisualQa.tsx`, `src/lib/appQa/*`) | `app_qa_vision` 12 rodadas/dia (até 4 telas cada); grátis em créditos; reserva paga só com `VERTAL_VGK_QA_PAID_FALLBACK=1` (conta em `qa_vision_paid`) | `VERTAL_VGK_KILL` += `app_qa`; `VERTAL_VIBE_APP_QA_ENABLED=false`; cliente `VITE_VIBE_APP_QA=false` |
| **Fatos da cena no prompt** (o motor diz o que é normal; o filtro descarta o que os fatos desmentem) | `frameContext()` + `knownFalsePositive` (v3.6.2) | O Preview mede o DOM em 390 px e 1440 px (largura que estoura, contraste, texto sobre texto, texto < 11 px, imagem quebrada, tela vazia) e manda com cada tela; achados medidos já viram itens grátis (sem cota); "rolagem lateral" que o DOM mediu 0 px é descartada | — | idem |
| **Regra Hallmark no QA** | — (regra de design do Laércio, 2026-11-28) | categoria `ai_look` ("parece feito por IA"): só vai sozinha para "Corrigir erros" com confiança ≥ 0,85 | — | idem |
| **Vozes prontas do Vertal + dublagem** (Kokoro-82M, Apache-2.0; en / pt-BR / es) | Asset Studio `voices.ts` + `dubs.ts` (v3.1–3.6) | Narração em qualquer app: o agente escreve `src/narration.ts` (falas por língua, mesmos ids); o Vertal grava e escreve `src/narration.audio.ts` + `src/lib/vertalNarration.ts` (`narrate`, `narrateAll`, `readAloud`, `stopNarration`, `narrationLangs`, `setNarrationLang`, `onNarration`; sem gravação = voz do aparelho) — `_shared/vibeAppKit/narration.ts`, `narrationStep.ts` | `voice_lines` (300 falas/dia, a mesma dos jogos); preço da voz do chat (1 crédito / 1.500 caracteres); áudio em `kubo-music/app-voices/<usuário>/<projeto>/<língua>/` | `VERTAL_VGK_KILL` += `narration` (ou `voices`); `VERTAL_VIBE_APP_NARRATION_ENABLED=false` |
| **Export Android (APK + AAB) e PC (Electron)** | `scripts/game-publish/android.mjs` + `runner.mjs` (v3.4) | Mesmo botão **Exportar Android** / aba **Versão para PC** em `/publicar-jogo`: projeto que não é jogo sai como **app** (`target.kind = "app"`: Android gira com o aparelho, barra de status, voltar do sistema = histórico do app, pacote `dev.vertal.apps.*`; janela de app 1280×800 no PC) | `build_android` 3/dia, `build_desktop` 3/dia; sem crédito (executor do GitHub) | `VERTAL_VGK_KILL` += `android` / `desktop` |
| **Colisão 3D** (ninguém atravessa árvore, parede, casa, móvel; fase 7b, 2026-12-10) | motor v3.8.1 `engine/collision.ts` (grade espacial, deslize da cápsula, A*, ponto livre) + checagem "alguém dentro de um sólido" no self-test | Apps 3D do Vibe Code (three.js / React Three Fiber / Babylon): o Vertal escreve `src/lib/vertalCollision.ts` (`VertalColliders`: `addCircle`/`addBox`/`addBox3`, `move`, `path`, `freeSpot`; `checkOverlaps` → `[collision] …` no "Corrigir erros") quando o pedido é 3D com movimento ou o app importa; mesma geometria lida do template (sem cópia) — `_shared/vibeAppKit/collision3d.ts`; regra do Vertal Chat | sem cota, sem crédito (roda no aparelho) | — (só entra quando pedido/importado) |
| **Vertal Chat** | `GAME_KIT_CHAT_RULES`, `game_publish` | `APP_KIT_CHAT_RULES` (`_shared/vibeAppKit/chat.ts`) entra só quando a conversa fala de narração / ler em voz alta / QA visual; `game_publish` reconhece "app no celular/Android/PC" | — | — |

Sem migration: as cotas novas usam a tabela/função `vgk_daily_usage` / `vgk_quota_take` que já existem (a coluna `feature` é texto).

## Checklist para promover uma tecnologia nova do Game Kit

Quando uma fase do kit criar algo que não depende de 3D/história, antes de fechar a fase:

1. **Serve para app comum?** (QA, voz, áudio, export, online/salvar na nuvem, conquistas, telemetria com consentimento, qualidade por aparelho, offline.) Se sim, anote aqui com a origem.
2. **Separe a lógica pura** num módulo de `_shared/vibeAppKit/` (ou reaproveite o do kit importando, sem copiar) e deixe o motor (`templates/vibe-game-3d`) intocado.
3. **Cota e preço**: reutilize a cota do kit ou crie uma chave nova em `VGK_QUOTA_DEFAULTS` (sem migration); nada de preço novo sem o "sim" do Laércio.
4. **Interruptor**: uma palavra nova em `VERTAL_VGK_KILL` + flag `VERTAL_VIBE_APP_<X>_ENABLED` (vazio = todos, `false` = ninguém).
5. **Onde o usuário vê**: Preview do Vibe Code, prompt do agente (só quando o pedido pede), regra curta do Vertal Chat (só quando a conversa fala do assunto).
6. **Teste** em `src/test/vibe-app-kit.test.ts` e um teste ao vivo com usuário comum (não admin) num app pequeno, apagando os dados no fim.
7. **Marcador** `VIBE_GAME_KIT fase N` nas linhas novas do motor do Vibe Code / Chat (o guard do motor aceita só linhas marcadas).

## Ainda não absorvido (candidatos)

- Serviços online do kit (save na nuvem, conquistas, placar, estatísticas com consentimento — `vgk_*`) como backend pronto para apps.
- Qualidade por aparelho / resolução dinâmica (v3.7) para apps com canvas/WebGL.
- Pacote offline (`bundleProject(..., { inlineCdn })`) também para apps exportados (hoje o APK/PC de um app comum carrega as bibliotecas do esm.sh e precisa de internet).
- Publicar app comum no itch.io (o envio já funciona com qualquer zip HTML5; falta só o texto da tela).
