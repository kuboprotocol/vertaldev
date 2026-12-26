// Publicar jogo (itch.io + Steam) · regras puras (Deno, navegador e vitest). Ver docs/PUBLICAR-JOGO.md.
//
// Liga/desliga (o primeiro que tiver valor vence):
//   1. segredo avulso ou chave no VERTAL_GPU_CONFIG: VERTAL_GAME_PUBLISH_ENABLED / VERTAL_GAME_PUBLISH_USER_IDS
//   2. Supabase Vault: game_publish_enabled / game_publish_user_ids (função get_game_publish_config)
//   3. padrão: LIGADO SÓ para a conta do Laércio (nunca para os outros).
// Valores de ENABLED: "false"/"0"/"off" = ninguém; "all"/"todos"/"*" = todos; qualquer outro = lista.
// USER_IDS vazio = só a conta do Laércio; "*" = todos.

export type GpEnv = Record<string, string | undefined>;
export const GAME_PUBLISH_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OFF = /^(0|false|no|off|nao|não|desligado)$/i;
const ALL = /^(all|todos|\*|everyone)$/i;
const KEY_RE = /^VERTAL_GAME_PUBLISH_[A-Z_]+$/;

export interface GamePublishConfig {
  enabled: boolean;
  allUsers: boolean;
  userIds: string[];
}

/** Traz VERTAL_GAME_PUBLISH_* de dentro do VERTAL_GPU_CONFIG. O segredo avulso vence. */
export function gamePublishEnvFrom(env: GpEnv): GpEnv {
  const out: GpEnv = { ...env };
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  try {
    const cfg = JSON.parse(raw) as Record<string, unknown>;
    if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
    for (const [k, v] of Object.entries(cfg)) {
      if (!KEY_RE.test(k) || (out[k] ?? "").trim()) continue;
      out[k] = Array.isArray(v) ? v.map((x) => String(x ?? "")).join(",") : String(v ?? "");
    }
  } catch { /* JSON ruim = ignora */ }
  return out;
}

