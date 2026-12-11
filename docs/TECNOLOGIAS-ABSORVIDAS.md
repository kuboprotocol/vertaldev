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

## Fase 8 (motor v3.9, 2026-12-10)

| Tecnologia do kit | Origem no kit | Onde vive agora (apps) | Cota / preço | Desligar sem deploy |
| --- | --- | --- | --- | --- |
| **Acessibilidade** (tamanho do texto, OpenDyslexic embutida, alto contraste, menos movimento, daltônicos, trocar teclas/botões do controle salvo por usuário, painel pronto) | v3.8 conforto + v3.9 fonte e controles (`engine/fonts.ts`, `input.ts`) | `src/lib/vertalAccess.ts` (`templates/vertal-app-kit/vertalAccess.ts` → `runtimes.generated.ts`; `_shared/vibeAppKit/appKit39.ts`) | sem cota, sem crédito (no aparelho) | `VERTAL_VGK_KILL` += `access`; `VERTAL_VIBE_APP_ACCESS_ENABLED=false` |
| **Filtros de foto + cartão para compartilhar** | v3.9 modo foto (4 filtros) | `src/lib/vertalPhoto.ts` (`filterCss`, `filteredCanvas`, `shareCard`, `sharePhoto`) | — | `photo`; `VERTAL_VIBE_APP_PHOTO_ENABLED=false` |
| **3D rápido** (LOD + impostor, KTX2/Basis com reserva, `mergeStatic`, orçamento por aparelho) | v3.9 LOD de árvores + orçamento do Auto-QA | `src/lib/vertal3dPerf.ts` (só app 3D que fala de lentidão/texturas/LOD, ou que já importa) | — | `perf3d`; `VERTAL_VIBE_APP_PERF3D_ENABLED=false` |
| **Narração mais rápida** (sem GPU nova) | — | `narrationStep.ts`: liga o motor de voz (`voice_chat_warm`, não cobra) assim que o pedido pede narração, todas as línguas ao mesmo tempo, envio em lotes de 4 depois do trecho 0, sondagem a cada 0,8 s (todas as falas abertas por rodada), cache por conteúdo (`kubo-music/app-voices/<usuário>/_lines/<língua>/<voz>/<chave>.mp3`: a mesma fala do mesmo usuário não é gravada nem cobrada de novo). Jogos seguem com o passo antigo (2 s, em ordem). | mesma cota `voice_lines` e mesmo preço | `VERTAL_VIBE_NARRATION_FAST=false` volta ao passo antigo |
| **Vertal Chat** | — | `APP_KIT_CHAT_RULES` cita os três ajudantes; entra quando a conversa fala de acessibilidade, dislexia, daltônicos, controles, filtros de foto, cartão, 3D lento | — | — |

Não feito na fase 8: Kokoro "via rápida" num servidor próprio sempre ligado — exigiria infraestrutura nova paga; o motor de voz continua o mesmo app Modal, sem subir `max_containers`.

## Fase 9 (motor 4.0 "personagens vivos", 2026-12-11)

Origem: pedido do Laércio "O velho não se mexe… espalhe a tecnologia: face, gestos, emoções" (2026-12-10 23:49).

- **`src/lib/vertalCharacters.ts`** (template `templates/vertal-app-kit/vertalCharacters.ts`), para qualquer app do Vibe Code e do Vertal Chat:
  - 3D (three.js / React Three Fiber, qualquer esqueleto): `findBones(modelo)` acha os ossos (Mixamo, Ready Player Me, Unreal…), `createCharacter(ossos)` dá vida parada (respiração, troca de peso, olhar, manias), 21 gestos em volta da pose do próprio modelo, 14 emoções; `c.say(texto)` lê emoção + gesto da fala (pt/en/es); `c.face()` dá valores para blend shapes; `c.energy()` mede movimento.
  - Avatar 2D / talking head (DOM/SVG): `startTalkingHead(el)` escreve variáveis CSS a cada quadro (`--vc-brow`, `--vc-brow-tilt`, `--vc-eye`, `--vc-mouth-open`, `--vc-mouth-wide`, `--vc-smile`, `--vc-head-tilt`, `--vc-head-nod`); `h.talking(true)` enquanto o áudio toca.
  - Seguro para crianças: não existe gesto de bater/empurrar/agarrar; discussão = braços cruzados, virar de costas, mão levantada sem contato.
- Ligação: `APP_HELPERS.characters` (appKit39.ts) — entra quando o pedido fala de personagem vivo/animado, NPC, avatar que fala, talking head, expressões faciais; o agente só importa (nunca escreve) e o Vertal grava o runtime (`applyHelpers`). Plano rápido: `FAST_APP_HELPERS["src/lib/vertalCharacters.ts"]`. Vertal Chat: regra curta "personagens vivos do Vertal" (só quando a conversa fala do assunto).
- Custo: roda no aparelho, sem crédito, sem cota, sem preço novo. Interruptores: `VERTAL_VGK_KILL` += `characters` ou `VERTAL_VIBE_APP_CHARACTERS_ENABLED=false`.
- Jogos do Game Kit recebem o motor 4.0/4.0.1 completo (vida parada, gestos, 14 emoções, grupos brincando/conversando/brigando e fazendo as pazes, mais ângulos, Auto-QA de parado/sumido/sobreposto) na próxima rodada do Vibe Code (hash do template).
- Teste: `src/test/vibe-app-characters.test.ts`.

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
