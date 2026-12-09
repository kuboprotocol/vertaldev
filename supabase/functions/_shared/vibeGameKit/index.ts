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
import { GAME_KIT_MARKER_PATH } from "./core.ts";
/** Arquivos do motor: o Vertal escreve, o modelo nunca. */
export function isGameKitEnginePath(path: string): boolean {
  const p = path.replace(/^\.?\//, "");
  return /^src\/engine\//.test(p) || p === "src/main.ts" || p === "index.html" || p === "vite.config.ts" || p === "tsconfig.json" || p === "package.json";
}
export const GAME_KIT_ENGINE_PATHS = GAME_KIT_FILES.filter((f) => isGameKitEnginePath(f.path)).map((f) => f.path);
const SAMPLE_PATHS = GAME_KIT_FILES.filter((f) => !isGameKitEnginePath(f.path)).map((f) => f.path);

function typesSource(): string {
  return GAME_KIT_FILES.find((f) => f.path === "src/engine/types.ts")?.content ?? "";
}

/** Bloco do sistema: o que o modelo escreve e o formato exato dos dados. */
export function gameKitPromptBlock(opts: { existing: boolean }): string {
  return [
    "\n\n## Vertal Game Kit 3D (ligado neste pedido)",
    "Este é um jogo 3D. O Vertal já entrega o MOTOR completo (three.js): mundo com terreno, céu, neblina, lua, postes com luz,",
    "casas com janelas acesas, personagens low-poly animados, câmera livre (arrastar o mouse, roda = zoom, V = 1ª/3ª pessoa),",
    "teclado + controle + toque, NPCs (parado, sentado, dormindo, patrulha, seguir), diálogos com retrato e ESCOLHAS que marcam flags,",
    "capítulos com cartão de abertura, objetivos com marcador, minijogos (rhythm, patience, stitch, split), reflexões no fim do capítulo,",
    "trilha e sons gerados no navegador, menu inicial com a capa, pausa, ajustes, créditos, salvar/continuar e modo de teste (?test=1).",
    `NÃO escreva nem altere estes arquivos (o Vertal grava sozinho): ${GAME_KIT_ENGINE_PATHS.join(", ")}.`,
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
    "- Arte: use em config.art SÓ URLs https que o usuário forneceu (capa, ilustrações por capítulo em art.chapters, retratos). Nunca invente URL.",
    "- Interface em inglês se o jogo for em inglês: o motor já tem os textos de menu em inglês.",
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
  return out;
}