export function gamePublishConfig(envIn: GpEnv, vault?: { enabled?: string | null; user_ids?: string | null } | null): GamePublishConfig {
  const env = gamePublishEnvFrom(envIn);
  const en = String(env.VERTAL_GAME_PUBLISH_ENABLED ?? "").trim() || String(vault?.enabled ?? "").trim();
  const idsRaw = String(env.VERTAL_GAME_PUBLISH_USER_IDS ?? "").trim() || String(vault?.user_ids ?? "").trim();
  const ids = idsRaw
    .replace(/[[\]"]/g, "")
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s === "*" || UUID_RE.test(s));
  if (OFF.test(en)) return { enabled: false, allUsers: false, userIds: [] };
  return {
    enabled: true,
    allUsers: ALL.test(en) || ids.includes("*"),
    userIds: ids.filter((s) => s !== "*").length ? ids.filter((s) => s !== "*") : [...GAME_PUBLISH_OWNER_IDS],
  };
}

export function gamePublishAllowed(cfg: GamePublishConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.allUsers || cfg.userIds.includes(String(userId).trim().toLowerCase());
}

// ───────────────────────── itch.io ─────────────────────────

/** Chave de API do itch.io (itch.io/user/settings/api-keys): 40 caracteres alfanuméricos. */
export function validItchKey(k: unknown): boolean {
  return typeof k === "string" && /^[A-Za-z0-9]{20,80}$/.test(k.trim());
}

/** "https://fulano.itch.io/meu-jogo" → "fulano/meu-jogo". Também aceita "fulano/meu-jogo". */
export function itchTargetFrom(input: unknown): string | null {
  const s = String(input ?? "").trim();
  if (!s) return null;
  const direct = /^([a-z0-9][a-z0-9_-]{0,62})\/([a-z0-9][a-z0-9_-]{0,98})$/i.exec(s);
  if (direct) return `${direct[1].toLowerCase()}/${direct[2].toLowerCase()}`;
  try {
    const u = new URL(s);
    const m = /^([a-z0-9][a-z0-9_-]{0,62})\.itch\.io$/i.exec(u.hostname);
    const slug = u.pathname.split("/").filter(Boolean)[0] ?? "";
    if (m && /^[a-z0-9][a-z0-9_-]{0,98}$/i.test(slug)) return `${m[1].toLowerCase()}/${slug.toLowerCase()}`;
  } catch { /* não é URL */ }
  return null;
}

export function validItchChannel(c: unknown): string | null {
  const s = String(c ?? "").trim().toLowerCase();
  if (!s) return "html5";
  return /^[a-z0-9][a-z0-9._-]{0,39}$/.test(s) ? s : null;
}

export function validVersion(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return /^[A-Za-z0-9][A-Za-z0-9._+-]{0,31}$/.test(s) ? s : null;
}

export interface ItchGame { id: number; title: string; url: string; target: string | null; classification?: string; published?: boolean }

/** Resposta de GET https://itch.io/api/1/<key>/my-games → lista enxuta (só o que a tela usa). */
export function itchGamesFrom(json: unknown): ItchGame[] {
  const games = (json as { games?: unknown[] })?.games;
  if (!Array.isArray(games)) return [];
  return games.slice(0, 200).map((g) => {
    const o = (g ?? {}) as Record<string, unknown>;
    const url = String(o.url ?? "");
    return {
      id: Number(o.id ?? 0),
      title: String(o.title ?? "").slice(0, 120),
      url,
      target: itchTargetFrom(url),
      classification: typeof o.classification === "string" ? o.classification : undefined,
      published: typeof o.published === "boolean" ? o.published : undefined,
    };
  }).filter((g) => g.id > 0 && g.target);
}

// ───────────────────────── Steam (SteamPipe) ─────────────────────────

export type SteamPlatform = "windows" | "linux" | "mac";
export const STEAM_PLATFORMS: SteamPlatform[] = ["windows", "linux", "mac"];
export interface SteamSettings {
  app_id: string;
  depots: Partial<Record<SteamPlatform, string>>;
  builder: string;
  /** Branch para ligar depois do envio (nunca "default": a Steam não deixa pelo SteamCMD). Vazio = não liga. */
  set_live: string;
}

const STEAM_ID_RE = /^\d{3,10}$/;

/** Valida e limpa as configurações da Steam. Devolve {ok:false, error} com a chave do erro para a tela. */
export function steamSettingsFrom(raw: unknown): { ok: true; value: SteamSettings } | { ok: false; error: string } {
  const o = (raw ?? {}) as Record<string, unknown>;
  const app = String(o.app_id ?? "").trim();
  if (!STEAM_ID_RE.test(app)) return { ok: false, error: "app_id" };
  const dIn = (o.depots ?? {}) as Record<string, unknown>;
  const depots: Partial<Record<SteamPlatform, string>> = {};
  for (const p of STEAM_PLATFORMS) {
    const d = String(dIn[p] ?? "").trim();
    if (!d) continue;
    if (!STEAM_ID_RE.test(d)) return { ok: false, error: `depot_${p}` };
    depots[p] = d;
  }
  if (!Object.keys(depots).length) return { ok: false, error: "depots" };
  if (new Set(Object.values(depots)).size !== Object.keys(depots).length) return { ok: false, error: "depots_dup" };
  const builder = String(o.builder ?? "").trim();
  if (builder && !/^[A-Za-z0-9_.@-]{2,64}$/.test(builder)) return { ok: false, error: "builder" };
  const live = String(o.set_live ?? "").trim().toLowerCase();
  if (live === "default" || live === "public") return { ok: false, error: "set_live_default" };
  if (live && !/^[a-z0-9_-]{1,40}$/.test(live)) return { ok: false, error: "set_live" };
  return { ok: true, value: { app_id: app, depots, builder, set_live: live } };
}

const vdfStr = (s: string) => `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n\t]/g, " ")}"`;

/**
 * Scripts do SteamPipe (app_build + um depot_build por plataforma). `@ROOT@` é trocado pelo executor
 * pela pasta de trabalho (caminho absoluto). Conteúdo de cada plataforma em @ROOT@/content/<plataforma>.
 */
export function steamVdfs(s: SteamSettings, desc: string): Record<string, string> {
  const files: Record<string, string> = {};
  const depotLines: string[] = [];
  for (const p of STEAM_PLATFORMS) {
    const d = s.depots[p];
    if (!d) continue;
    const name = `depot_build_${d}.vdf`;
    depotLines.push(`\t\t${vdfStr(d)} ${vdfStr(name)}`);
    files[name] = [
      `"DepotBuild"`,
      `{`,
      `\t"DepotID" ${vdfStr(d)}`,
      `\t"ContentRoot" "@ROOT@/content/${p}/"`,
      `\t"FileMapping"`,
      `\t{`,
      `\t\t"LocalPath" "*"`,
      `\t\t"DepotPath" "."`,
      `\t\t"Recursive" "1"`,
      `\t}`,
      `\t"FileExclusion" "*.pdb"`,
      `}`,
      ``,
    ].join("\n");
  }
  files[`app_build_${s.app_id}.vdf`] = [
    `"AppBuild"`,
    `{`,
    `\t"AppID" ${vdfStr(s.app_id)}`,
    `\t"Desc" ${vdfStr(desc.slice(0, 120))}`,
    `\t"ContentRoot" "@ROOT@/content/"`,
    `\t"BuildOutput" "@ROOT@/output/"`,
    ...(s.set_live ? [`\t"SetLive" ${vdfStr(s.set_live)}`] : []),
    `\t"Depots"`,
    `\t{`,
    ...depotLines,
    `\t}`,
    `}`,
    ``,
  ].join("\n");
  return files;
}

/** Executável que a Steam deve abrir em cada sistema (Steamworks → Instalação → Opções de inicialização). */
export function steamLaunchPaths(exeName: string): Record<SteamPlatform, string> {
  const n = exeBaseName(exeName);
  return { windows: `${n}.exe`, linux: n, mac: `${n}.app` };
}

/** Nome do executável a partir do título (só letras/números ASCII; "Game" se sobrar nada). */
export function exeBaseName(title: string): string {
  const s = String(title ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join("")
    .slice(0, 40);
  return s || "Game";
}

// ───────────────────────── É um jogo? ─────────────────────────

const GAME_WORDS = /(^|[^\p{L}])(jogos?|games?|juego|play(er)?|jogador|fase|level|score|pontua[çc][ãa]o|placar|game ?over|sprite|arcade|plataforma|puzzle|quebra-cabe[çc]a|tetris|snake|cobrinha|pong|flappy|shooter|tiro|corrida|racing|rpg|vidas?|lives)(?=$|[^\p{L}])/iu;
const GAME_CODE = /(requestAnimationFrame|getContext\(\s*["'](2d|webgl2?)["']|phaser|three(\.module)?\.js|from\s+["']three["']|pixi(\.js)?|kaboom|babylon|excalibur|matter-js|planck|howler|keydown|gamepad)/i;

/** Heurística: o projeto parece um jogo? (título/arquivos). Só serve para oferecer itch.io/Steam primeiro. */
export function looksLikeGame(title: string, files: Array<{ path: string; content?: string }>): boolean {
  let code = 0;
  for (const f of files.slice(0, 400)) {
    const c = String(f.content ?? "").slice(0, 200_000);
    if (GAME_CODE.test(c)) code++;
    if (/\/(games?|scenes?|sprites?|levels?)\//i.test(f.path)) code++;
  }
  if (code >= 2) return true;
  return GAME_WORDS.test(title) && code >= 1 || (GAME_WORDS.test(title) && files.length === 0);
}

// ───────────────────────── Executor (GitHub Actions, OIDC) ─────────────────────────

export const RUNNER_AUDIENCE = "vertal-game-publish";
export const RUNNER_REPO = "kuboprotocol/vertaldev";
export const RUNNER_WORKFLOW = "kuboprotocol/vertaldev/.github/workflows/game-publish.yml@refs/heads/main";

/** Confere as claims do token OIDC do GitHub Actions (assinatura conferida à parte). */
export function runnerClaimsOk(c: Record<string, unknown>, nowSec: number): { ok: true } | { ok: false; reason: string } {
  if (c.iss !== "https://token.actions.githubusercontent.com") return { ok: false, reason: "iss" };
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(RUNNER_AUDIENCE)) return { ok: false, reason: "aud" };
  if (c.repository !== RUNNER_REPO) return { ok: false, reason: "repository" };
  if (c.ref !== "refs/heads/main") return { ok: false, reason: "ref" };
  if (c.job_workflow_ref !== RUNNER_WORKFLOW && c.workflow_ref !== RUNNER_WORKFLOW) return { ok: false, reason: "workflow" };
  if (!["workflow_dispatch", "schedule"].includes(String(c.event_name))) return { ok: false, reason: "event" };
  const exp = Number(c.exp ?? 0);
  const nbf = Number(c.nbf ?? c.iat ?? 0);
  if (!exp || exp < nowSec - 30) return { ok: false, reason: "exp" };
  if (nbf > nowSec + 60) return { ok: false, reason: "nbf" };
  return { ok: true };
}

export type JobStatus = "queued" | "running" | "needs_guard_code" | "done" | "failed" | "canceled";
export const FINAL_STATUSES: JobStatus[] = ["done", "failed", "canceled"];

/** Próximo estado permitido a partir do executor. */
export function runnerTransitionOk(from: JobStatus, to: JobStatus): boolean {
  if (FINAL_STATUSES.includes(from)) return false;
  if (to === "running") return from === "running" || from === "needs_guard_code";
  if (to === "needs_guard_code") return from === "running";
  return to === "done" || to === "failed";
}

/** Mensagem do executor: uma linha, sem segredos comuns, até 600 caracteres. */
export function cleanRunnerMessage(m: unknown, secrets: string[] = []): string {
  let s = String(m ?? "").replace(/[\u0000-\u001f]+/g, " ").trim();
  for (const x of secrets) if (x && x.length >= 3) s = s.split(x).join("***");
  return s.slice(0, 600);
}
