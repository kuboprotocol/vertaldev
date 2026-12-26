// Vertal Game Kit 3D (2026-12-09) · VIBE_GAME_KIT
//
// Pedido de jogo 3D no Vibe Code (ou vindo do Vertal Chat): o Vertal entrega um MOTOR pronto
// (templates/vibe-game-3d: three.js, câmera livre 1ª/3ª pessoa, teclado+controle+toque, NPCs, diálogos com
// escolhas, capítulos, minijogos, áudio gerado, menus, salvar, modo de teste ?test=1) e o modelo escreve só os
// DADOS do jogo (src/game/*). Assim o jogo sai profissional sem o modelo reinventar motor a cada pedido.
//
// Flag (o primeiro com valor vence: segredo avulso → chave no VERTAL_GPU_CONFIG → padrão):
//   VERTAL_VIBE_GAME_KIT_ENABLED   vazio = só o Laércio (padrão) · "false" = ninguém · "all" = todos
//   VERTAL_VIBE_GAME_KIT_USER_IDS  uuids (vazio = só o Laércio; "*" = todos)
// Desligada = nada muda no agente.
import { GAME_KIT_FILES, GAME_KIT_HASH } from "./template.generated.ts";

export { GAME_KIT_FILES, GAME_KIT_HASH };
export * from "./core.ts";
export * from "./assets.ts";
import { GAME_KIT_MARKER_PATH, gameComfort, gameLook, gameRealism } from "./core.ts";
import { GAME_ASSETS_PATH } from "./assets.ts";
import { staticPlaytest } from "./playtest.ts";
export { staticPlaytest } from "./playtest.ts";
/** Arquivos do motor: o Vertal escreve, o modelo nunca. */
export function isGameKitEnginePath(path: string): boolean {
  const p = path.replace(/^\.?\//, "");
  return /^src\/engine\//.test(p) || p === "src/main.ts" || p === "index.html" || p === "vite.config.ts" || p === "tsconfig.json" || p === "package.json";
}
export const GAME_KIT_ENGINE_PATHS = GAME_KIT_FILES.filter((f) => isGameKitEnginePath(f.path)).map((f) => f.path);
const SAMPLE_PATHS = GAME_KIT_FILES.filter((f) => !isGameKitEnginePath(f.path) && f.path !== GAME_ASSETS_PATH).map((f) => f.path);

function typesSource(): string {
  return GAME_KIT_FILES.find((f) => f.path === "src/engine/types.ts")?.content ?? "";
}

/** Bloco do sistema: o que o modelo escreve e o formato exato dos dados. */
/** v3: uma linha extra no sistema quando o pedido decide o realismo (vazio quando não decide). */
/** v3.7: the request's graphics preset / colour grading, as a hard hint for the agent (empty when it asks for nothing). */
export function lookLine(prompt: string): string {
  const l = gameLook(prompt); const out: string[] = [];
  if (l.quality && l.quality !== "auto") out.push(`\`quality: "${l.quality}"\``);
  if (l.grading) out.push(`\`grading: "${l.grading}"\``);
  return out.length ? `- ESTE pedido pede ${out.join(" e ")} em src/game/config.ts.` : "";
}
/** v3.8: the request's comfort options (hints, marker, photo mode, recap) as a hard hint (empty when it asks for nothing). */
export function comfortLine(prompt: string): string {
  const c = gameComfort(prompt); const out: string[] = [];
  if (c.hints !== null && c.hints !== 45) out.push(`\`hints: ${c.hints}\``);
  if (c.marker === "contrast") out.push('`markerStyle: "contrast"`');
  if (c.photoMode === false) out.push("`photoMode: false`");
  if (c.recap === false) out.push("`recap: false`");
  return out.length ? `- ESTE pedido pede ${out.join(" e ")} em src/game/config.ts.` : "";
}
export function gameRealismBlock(prompt: string): string {
  const r = gameRealism(prompt);
  return r === "cinematic" ? "\n- ESTE pedido pede realismo: escreva `realism: \"cinematic\"` em src/game/config.ts (pessoas reais, luz HDRI, gradação de cor).\n"
    : r === "stylized" ? "\n- ESTE pedido é estilizado/infantil: deixe realism de fora (stylized).\n" : "";
}
export function gameKitPromptBlock(opts: { existing: boolean; prompt?: string }): string {
  const realism = gameRealism(opts.prompt ?? "");
  return [
    "\n\n## Vertal Game Kit 3D (ligado neste pedido)",
    "Este é um jogo 3D. O Vertal já entrega o MOTOR completo v3 (three.js, visual realista, rostos com expressão, sons ambiente e passos, transições suaves, tamanho de texto): texturas PBR (grama, terra, pedra, reboco, telha, madeira),",
    "sombras suaves, céu com nuvens e lua, neblina, pós-processamento (bloom, oclusão), casas com telhado de duas águas, janelas acesas e venezianas,",
    "personagens articulados (joelhos, cotovelos, rosto que pisca e fala), câmera livre que não atravessa paredes (arrastar o mouse, roda = zoom, V = 1ª/3ª pessoa),",
    "teclado + controle + toque, NPCs (parado, sentado, dormindo, patrulha, seguir), diálogos com retrato e ESCOLHAS que marcam flags,",
    "capítulos com cartão de abertura, objetivos com marcador, minijogos (rhythm, patience, stitch, split), reflexões no fim do capítulo,",
    "trilha e sons gerados no navegador, menu inicial com a capa, pausa, ajustes, créditos, salvar/continuar e modo de teste (?test=1).",
    `NÃO escreva nem altere estes arquivos (o Vertal grava sozinho): ${GAME_KIT_ENGINE_PATHS.join(", ")}, ${GAME_ASSETS_PATH} (imagens que o Vertal gera).`,
    "Você escreve SÓ os dados do jogo, em TypeScript que só declara objetos (sem lógica, sem DOM, sem imports além dos tipos):",
    "- src/game/config.ts → `export const config: GameConfig` (título, subtítulo, tagline, autor, créditos, licenças, arte, paleta).",
    "- src/game/world.ts → `export const world: WorldDef` (o lugar e as pessoas: size 45–70, hilliness, roads, zones, props, characters, spots).",
    "- src/game/chapters/part1.ts … part4.ts → `export const partN: ChapterPart` (até 3 capítulos por arquivo + os diálogos deles).",
    "- src/game/story.ts → importa as partes e monta `export const story: StoryDef` (player, dialogues, chapters, ending).",
    "Imports: `import type { … } from \"../engine/types\";` (nas partes: \"../../engine/types\"). Nada de outros pacotes.",
    "Regras de conteúdo:",
    "- Siga a história/descrição do usuário com fidelidade (nomes, lugares, falas importantes, ordem dos acontecimentos), no idioma que ele pedir para o jogo.",
    "- Cada capítulo: 3–7 passos variados (goto, talk, interact, collect, sneak, carry, minigame, scene, show, place, if) e diálogos de 3–8 falas naturais.",
    "- Escolhas: 1–2 por capítulo importante, com consequências gentis (flags + `if` mais adiante + `note`). Sem violência, sem derrota: a história sempre segue.",
    "- reflection: 1–3 perguntas curtas no fim de cada capítulo quando fizer sentido.",
    "- Mundo: casas ao longo das ruas, viradas para a rua (rotation em graus), props com id quando um passo usa; spots para cada lugar citado nos passos e no cast;",
    "  nunca coloque props em cima das ruas; árvores e arbustos para dar vida; 4–8 lamps; zones para os lugares com nome. Coordenadas em metros, dentro de ±size.",
    "- Personagens: look completo (altura de criança 1.2–1.45, adulto 1.7–1.85; skin, hair, hairStyle, shirt, pants, hat, glasses, beard, coat, cane, sack…).",
    "  playable: true nos amigos que podem ser controlados (tecla Q troca). companions no capítulo = quem segue o jogador.",
    "- Todo id usado em passos/cast/falas precisa existir (character id, prop id ou spot). Speaker \"narrator\" para narração.",
    "- Arte: use em config.art SÓ URLs https que o usuário forneceu (capa, ilustrações por capítulo em art.chapters, retratos, art.music). Nunca invente URL.",
    "  Retratos que faltarem e a capa (se não houver) o Vertal gera sozinho em src/game/assets.ts: escreva config.artStyle (estilo visual das imagens, em inglês) fiel ao livro/pedido.",
    "- Posições jogáveis (o playtest automático do Vertal confere e manda os erros para Corrigir erros): spots de goto/talk/sneak/collect e playerAt ficam em área livre,",
    "  2–3 m NA FRENTE da porta, nunca no centro de uma casa/muro/barraca; não use o id de uma casa como destino de goto — crie um spot \"frente_da_casa\".",
    "  Duas pessoas no mesmo capítulo nunca no mesmo spot (afaste 1–2 m). Tudo dentro de ±world.size.",
    "- Colisão (v3.8.1, o motor faz sozinho): árvores, arbustos, casas, muros, cercas, barracas, mesas, pedras e traves são SÓLIDOS — ninguém atravessa;",
    "  as pessoas contornam (caminho automático) e o self-test acusa \"[autoqa] … passes through a solid prop\" se alguém ficar dentro de um. Spots de pessoas",
    "  ficam a 1–2 m de árvores/arbustos/cercas (nunca em cima). Prop que deve ser atravessável (tapete, flores altas decorativas): `solid: false`.",
    "- Prédios (v2.1): padaria, correio, loja, armazém = props kind \"house\" com label e size próprios (a porta e as janelas já vêm no prédio). Nunca uma porta",
    "  (kind \"door\") ou janela (kind \"window\") solta no campo. Cenas \"dentro de casa\" (cozinha, quarto) acontecem num spot 2–3 m na frente da porta daquela casa.",
    "- Rostos (v2.1): todo personagem muda de expressão pelo `mood` da fala (calm, curious, tense, warm, sad, joy): ponha mood nas falas com emoção.",
    "- Personagens vivos (v4.0): o motor já dá vida a todos (respiração, peso, piscar, olhar, gestos ao falar, quem ouve reage, cumprimento quando o jogador chega, quem não está na conversa segue andando). Opcional por fala: `emotion` (calm, curious, tense, warm, sad, joy, surprised, cross, shy, laugh, proud, sulky, thinking, scared) e `gesture` (nod, shake, tilt, point, shrug, hips, crossed, laugh, slump, surprised, think, clap, wave, hug, highfive, pushaway, turnaway, jump, cheer, scratch, lookaround, stretch, hoist, beat, cover, kick, throw, catch, jumprope, bow); sem eles o motor lê a emoção do texto. Brigas entre crianças = discussão, braços cruzados, virar de costas, mão levantada \"me deixa\" e fazer as pazes (abraço, high-five) — nunca bater.",
    "- Gente junta (v4.0.1): no elenco do capítulo use behavior `{ type: \"play\", game: \"ball\"|\"tag\"|\"jumprope\"|\"hideseek\"|\"clap\", with: [ids] }` (crianças brincando), `{ type: \"chat\", with: [ids] }` (conversa de fundo) ou `{ type: \"argue\", with: id, makeUp: \"highfive\"|\"hug\" }` (discussão de amigos que termina em pazes). Amigos que a história cita no capítulo devem estar no elenco, perto de onde falam, fazendo algo (não parados). Dois do grupo no mesmo spot: o motor monta a roda sozinho.",
    "- Brincar com os personagens (v4.1, o motor faz sozinho): perto de alguém o jogador vê ações (acenar, toca aqui, abraço para família/amigos, passar/chutar a bola, entrar na corda, jogo de palmas, sentar junto, esconde-esconde) e a pessoa responde com rosto, gesto e balão curto. Opcional: `bond: \"family\"|\"friend\"` no personagem (senão o motor deduz pelo nome/papel). Amigos que vão junto com o jogador: `companions: [ids]` no capítulo ou o passo `{ type: \"team\", join: [ids] }` (e `leave`) quando entram no meio do capítulo — eles seguem no passo de criança, apontam o objetivo e reagem. Brincadeiras só onde cabem na história (dia, clima calmo); nunca perseguição ou captura.",
    "- Se o pedido trouxer uma ficha \"GAME SPEC\" (do Vertal Chat), siga-a item a item: elenco, lugares, capítulos, objetivos, escolhas, final.",
    "- Entregue TODOS os arquivos que você planejar ou que o pedido mandar reescrever (ex.: todas as partes de capítulo); o Vertal confere e pede os que faltarem.",
    "- Interface em inglês se o jogo for em inglês: o motor já tem os textos de menu em inglês.",
    "- Realismo (v3): `config.realism`. \"cinematic\" quando o pedido/ficha pede realista, realismo, cinematográfico, gráficos reais, AAA, adulto, suspense/terror,",
    "  ou \"Realism: cinematic\" na GAME SPEC → pessoas reais (corpo humano rigado da biblioteca CC0 do Vertal, roupas pintadas pelo look, cabelo, barba, chapéu,",
    "  bengala e saco nos ossos; animações de verdade: parado, falando, andando, correndo, agachado, sentado), luz de céu HDRI, gradação de cor, desfoque",
    "  de profundidade nas conversas, água e mais vegetação; cai sozinho para o visual estilizado em aparelho fraco. Sem pedido de realismo, ou jogo infantil",
    "  de livro/história: não escreva realism (padrão \"stylized\"). Escreva também `config.genre` (ex.: \"story adventure\", \"mystery\", \"cozy exploration\").",
    "- Idioma e conquistas (v3.2): escreva `config.lang` (\"en\" | \"pt\" | \"es\" = idioma em que a história está escrita; o menu do motor segue esse idioma).",
    "  Escreva 5–10 `config.achievements` ({ id, title, description, on }) gentis e no idioma do jogo, ligadas à história: on = \"chapter:<id do capítulo>\" (terminou),",
    "  \"ending\", \"flag:<flag de uma escolha>\" ou \"minigame:<id do capítulo>\" (minijogo bem feito). Nunca premie maldade; hidden: true nas surpresas.",
    "- Online, celular e personagens (v3.4): não escreva config.online (o Vertal liga save na nuvem, conquistas e placar sozinho no projeto publicado);",
    "  o jogo já roda no celular/Android com controles de toque (sem código extra) e personagens estilizados com corpo rigado de verdade (proporções de livro infantil).",
    "  Só escreva `characterModels: \"storybook\"` se o pedido quiser bonecos de madeira/marionete.",
    "- Ambiente, câmera, elenco e som (v3.5, o motor já faz sozinho): ruas vestidas (meio-fio, pedrinhas, flores do campo, vasos na porta,",
    "  floreiras nas janelas, varal com roupa), partículas (poeira no sol, folhas caindo, vaga-lumes à noite), sombra de contato nos pés, câmera de",
    "  cinema nas conversas (plano de abertura do capítulo, plano a dois, close no rosto de quem fala, sobre o ombro; figurantes saem do quadro),",
    "  voz 3D vinda da cabeça de quem fala, ambiente por lugar, passos por chão (pedra/terra/grama), eco em lugar fechado e chuva com som.",
    "  Você só DECIDE nos dados: `weather` por capítulo (\"rain\" | \"mist\" quando a história pede; padrão céu limpo) e `time` coerente com a cena;",
    "  zones com `ambience` (\"street\" | \"park\" | \"market\" | \"quiet\") e `indoor: true` para cozinha/oficina/quarto;",
    "  em CADA personagem: `voice` (\"female\" | \"male\") e `voicePreset` (elenco: em inglês en-boy, en-boy-bold, en-boy-small, en-girl, en-elder-male,",
    "  en-elder-female, en-narrator, en-female, en-male; em português pt-br-menino, pt-br-menina, pt-br-idoso, pt-br-idosa, pt-br-feminina, pt-br-masculina;",
    "  em espanhol es-femenina, es-masculina), sem repetir a mesma voz entre amigos que conversam; `voicePitch` 0.9–1.15 só para afinar.",
    "  Corpo por personagem: `model: \"storybook\"` nas crianças se o jogo for infantil/livro e `model: \"library\"` nos adultos (o padrão do jogo vale para quem não tiver).",
    "- v3.6 (o motor já faz sozinho): borda do mapa suave (cerca viva + névoa no horizonte; `world.edge: false` desliga), feixes de luz de manhã/entardecer,",
    "  boca sincronizada com a voz gravada, aceno natural, música adaptativa (camadas entram com a tensão: conversa baixa, esgueirar/minijogo sobe).",
    "  Você só DECIDE: `intensity` 0–1 no capítulo quando a cena pede (perseguição 0.9, despedida 0.3; padrão vem do mood). O narrador enquadra quem ele",
    "  NOMEIA (\"Seu Bento sat on the wall\") — escreva o nome do personagem ou do lugar (id do prop) na fala do narrador quando quiser mostrar alguém.",
    "- Auto-QA (v3.6): o self-test fotografa cada capítulo e acusa \"[autoqa] …\" (câmera na parede, personagem escondido/flutuando, rosto cortado, quadro vazio)",
    "  e \"[autoqa-vision] …\" (checagem por visão). Ao corrigir, mexa só nos DADOS (spots, cast/at, pose, props perto): nunca no motor.",
    "- Dublagem (v3.6, opcional): se o pedido quiser o jogo dublado em outra língua, escreva `src/game/dubs.ts` com",
    "  `export const dubs = { \"pt-BR\": { label: \"Português (BR)\", lines: { \"<fala original exata>\": \"<tradução>\" } } };` (TODAS as falas);",
    "  o Estúdio de Assets grava a dublagem e o jogador escolhe em Ajustes → Vozes.",
    "  v3.9 (VIBE_GAME_KIT fase 8): no mesmo bloco da língua escreva também `ui: { \"<texto original exato>\": \"<tradução>\" }` com TODO texto da história fora",
    "  das falas: título e intro de cada capítulo, objective e verb de cada passo, reflection, recap, prompt/text/note das escolhas, ending (title, lines,",
    "  moral), label e look dos props, subtitle/tagline e title/description das conquistas. Com isso o jogo inteiro (menus + história) fica na língua",
    "  escolhida em Ajustes → Idioma (ou a da dublagem). Não traduza nomes de personagens nem o título do jogo.",
    "- Visual v3.7 (o motor já faz sozinho): pele com luz suave por dentro, roupa e cabelo pintados (brilho de pano/mecha só com materialShine),",
    "  contorno de luz suave por hora do dia, rostos de criança mais delicados, olhos que piscam e olham para quem fala, cabeça que acompanha a fala,",
    "  desfoque suave atrás do close na conversa (gráficos altos), cor do jogo por hora do dia + `mood` do capítulo, e quem fala de longe (7–30 m)",
    "  vem andando até o jogador para a conversa (câmera, sem mexer nos dados). Desempenho: começa no preset do aparelho (celular fraco = leve),",
    "  baixa a resolução antes de baixar o preset, mundo em blocos (o que está fora da tela não é desenhado), personagens com poucas chamadas de desenho.",
    "  Você só DECIDE: `mood` em CADA capítulo (dá a cor); `grade` no capítulo só quando a cor deve diferir do mood; `config.grading`",
    "  (\"storybook\" padrão estilizado | \"film\" padrão realista | \"vivid\" | \"soft\" | \"none\") e `config.quality` (\"auto\" padrão | \"low\" | \"medium\" | \"high\" | \"cinematic\")",
    "  SÓ quando o pedido/ficha pedir (Graphics / Color grading na GAME SPEC). Nunca fixe quality alto em jogo para celular.",
    "  `config.materialShine: true` (brilho de tecido e mecha no cabelo) SÓ se o pedido pedir roupa/cabelo brilhante; padrão desligado.",
    lookLine(opts.prompt ?? ""),
    "- Conforto e acessibilidade v3.8 (o motor já faz sozinho, para todo jogo, e o jogador muda em Ajustes): legenda/texto até extra grande,",
    "  fonte fácil de ler (dislexia), texto em alto contraste, marcador do objetivo dourado ou de alta visibilidade (azul/branco com anel, daltônicos),",
    "  menos movimento (sem desfoque, câmera corta em vez de deslizar), controles de toque com uma mão (câmera segue sozinha), dica gentil quando",
    "  o jogador fica parado (padrão 45 s: para onde ir e de que lado), cartão de resumo no fim de cada capítulo e modo foto (pausa → câmera livre → PNG).",
    "  Você só ESCREVE: `look` em 3–8 props por jogo (banco, placa, flores, janela, caixa de correio…) com um pensamento curto, gentil e fiel à",
    "  história, na língua do jogo (ex.: `look: \"A placa diz: Padaria do Seu Zé.\"`); `pickup: true` só para coisinhas que a história não usa (com id);",
    "  `recap` em cada capítulo (1 frase, o que a criança fez). `config.hints` / `markerStyle` / `photoMode` / `recap` SÓ se o pedido pedir.",
    comfortLine(opts.prompt ?? ""),
    "- v3.9 (VIBE_GAME_KIT fase 8, o motor faz sozinho): quem fala de longe (30–80 m, ex.: depois de um `place`) entra na cena andando; o capítulo abre",
    "  virado para o primeiro objetivo; barba se abre na boca (lip-sync visível no close); árvores com LOD opcional (`world.lod: true` liga a versão leve longe; padrão desligado);",
    "  fonte OpenDyslexic embutida (offline) em Ajustes → Fonte de leitura; trocar teclas e botões do controle (salvo por jogador); \"Sua sacola\" (tecla I /",
    "  botão X / pausa) mostra as coisinhas pegas (`pickup: true` + label curto e gentil, ex.: \"Pedrinha lisa do rio\"); 4 filtros no modo foto.",
    "  Auto-QA acusa boca escondida no close, quem fala sem nunca aparecer (\"speaker-missing\") e cena pesada demais para o aparelho (\"perf-budget\").",
    "  Você só ESCREVE: props de interact/show do capítulo PERTO de onde o capítulo acontece (o playtest acusa um id parecido escondido ao lado); 2–4 `pickup: true`.",
    "- Água (v3): lagos/rios com `world.water: [{ at: [x, z], size: [largura, profundidade] }]` ou prop kind \"pond\" (size [w, 0, d]); ninguém anda por cima.",
    "- Sentar (v3): behavior sit sem banco/muro perto ganha um banquinho do motor; mesmo assim prefira um spot ao lado de um bench.",
    realism === "cinematic" ? "- ESTE pedido pede realismo: escreva `realism: \"cinematic\"` em src/game/config.ts." : realism === "stylized" && !opts.existing ? "- ESTE pedido é estilizado/infantil: deixe realism de fora (stylized)." : "",
    opts.existing ? "- O projeto já usa o kit: altere só os arquivos de src/game/ necessários para o pedido." : "- Projeto novo: crie os 7 arquivos de src/game/ (config, world, story, part1–part4; use menos partes se a história for curta).",
    "Formato exato dos dados (src/engine/types.ts, já no projeto):",
    "```ts",
    typesSource(),
    "```",
  ].join("\n");
}

/**
 * Depois das propostas do modelo: tira qualquer arquivo do motor que ele tenha escrito e grava o motor do kit
 * quando falta ou está em versão antiga. Exemplo de jogo (src/game/*) só entra se o projeto não tiver nenhum.
 */
export function applyGameKit(
  proposed: Map<string, { content: string; reason?: string }>,
  tree: string[],
  currentMarker: string | null,
): { added: string[]; dropped: string[] } {
  const dropped: string[] = [];
  const have = new Set(tree.map((p) => p.replace(/^\.?\//, "")));
  const fresh = !have.has(GAME_KIT_MARKER_PATH);
  // src/game/assets.ts é do Vertal (imagens geradas): o modelo não escreve; entra vazio quando o projeto não tem (main.ts importa).
  if (proposed.has(GAME_ASSETS_PATH)) { proposed.delete(GAME_ASSETS_PATH); dropped.push(GAME_ASSETS_PATH); }
  const assetsTpl = GAME_KIT_FILES.find((f) => f.path === GAME_ASSETS_PATH);
  const addAssets = !!assetsTpl && !have.has(GAME_ASSETS_PATH);
  for (const p of [...proposed.keys()]) {
    // Projeto novo: código fora de src/game/ (App.tsx, main.tsx, CSS…) não é usado pelo motor e só confunde.
    const stray = fresh && !p.startsWith("src/game/") && /\.(tsx?|jsx?|css|html?)$/i.test(p) && !have.has(p);
    if (isGameKitEnginePath(p) || stray) { proposed.delete(p); dropped.push(p); }
  }
  const upToDate = !!currentMarker && currentMarker.includes(GAME_KIT_HASH);
  const added: string[] = [];
  const projectHasGame = [...have, ...proposed.keys()].some((p) => p.startsWith("src/game/")); // antes do laço: o exemplo entra inteiro ou não entra
  for (const f of GAME_KIT_FILES) {
    const isEngine = isGameKitEnginePath(f.path);
    if (isEngine && (upToDate && have.has(f.path))) continue;
    if (!isEngine) {
      if (projectHasGame || !SAMPLE_PATHS.includes(f.path)) continue;
    }
    const content = f.path === GAME_KIT_MARKER_PATH ? `${f.content.trimEnd()}\nexport const VGK_TEMPLATE = "${GAME_KIT_HASH}";\n` : f.content;
    proposed.set(f.path, { content, reason: isEngine ? "Vertal Game Kit 3D (motor)" : "Vertal Game Kit 3D (exemplo)" });
    added.push(f.path);
  }
  if (addAssets && !proposed.has(GAME_ASSETS_PATH)) { proposed.set(GAME_ASSETS_PATH, { content: assetsTpl!.content, reason: "Vertal Game Kit 3D (imagens geradas)" }); added.push(GAME_ASSETS_PATH); }
  return { added, dropped };
}

/** Auto-revisão leve dos dados (o motor valida tudo de novo ao abrir e manda os erros para "Corrigir erros"). */
export function gameKitProblems(files: Map<string, { content: string }>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const add = (p: string, m: string) => { (out[p] ??= []).push(m); };
  const need: Array<[string, RegExp, string]> = [
    ["src/game/config.ts", /export\s+const\s+config\b/, "precisa de `export const config: GameConfig`"],
    ["src/game/world.ts", /export\s+const\s+world\b/, "precisa de `export const world: WorldDef`"],
    ["src/game/story.ts", /export\s+const\s+story\b/, "precisa de `export const story: StoryDef`"],
  ];
  for (const [p, re, msg] of need) { const f = files.get(p); if (f && !re.test(f.content)) add(p, msg); }
  for (const [p, f] of files) {
    if (!p.startsWith("src/game/")) continue;
    if (/\b(document|window)\.[A-Za-z_$]|addEventListener|new THREE\.|from\s+["']three["']/.test(f.content)) add(p, "arquivo de dados não pode ter lógica/DOM/three: só objetos com os tipos do kit");
    if (/https?:\/\/(?!\S*(supabase\.co|vertal\.(dev|app)|githubusercontent|m\.media-amazon\.com))[^\s"'`]+\.(png|jpe?g|webp|gif)/i.test(f.content)) add(p, "imagem com URL que o usuário não forneceu: use só URLs dadas por ele");
    // 2026-12-09: o Vibe rápido escreveu tipos próprios (World/Spot/Beat…) e o motor não abriu ("world must have props[]").
    if (/^\s*(export\s+)?(interface|type)\s+[A-Z]\w*/m.test(f.content)) add(p, "não declare type/interface próprios: use só os tipos de src/engine/types.ts (import type { … } from \"../engine/types\")");
    if (/\bfunction\s+\w+\s*\(|=>\s*`/.test(f.content)) add(p, "arquivo de dados não pode ter funções: escreva os valores direto (URLs completas inclusive)");
    if (p !== "src/game/story.ts" && !/from\s+["'](\.\.\/)+engine\/types["']/.test(f.content)) add(p, "falta `import type { … } from \"../engine/types\"` (em chapters/: \"../../engine/types\")");
    const keys: Record<string, string[]> = { "src/game/world.ts": ["props", "characters", "spots"], "src/game/story.ts": ["player", "dialogues", "chapters", "ending"] };
    const need = keys[p] ?? (/^src\/game\/chapters\/part\d+\.ts$/.test(p) ? ["dialogues", "chapters"] : []);
    for (const k of need) if (!new RegExp(`\\b${k}\\s*:`).test(f.content)) add(p, `falta o campo \`${k}\` do tipo do kit`);
    const m = f.content.match(/from\s+["'](\.\.?\/[^"']+)["']/g) ?? [];
    for (const imp of m) if (!/engine\/types|\.\/chapters\/part\d|\.\/(config|world|story)/.test(imp)) add(p, `import inesperado ${imp}`);
  }
  // v2: playtest estático (posições que o jogador não alcança) entra na mesma auto-revisão do agente
  for (const [p, list] of Object.entries(staticPlaytest(files as Map<string, { content: string }>))) for (const m of list) add(p, m);
  return out;
}
