// Game Agents · núcleo puro (sem Deno, sem rede). Ver docs/GAME-AGENTS.md.
//
// Uma capacidade "agente de jogos" que QUALQUER agente da Vertal usa (Vertal Chat em todos os modos, LOUCA,
// Esquadrão de Marketing, e de fora — MABUX/Picucho — pela API /api/gamekit/* do Worker do vertal.dev):
//   create  → um jogo 3D a partir de um brief, pelo Vibe Code de sempre com o template do Vertal Game Kit
//   status  → onde o build está (resposta, arquivos, projeto, link do Vibe Code)
//   fix     → manda "Corrigir erros" na MESMA conversa do Vibe Code (problemas do check/QA ou texto livre)
//   check   → self-test estático no servidor (playtest dos dados do jogo + motor presente/atual)
//   qa      → game_qa (visão) nos quadros do self-test do navegador (cota qa_vision de sempre)
//   export  → fila de build Android/PC (e itch.io se a conta já está conectada) com o pacote já enviado; Steam só pela tela
//   job / online_check → leitura da fila e teste ao vivo dos serviços online (as mesmas do game_publish)
// Reaproveita tudo: vibe-code-agent, Game Kit, cotas vgk_daily_usage, VERTAL_VGK_KILL, game_publish. Nenhum preço novo:
// construir/corrigir cobra os créditos do Vibe Code de sempre; check/status/capabilities são grátis; qa/export/online_check
// usam as cotas diárias do Game Kit.
//
// Flags (o primeiro com valor vence: segredo avulso → chave no VERTAL_GPU_CONFIG → padrão):
//   VERTAL_GAME_AGENT_ENABLED    vazio (e USER_IDS vazio) = segue o Game Kit (VERTAL_VIBE_GAME_KIT_*: quem tem o kit tem o agente)
//                                · "false" = ninguém · "all" = todos · "true" = só a lista abaixo
//   VERTAL_GAME_AGENT_USER_IDS   uuids (vazio = só o Laércio quando ENABLED tem valor; "*" = todos)
//   VERTAL_GAME_AGENT_AGENTS     quais agentes podem usar (padrão "chat,squad,louca,api"; "mabux"/"picucho" entram pela API)
// Interruptor (admin, sem deploy): VERTAL_VGK_KILL com "agent" (tudo) ou "agent_chat" / "agent_louca" / "agent_squad" /
// "agent_api" / "agent_mabux" / "agent_picucho" (um agente). LOUCA também respeita a allowlist dela (VERTAL_LOUCA_VIBECODE_*).
import { GAME_KIT_OWNER_IDS, gameKitAllowed, gameKitConfig } from "../vibeGameKit/core.ts";

type Env = Record<string, string | undefined>;

export const GAME_AGENT_IDS = ["chat", "louca", "squad", "api", "mabux", "picucho"] as const;
export type GameAgentId = (typeof GAME_AGENT_IDS)[number];
export const GAME_AGENT_DEFAULT_AGENTS: readonly GameAgentId[] = ["chat", "squad", "louca", "api"];

export const GAME_AGENT_OPS = ["capabilities", "create", "status", "fix", "check", "qa", "export", "job", "online_check"] as const;
export type GameAgentOp = (typeof GAME_AGENT_OPS)[number];
/** O que o motor do Vertal Game Kit faz hoje (fase 12, motor 4.3) — o agente lê isso em `capabilities` para saber o que pode pedir. */
export const GAME_AGENT_ENGINE = "4.3.0";
export const GAME_AGENT_ENGINE_FEATURES: readonly string[] = [
  "upright heads (head roll reset every frame, ±4° vs body) + Auto-QA head-tilt",
  "real swings: ride, push, take turns, get off + Auto-QA swing",
  "planted feet: step as long as the body travels, no foot skating",
  "hand-meet: high-five/hug palms meet between the shoulders (two-bone arms) + Auto-QA hand-meet",
  "play with characters: wave, high-five, hug, ball, jump rope, clapping, hide-and-seek, sit together",
  "voices EN + pt-BR dub, lip-sync, accessibility, photo mode, Android/desktop export",
];
export type GameAgentStore = "android" | "desktop" | "itch" | "steam" | "web";
export const GAME_AGENT_STORES: readonly GameAgentStore[] = ["android", "desktop", "itch", "steam", "web"];
/** Lojas que o agente põe na fila sozinho (sem senha). Steam pede senha/Steam Guard → só pela tela; web → pela tela. */
export const GAME_AGENT_QUEUE_STORES: readonly GameAgentStore[] = ["android", "desktop", "itch"];

