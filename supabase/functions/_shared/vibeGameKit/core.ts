// Vertal Game Kit 3D (2026-12-09) · VIBE_GAME_KIT · núcleo leve (flag, detecção, regra do chat), sem o template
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
export const GAME_KIT_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio
export const GAME_KIT_MARKER_PATH = "src/engine/version.ts";

type Env = Record<string, string | undefined>;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OFF = /^(0|false|no|off|nao|não|desligado)$/i;
const ALL = /^(all|todos|\*|everyone)$/i;

export interface GameKitConfig { enabled: boolean; allUsers: boolean; userIds: string[] }

function fromGpuConfig(env: Env, key: string): string {
  const own = String(env[key] ?? "").trim();
  if (own) return own;
  try {
    const cfg = JSON.parse(String(env.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>;
    const v = cfg?.[key];
    return Array.isArray(v) ? v.map(String).join(",") : v === undefined || v === null ? "" : String(v);
  } catch {
    return "";
  }
}

export function gameKitConfig(env: Env): GameKitConfig {
  const en = fromGpuConfig(env, "VERTAL_VIBE_GAME_KIT_ENABLED");
  const ids = fromGpuConfig(env, "VERTAL_VIBE_GAME_KIT_USER_IDS").replace(/[[\]"]/g, "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => s === "*" || UUID_RE.test(s));
  if (OFF.test(en)) return { enabled: false, allUsers: false, userIds: [] };
  const own = ids.filter((s) => s !== "*");
  return { enabled: true, allUsers: ALL.test(en) || ids.includes("*"), userIds: own.length ? own : [...GAME_KIT_OWNER_IDS] };
}

export function gameKitAllowed(cfg: GameKitConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.allUsers || cfg.userIds.includes(String(userId).trim().toLowerCase());
}

const GAME_RE = /\b(jogo|jogos|game|games|videogame|v[ií]deo\s?game|juego)\b/i;
const THREE_D_RE = /\b(3d|three\.?js|babylon|terceira pessoa|primeira pessoa|third[- ]person|first[- ]person|mundo aberto|open world|explora\w*|explore|aventura|adventure|rpg|hist[oó]ria|story|livro|book|cap[ií]tulos?|chapters?|personagens?|characters?|npc)\b/i;
const TWO_D_RE = /\b(2d|phaser|plataforma 2d|pixel art|side[- ]scroller|canvas 2d|jogo da velha|tic[- ]tac|snake|tetris|quiz|trivia|cartas|memória|memory game)\b/i;

/** Pedido de jogo 3D de exploração/história, ou projeto que já usa o kit. */
export function wantsGameKit(prompt: string, tree: string[]): boolean {
  if (tree.some((p) => p.replace(/^\.?\//, "") === GAME_KIT_MARKER_PATH)) return true;
  const p = String(prompt ?? "");
  if (!GAME_RE.test(p) || TWO_D_RE.test(p)) return false;
  return THREE_D_RE.test(p);
}


/** Vertal Chat (flag VIBE_GAME_KIT): a conversa pede um jogo 3D → roteia para o Vibe Code com o pedido completo. */
export const GAME_KIT_CHAT_RULES =
  "Jogo 3D (história, livro, exploração, aventura, personagens): use vibe_code start (ou continue no projeto do jogo) com o pedido COMPLETO no prompt — " +
  "enredo por capítulos, personagens com aparência, lugares, falas marcantes, escolhas, idioma do jogo, público (idade) e as URLs https das imagens que o usuário enviou (capa, ilustrações). " +
  "O Vibe Code usa o Vertal Game Kit 3D (motor three.js pronto: câmera livre, teclado/controle/toque, NPCs, diálogos com escolhas, capítulos, minijogos, menus, salvar) e a IA escreve só a história e o mundo. " +
  "Nunca faça jogo 3D como app de um arquivo só. Depois de pronto, ofereça abrir o Preview, testar e publicar (game_publish: itch.io, Steam e versão para PC).";

export function wantsGameKitChat(userTexts: string[]): boolean {
  return wantsGameKit(userTexts.slice(-6).join("\n"), []);
}
