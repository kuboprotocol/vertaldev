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

## Fase 10 (motor 4.1 "brincar com os personagens", 2026-12-11)

Origem: motor 4.1 (PR #630) + regra do Laércio "toda tecnologia do Game Kit vai para a plataforma" ("Próxima fase e implantação no Vertal Dev vibe code e chat", 2026-12-11 16:58).

- **`src/lib/vertalInteract.ts`** (template `templates/vertal-app-kit/vertalInteract.ts`), para qualquer app 3D do Vibe Code e do Vertal Chat (three.js, React Three Fiber, Babylon, canvas — sem dependências, trabalha com `{x,y,z}`):
  - Ações de contexto perto de alguém (`Interactions`): chips na tela (E / Enter faz a primeira, 1–4 escolhe, toque no chip), acenar, toca aqui (amigos crianças), abraço (família e amigos), jogar/passar/chutar bola, entrar na corda, jogo de palmas, sentar junto, esconde-esconde. Vínculo `bondOf` (família pelo nome/papel: mãe, avó, tio…; amigo = companheiro ou criança perto de criança).
  - Reações (`react`, `REACTIONS`): a pessoa responde com rosto + gesto (o `Character` de `vertalCharacters`) e um balão curto (pt/en/es) posicionado na cabeça (`toScreen`).
  - Amigos que seguem (`stepFollowers`, `followSlot`, `followSpeed`): atrás e ao lado (nunca em fila), no passo de criança com recuperação, separação entre eles, deslizando nos sólidos de `VertalColliders` (`src/lib/vertalCollision.ts`, fase 7b); `companionsReact` aponta o objetivo, comemora, se assusta.
  - Bola com física (`Ball`: gravidade, quique que perde energia, rolar com atrito, desvia de sólidos, pega com a mão ou no pé) e corda de verdade (`Rope`: pontas nas mãos, gira em volta da linha, nunca entra no chão, `hop()` sincroniza o pulo).
  - Mini-jogos curtos sem tela de derrota: `CatchGame` (bola de um para o outro), `JumpRopeGame` (conta pulos), `ClapGame` (palmas no ritmo); modo `assist` para crianças pequenas.
  - `checkInteractions` acusa `[interact] …` (amigo muito atrás, bola dentro de sólido, ação sem resposta) no "Corrigir erros".
  - Seguro para crianças por construção: não existe ação de empurrar, agarrar, perseguir ou capturar (`UNSAFE_ACTS` viram aceno).
- Ligação: `APP_HELPERS.interact` (appKit39.ts) — entra quando o pedido fala de brincar/interagir com personagens, ações de contexto, amigos que seguem; palavras soltas (acenar, abraço, bola, corda, palmas, esconde-esconde) só num app com personagens/mundo 3D. Puxa `characters` junto; o prompt manda importar `VertalColliders` de `lib/vertalCollision` (o Vertal grava o runtime via `applyCollision3d`). Plano rápido: `FAST_APP_HELPERS["src/lib/vertalInteract.ts"]`. Vertal Chat: regra "brincar com os personagens do Vertal". Entrevista do jogo (Game Kit no Chat): pergunta "Como o jogador deve interagir com os personagens?" com o padrão marcado quando a conversa não diz (`INTERACTION_QUESTION`, item `interaction` do brief, linha `Play` da ficha).
- Custo: roda no aparelho, sem crédito, sem cota, sem preço novo. Interruptores: `VERTAL_VGK_KILL` += `interact` ou `VERTAL_VIBE_APP_INTERACT_ENABLED=false` (também lido de `VERTAL_GPU_CONFIG`).
- Teste: `src/test/vibe-app-interact.test.ts`.
- Correções do teste ao vivo: #633 (apps usam o runtime em vez de escrever o próprio), #634 (ids nas palavras do app + plano rápido com os ids do Vertal), #635 (tolera `stepFollowers` com personagens simples, `Ball.step` com chão número/`{y}`, `throwTo(alvo, T)`, `ball.position`; `actionsFor(mate)` sem contexto oferece passar a bola quando o app criou uma `Ball`).
- Teste ao vivo (2026-12-11, usuário descartável não admin, "Parquinho da Bia": parque, amiga que segue, bola com passes): gera em ~30–38 s com `vertalCollision` + `vertalCharacters` + `vertalInteract`, empacota no Preview; a melhor execução roda sem erro (acenar e toca aqui respondem, a Bia segue desviando das árvores, bola na cena), `app_qa` 0 problemas de DOM (visão própria conferiu 0 quadros). Usuário, projetos, espelhos GitMoon e arquivos apagados; varredura = 0.
- Lacuna (resolvida na fase 10 C, abaixo): no plano rápido os arquivos gerados em paralelo às vezes chutam a API dos ajudantes (ex.: `new CatchGame()` sem amigo e `g.state.passes`, `actionsFor(...)` lido como objetos `{id,label}`, `colliders.solids()`) e as props entre componentes; o app para e vai para "Corrigir erros". Próximo passo sugerido: mandar as assinaturas exatas (`.d.ts` curto) de cada ajudante para cada grupo do plano rápido, em vez de mais tolerâncias no runtime.
- **Fase 10 C — contratos exatos no plano rápido (2026-12-11):** cada grupo paralelo recebe o `.d.ts` exato + 1 exemplo de cada ajudante injetado (`scripts/app-kit/helper-api.mjs` → `helperApi.generated.ts`, checado no CI) e a lista de interfaces do plano; depois do build, `contractProblems()` (`_shared/vibeAppKit/helperApi.ts`) confere e manda corrigir antes do Preview: export/membro inexistente, aridade, campo chamado como função, item de `string[]` lido como objeto, props JSX × Props, import nomeado, retorno de hook, ajudante usado sem import (corrigido sem motor), lista de objetos em prop de ids, evento de window disparado e nunca ouvido (`appEventProblems`), campo lido por `as X & { campo }` que ninguém preenche (`appCastFieldProblems`) e comparação do retorno de `CatchGame/JumpRopeGame/ClapGame.update()` com string fora da união (`returnsOneOf`; tipos `CatchEvent`/`RopeEvent`/`ClapEvent`). Construtores tolerantes (`new CatchGame()` sem amiga, `state` sempre definido). Interruptor `VERTAL_VIBE_FAST_CONTRACT_CHECK` (padrão ligado). PRs #638, #639, #640, #643, #644.
- Teste ao vivo da fase 10 C (usuário descartável não admin, "Parquinho da Bia", Vibe Code rápido, só motor próprio): cada rodada achou um tipo novo de desencontro entre arquivos paralelos, que virou checagem (run7: evento `parquinho:act` sem ouvinte → #640; run8: `api.nearBia` por cast → #643; run10: `update() === "catch"` → #644). Depois deles: run9 e run11 com 0 erro no início, ações aparecem perto da Bia, Bia segue o jogador, acenar/toca aqui animam os personagens, passar a bola soma no placar (run9: 4 passes em 12 s; run11: 3); na run11 a checagem pegou e corrigiu sozinha um evento sem ouvinte (`parquinho:ready`). app_qa (motor próprio vertal-omni, 2 telas): achados de layout/contraste na 1ª versão, 0 achados depois de 1–2 pedidos de correção na mesma conversa (o mesmo que o usuário faz com os itens "corrigir" do QA visual). Dados do teste apagados no Vertal Dev e no espelho do GitMoon (varredura 0).

## Fase 11 · o Game Kit para os outros agentes (2026-12-11, docs/GAME-AGENTS.md)

| Tecnologia do kit | Origem no kit | Onde vive agora | Cota / preço | Desligar sem deploy |
| --- | --- | --- | --- | --- |
| **Agente de jogos** (criar do brief, status, corrigir, self-test do servidor, QA por visão, exportar Android/PC/itch, teste online) | template `vibe-game-3d` + `game_qa` + `game_publish` + playtest estático | `creative-router` tool **`gamekit`** (`_shared/gameAgent/*`); Vertal Chat ferramenta **`game_agent`** em todos os modos; LOUCA (pedido de jogo → agente, allowlist dela); Esquadrão de Marketing (anúncio jogável sugerido por copy/designer/editor de vídeo); API **`/api/gamekit/<op>`** no Worker do vertal.dev para MABUX/Picucho | criar/corrigir = créditos do Vibe Code de sempre; check/status grátis; QA/export/online = cotas diárias de sempre | `VERTAL_GAME_AGENT_ENABLED=false`; `VERTAL_VGK_KILL` += `agent` ou `agent_<chat\|louca\|squad\|api\|mabux\|picucho>` |

## Fase 11 · motor 4.2 "cabeças retas + balanço" (2026-12-12)
- **Cabeça reta em todo personagem de app**: `uprightOffsets()` / `HEAD_ROLL_MAX` em `src/lib/vertalCharacters.ts`; `createCharacter()` já segura o giro lateral da cabeça (somado ao do corpo) em ±4° — gesto de inclinar / coçar / dar de ombros não deixa mais a cabeça torta.
- **Balanço de verdade para apps 3D**: `SwingSeat` em `src/lib/vertalInteract.ts` (pêndulo, empurrão leve só no assento e só lá atrás, teto de altura, frear antes de descer, `pump()` para as pernas), `swingLabel()` com "Balançar" / "Empurrar o balanço de {n}" / "Descer do balanço".
- Tudo no aparelho, sem crédito; mesmas chaves de desligar dos ajudantes (`VERTAL_VIBE_APP_CHARACTERS_ENABLED`).

## Fase 12 · motor 4.3 "pés plantados + mãos que se encontram" (2026-12-28)
- **Pés plantados em qualquer personagem que anda**: `plantedGait()` em `src/lib/vertalCharacters.ts` — passada do tamanho do que o corpo anda, cadência pela velocidade (crianças 1,7–4 passos/s, idosos 1,3–2,4), coxa/joelho por perna e quanto o quadril desce; o pé no chão não escorrega.
- **Mãos que se encontram no "toca aqui"**: `handMeetPoint()` e `twoBoneArm()` em `src/lib/vertalInteract.ts` (as duas palmas no mesmo ponto, na altura que os dois braços alcançam; cotovelo dobra o quanto precisa); `ACT_DIST.highfive` agora 0,6 m.
- No agente de jogos: jogos novos já saem com o motor 4.3; o check do servidor informa a versão do motor (`engine.version`).
- Tudo no aparelho, sem crédito; mesmas chaves de desligar dos ajudantes (`VERTAL_VIBE_APP_CHARACTERS_ENABLED`, `VERTAL_VIBE_APP_INTERACT_ENABLED`).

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