export const GAME_AGENT_LIMITS = {
  briefChars: 6000,
  fixChars: 4000,
  problems: 20,
  titleChars: 80,
  createPerHour: 12,
  callsPer10Min: 240,
} as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OFF = /^(0|false|no|off|nao|não|desligado)$/i;
const ALL = /^(all|todos|\*|everyone)$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v.trim());

function key(env: Env, k: string): string {
  const own = String(env[k] ?? "").trim();
  if (own) return own;
  try {
    const cfg = JSON.parse(String(env.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>;
    const v = cfg?.[k];
    return Array.isArray(v) ? v.map(String).join(",") : v === undefined || v === null ? "" : String(v);
  } catch {
    return "";
  }
}

export interface GameAgentConfig { enabled: boolean; allUsers: boolean; userIds: string[]; agents: GameAgentId[]; killed: string[] }

export function gameAgentConfig(env: Env): GameAgentConfig {
  const en = key(env, "VERTAL_GAME_AGENT_ENABLED");
  const ids = key(env, "VERTAL_GAME_AGENT_USER_IDS").replace(/[[\]"]/g, "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => s === "*" || UUID_RE.test(s));
  const agentsRaw = key(env, "VERTAL_GAME_AGENT_AGENTS").toLowerCase().split(/[\s,;]+/).filter(Boolean);
  const agents = (agentsRaw.length ? agentsRaw.filter((a) => (GAME_AGENT_IDS as readonly string[]).includes(a)) : [...GAME_AGENT_DEFAULT_AGENTS]) as GameAgentId[];
  const killed = key(env, "VERTAL_VGK_KILL").toLowerCase().split(/[\s,;]+/).filter(Boolean);
  if (OFF.test(en)) return { enabled: false, allUsers: false, userIds: [], agents, killed };
  if (!en && !ids.length) { // sem chave própria: segue o público do Game Kit (o segredo avulso não cabe: o projeto está no teto de 100)
    const kit = gameKitConfig(env);
    return { enabled: kit.enabled, allUsers: kit.allUsers, userIds: kit.userIds, agents, killed };
  }
  const own = ids.filter((s) => s !== "*");
  return { enabled: true, allUsers: ALL.test(en) || ids.includes("*"), userIds: own.length ? own : [...GAME_KIT_OWNER_IDS], agents, killed };
}

export function gameAgentKilled(cfg: GameAgentConfig, agent: GameAgentId): boolean {
  return cfg.killed.includes("all") || cfg.killed.includes("agent") || cfg.killed.includes(`agent_${agent}`);
}

/** Agente de jogos liberado para este usuário E este agente? Exige o Game Kit liberado. Falha fechada. */
export function gameAgentAllowed(env: Env, userId: string | null | undefined, agent: GameAgentId): boolean {
  if (!userId || !gameKitAllowed(gameKitConfig(env), userId)) return false;
  const cfg = gameAgentConfig(env);
  if (!cfg.enabled || gameAgentKilled(cfg, agent) || !cfg.agents.includes(agent)) return false;
  return cfg.allUsers || cfg.userIds.includes(String(userId).trim().toLowerCase());
}

export function cleanAgent(v: unknown): GameAgentId {
  const s = String(v ?? "").trim().toLowerCase();
  return (GAME_AGENT_IDS as readonly string[]).includes(s) ? (s as GameAgentId) : "api";
}

// ─── Brief → prompt do Vibe Code (GAME SPEC) ────────────────────────────────────────────────────────────────────
export type GameLang = "pt" | "en" | "es";
export type GameSize = "tiny" | "short" | "full";
export interface GameBriefInput {
  /** Texto livre do pedido (história, ideia, livro resumido). Obrigatório. */
  brief: string;
  title?: string;
  lang?: GameLang;
  /** tiny = 1 capítulo curto (anúncio jogável, teste); short = 2–3; full = o que a história pedir. */
  size?: GameSize;
  audience?: string;
  realism?: "stylized" | "cinematic";
  /** Anúncio jogável (Esquadrão de Marketing): termina com uma chamada para a marca/produto. */
  playableAd?: { brand?: string; cta?: string; url?: string };
  /** Quem pediu (marca no prompt, para o histórico). */
  agent?: GameAgentId;
}

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ").trim().slice(0, n) : "");
const LANG_NAME: Record<GameLang, string> = { pt: "Portuguese (pt-BR)", en: "English", es: "Spanish" };
const AGENT_NAME: Record<GameAgentId, string> = { chat: "Vertal Chat", louca: "LOUCA", squad: "Esquadrão de Marketing", api: "API do Vertal", mabux: "MABUX", picucho: "Picucho" };

export function cleanBrief(raw: Record<string, unknown>): GameBriefInput | null {
  const brief = clip(raw.brief ?? raw.prompt, GAME_AGENT_LIMITS.briefChars);
  if (brief.length < 4) return null;
  const lang = raw.lang === "en" || raw.lang === "es" || raw.lang === "pt" ? raw.lang : undefined;
  const size = raw.size === "tiny" || raw.size === "short" || raw.size === "full" ? raw.size : undefined;
  const realism = raw.realism === "cinematic" || raw.realism === "stylized" ? raw.realism : undefined;
  const ad = raw.playableAd && typeof raw.playableAd === "object" ? raw.playableAd as Record<string, unknown> : null;
  const adUrl = clip(ad?.url, 300);
  return {
    brief,
    ...(clip(raw.title, GAME_AGENT_LIMITS.titleChars) ? { title: clip(raw.title, GAME_AGENT_LIMITS.titleChars) } : {}),
    ...(lang ? { lang } : {}),
    ...(size ? { size } : {}),
    ...(clip(raw.audience, 60) ? { audience: clip(raw.audience, 60) } : {}),
    ...(realism ? { realism } : {}),
    ...(ad ? { playableAd: { ...(clip(ad.brand, 80) ? { brand: clip(ad.brand, 80) } : {}), ...(clip(ad.cta, 120) ? { cta: clip(ad.cta, 120) } : {}), ...(/^https:\/\//.test(adUrl) ? { url: adUrl } : {}) } } : {}),
    agent: cleanAgent(raw.agent),
  };
}

/**
 * Prompt do Vibe Code: sempre aciona o Vertal Game Kit 3D (palavras "jogo 3D" + "história/personagens", ver wantsGameKit)
 * e leva a GAME SPEC que a regra do chat já ensina. O Vibe Code completa o resto (mundo, falas, conquistas) como sempre.
 */
export function gameCreatePrompt(b: GameBriefInput): string {
  const lang: GameLang = b.lang ?? "pt";
  const size = b.size ?? (b.playableAd ? "tiny" : "short");
  const chapters = size === "tiny" ? "1 chapter, 2–4 steps, under 3 minutes of play" : size === "short" ? "2–3 chapters" : "as many chapters as the story needs (max 8)";
  const lines = [
    `Crie um jogo 3D de história com o Vertal Game Kit 3D (motor pronto do Vertal: personagens, mundo explorável, diálogos e capítulos). Pedido feito pelo agente ${AGENT_NAME[b.agent ?? "api"]}: crie direto, sem perguntas.`,
    "",
    "GAME SPEC",
    `Title: ${b.title || "(escolha um título curto a partir do pedido)"}`,
    `Language: ${LANG_NAME[lang]}`,
    `Audience (age): ${b.audience || "família, 7+"}`,
    `Realism: ${b.realism ?? "stylized"}`,
    "Voiced dialogue: yes · Achievements: yes (3–5 gentis) · Mobile Android: yes · Graphics: auto · Color grading: storybook",
    `Length: ${chapters}`,
    ...(b.playableAd ? [
      `Playable ad: yes — a short playable ad${b.playableAd.brand ? ` for ${b.playableAd.brand}` : ""}. The last scene shows the call to action${b.playableAd.cta ? ` "${b.playableAd.cta}"` : ""}${b.playableAd.url ? ` (link ${b.playableAd.url})` : ""} as narrator text. No prices, no promises that are not in the brief, kid-safe.`,
    ] : []),
    "",
    "Story / brief (follow faithfully):",
    b.brief,
  ];
  return lines.join("\n");
}

/** Pedido de "Corrigir erros" na mesma conversa: problemas do check/QA (lista) e/ou texto livre. */
export function gameFixPrompt(problems: string[], note?: string): string {
  const list = problems.map((p) => clip(p, 300)).filter(Boolean).slice(0, GAME_AGENT_LIMITS.problems);
  const extra = clip(note, GAME_AGENT_LIMITS.fixChars);
  const parts = ["Corrigir erros do jogo (Vertal Game Kit 3D): mude só os dados em src/game/* (nunca src/engine/*)."];
  if (list.length) parts.push("Problemas encontrados pelo self-test/QA:", ...list.map((p) => `- ${p}`));
  if (extra) parts.push("", extra);
  return parts.join("\n");
}

/** Problemas do check como lista plana (para o fix). */
export function flattenProblems(byFile: Record<string, string[]>): string[] {
  const out: string[] = [];
  for (const [path, msgs] of Object.entries(byFile)) for (const m of msgs) out.push(`${path}: ${m}`);
  return out.slice(0, GAME_AGENT_LIMITS.problems);
}

// ─── Leitura do stream do vibe-code-agent ───────────────────────────────────────────────────────────────────────
export interface VibeStreamState { conversationId?: string; projectId?: string; reply?: string; done?: string; error?: string; files: string[]; gameKit?: boolean; committed: boolean }

export function readVibeEvents(raw: string, prev?: VibeStreamState): VibeStreamState {
  const s: VibeStreamState = prev ? { ...prev, files: [...prev.files] } : { files: [], committed: false };
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith("data: ")) continue;
    let e: Record<string, unknown>;
    try { e = JSON.parse(line.slice(6)); } catch { continue; }
    if (isUuid(e.conversationId) && !s.conversationId) s.conversationId = String(e.conversationId).toLowerCase();
    if (isUuid(e.projectId) && !s.projectId) s.projectId = String(e.projectId).toLowerCase();
    const k = e.kind;
    if (k === "game_kit") s.gameKit = true;
    if ((k === "diff" || k === "edit_file" || k === "commit") && typeof e.path === "string" && !s.files.includes(e.path) && s.files.length < 200) s.files.push(e.path);
    if (k === "commit") s.committed = true;
    if (k === "reply" && typeof e.detail === "string") s.reply = e.detail.slice(0, 2000);
    if (k === "done") s.done = String(e.title ?? "done").slice(0, 200);
    if (k === "error") s.error = String(e.detail ?? e.title ?? "error").slice(0, 400);
  }
  return s;
}

// ─── Agentes que usam (texto para o prompt do Vertal Chat) ──────────────────────────────────────────────────────
export interface GameAgentAction {
  tool: "game_agent";
  op: Exclude<GameAgentOp, "capabilities" | "job"> | "capabilities" | "job";
  brief?: string;
  title?: string;
  lang?: GameLang;
  size?: GameSize;
  realism?: "stylized" | "cinematic";
  conversationId?: string;
  project?: string;
  store?: GameAgentStore;
  problems?: string[];
  note?: string;
  job?: string;
}

export const GAME_AGENT_PRICE_LABEL = "grátis; construir e corrigir usam os créditos de sempre do Vibe Code; QA, exportar e teste online usam as cotas diárias do Game Kit";

export const GAME_AGENT_TOOL_PROMPT =
  '- {"tool":"game_agent","op":"create|status|fix|check|qa|export|job|online_check|capabilities","brief":"pedido/história (create)","title":"opcional","lang":"pt|en|es","size":"tiny|short|full","realism":"stylized|cinematic","conversationId":"uuid da conversa do Vibe Code (status/fix)","project":"uuid do projeto do jogo (check/qa/export/online_check)","store":"android|desktop|itch|steam|web","problems":["problema 1"],"note":"o que corrigir","job":"uuid (job)"} → ' +
  "agente de jogos do Vertal (mesma capacidade para todos os agentes): create faz um jogo 3D do zero pelo Vibe Code com o Vertal Game Kit (créditos de sempre do Vibe Code) e devolve conversa/projeto; " +
  "status diz se terminou; check roda o self-test no servidor (playtest dos dados + motor atual) e lista problemas; fix manda esses problemas (ou o pedido do usuário) para \"Corrigir erros\" na mesma conversa; " +
  "qa roda a checagem por visão nos quadros do self-test do Preview (cota diária); export monta o pacote no navegador e põe na fila Android (APK+AAB) / PC (Windows/Linux/macOS, pronto para Steam) / itch.io (conta já conectada) — Steam e web abrem a tela Publicar jogo (senha só lá); " +
  "job lê a fila e os links de download; online_check testa save na nuvem, conquistas e placar.";

export const GAME_AGENT_RULES =
  "Agente de jogos (game_agent): use quando o usuário pedir um jogo e disser \"pode fazer\"/\"cria direto\" ou quando outro agente (Esquadrão, LOUCA) pedir um jogo/anúncio jogável; " +
  "para jogo de história longo, a entrevista do brief continua valendo antes do create. Ordem boa: create → status até terminar → check → (fix se houver problemas, no máximo 2 voltas) → ofereça qa no Preview e export. " +
  "Nunca peça senha/chave na conversa (Steam e itch.io conectam na tela Publicar jogo). Não invente preço: construir usa os créditos do Vibe Code; exportar e QA usam as cotas diárias.";

const WORDS = /(^|[^\p{L}])(jogos?|games?|juegos?|joguinhos?|playable|jog[aá]vel|minigame|mini-game|mini jogo|anúncio jogável|anuncio jogavel|apk|android|steam|itch)(?=$|[^\p{L}])/iu;
export function wantsGameAgent(texts: Array<string | unknown>): boolean {
  return texts.some((t) => {
    const s = typeof t === "string" ? t : JSON.stringify(t ?? "");
    return WORDS.test(s) || s.includes('"tool":"game_agent"');
  });
}

/** Pedido de construir que é um JOGO (LOUCA: a passagem vira o agente de jogos em vez do Vibe Code genérico). Jogos 2D simples ficam no Vibe Code de sempre. */
const GAME_ASK = /(^|[^\p{L}])(jogos?|joguinhos?|games?|videogames?|juegos?|jueguitos?)(?=$|[^\p{L}])/iu;
const TWO_D = /(^|[^\p{L}])(2d|jogo da velha|tic[- ]tac[- ]toe|snake|tetris|quiz|trivia|mem[oó]ria|memory game|cartas|xadrez|chess|damas|sudoku|ca[çc]a[- ]palavras?|forca|hangman)(?=$|[^\p{L}])/iu;
export function looksGameRequest(text: string | null | undefined): boolean {
  const t = String(text ?? "");
  return GAME_ASK.test(t) && !TWO_D.test(t);
}

const STR_PROBLEMS = (v: unknown) => (Array.isArray(v) ? v.map((x) => clip(x, 300)).filter(Boolean).slice(0, GAME_AGENT_LIMITS.problems) : []);

/** Valida a ação do modelo do chat. Inválida → null (some, como nas outras ferramentas). */
export function parseGameAgentAction(a: Record<string, unknown>): GameAgentAction | null {
  const op = String(a.op ?? "") as GameAgentOp;
  if (!(GAME_AGENT_OPS as readonly string[]).includes(op)) return null;
  const out: GameAgentAction = { tool: "game_agent", op };
  const brief = clip(a.brief ?? a.prompt, GAME_AGENT_LIMITS.briefChars);
  if (op === "create") { if (brief.length < 4) return null; out.brief = brief; }
  const title = clip(a.title, GAME_AGENT_LIMITS.titleChars); if (title) out.title = title;
  if (a.lang === "pt" || a.lang === "en" || a.lang === "es") out.lang = a.lang;
  if (a.size === "tiny" || a.size === "short" || a.size === "full") out.size = a.size;
  if (a.realism === "stylized" || a.realism === "cinematic") out.realism = a.realism;
  if (isUuid(a.conversationId)) out.conversationId = String(a.conversationId).toLowerCase();
  if (isUuid(a.project)) out.project = String(a.project).toLowerCase();
  if ((GAME_AGENT_STORES as readonly string[]).includes(String(a.store))) out.store = a.store as GameAgentStore;
  const problems = STR_PROBLEMS(a.problems); if (problems.length) out.problems = problems;
  const note = clip(a.note, GAME_AGENT_LIMITS.fixChars); if (note) out.note = note;
  if (isUuid(a.job)) out.job = String(a.job).toLowerCase();
  if ((op === "status" || op === "fix") && !out.conversationId) return null;
  if (op === "fix" && !out.problems && !out.note) return null;
  if ((op === "check" || op === "qa" || op === "export" || op === "online_check") && !out.project) return null;
  if (op === "export" && !out.store) return null;
  if (op === "job" && !out.job) return null;
  return out;
}
