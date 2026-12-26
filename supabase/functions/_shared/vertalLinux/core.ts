// Vertal Linux · agente de código dentro de um projeto + terminal Linux. Módulo PURO (Deno, navegador e vitest).
// Portado do LOUCA (server/linux.ts, commit a2ea2f6; guia docs LINUX-PORTING.md). Pedido do Laércio 11/12/2026 01:00.
// Regra de produto: A PESSOA ESCOLHE, por projeto, onde o Linux roda — Nuvem (sandbox na nuvem do Vertal, um volume
// por projeto) ou Local (Linux dentro do celular, só no app Android). Nunca escolhemos por ela, nunca trocamos sozinhos.
//
// Flags (chaves dentro do segredo JSON VERTAL_GPU_CONFIG; o projeto Supabase está no teto de 100 segredos):
//   VERTAL_LINUX_AGENT_ENABLED   "true" liga. Vazio/qualquer outra coisa = DESLIGADO (a função responde 404).
//   VERTAL_LINUX_AGENT_USER_IDS  uuids separados por vírgula. Vazio = só a conta do Laércio. "*" NÃO é aceito aqui
//                                (abrir para todos é decisão dele e precisa de mudança de código consciente).
//   VERTAL_LINUX_AGENT_PRICES    JSON que muda preços sem deploy (ex.: {"agentHold":5}). Aumento de preço = OK dele.
//   VERTAL_LINUX_URL / VERTAL_LINUX_TOKEN  endereço e token do controlador de sandboxes (app Modal "vertal-linux").
import { checkCommand, hasSecret, safePath, type Verdict } from "./safety.ts";

export { checkCommand, hasSecret, safePath, type Verdict };

type Env = Record<string, string | undefined>;
export type Mode = "cloud" | "local";
export type Lang = "pt" | "en" | "es";

export const LINUX_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"] as const; // Laércio (única conta admin hoje)
export const RECHARGE_URL = "https://vertal.dev/pricing#topup-title";
export const LEDGER_CATEGORY = "vertal_linux";
export const MAX_PROJECTS = 50;
export const MAX_ACTIVE_RUNS = 2;
export const RUN_STALE_MS = 20 * 60_000;
export const CREDIT_USD = 0.03;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ON = /^(1|true|yes|on|sim|ligado)$/i;
const KEY_RE = /^VERTAL_LINUX_[A-Z_]+$/;

/** Traz VERTAL_LINUX_* de dentro do VERTAL_GPU_CONFIG. Segredo avulso com o mesmo nome vence. */
export function linuxEnvFrom(env: Env): Env {
  const out: Env = { ...env };
  const raw = String(env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!KEY_RE.test(k) || String(out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
    else if (Array.isArray(v)) out[k] = v.map((x) => String(x ?? "")).join(",");
    else if (v && typeof v === "object") out[k] = JSON.stringify(v);
  }
  return out;
}

/** Preços em créditos inteiros (1 crédito = US$0,03). */
export interface Prices {
  agentHold: number; // reserva por pedido ao agente (devolve o que sobrar)
  agentMin: number; // mínimo por pedido concluído
  retailMarkup: number; // 1,69 (varejo Vertal: chat/código)
  wholesaleMarkup: number; // 1,20 (atacado da API Vertal AI)
  cloudStart: number; // ligar o Linux na nuvem (+ cloudBlock = 2 no total, inclui os primeiros 5 min)
  cloudBlock: number; // cada bloco de uso
  cloudBlockMin: number; // minutos por bloco
  maxSteps: number;
}
export const DEFAULT_PRICES: Prices = { agentHold: 5, agentMin: 1, retailMarkup: 1.69, wholesaleMarkup: 1.2, cloudStart: 1, cloudBlock: 1, cloudBlockMin: 5, maxSteps: 2000 }; // LONG_RUN (2026-12-20): era 14; mesmo teto dos agentes Vertal (VERTAL_AGENT_MAX_STEPS)

export interface LinuxConfig {
  enabled: boolean;
  userIds: string[];
  prices: Prices;
  url: string;
  token: string;
}

function pricesFrom(raw: string | undefined): Prices {
  const out: Prices = { ...DEFAULT_PRICES };
  if (!raw?.trim()) return out;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    for (const k of Object.keys(out) as Array<keyof Prices>) {
      const n = Number(o?.[k]);
      if (o && k in o && Number.isFinite(n) && n >= 0 && n <= (k === "maxSteps" ? 2000 : 1000)) out[k] = n; // LONG_RUN: passos até 2000
    }
  } catch { /* JSON ruim = padrões */ }
  return out;
}

export function linuxConfig(envIn: Env): LinuxConfig {
  const env = linuxEnvFrom(envIn);
  const ids = String(env.VERTAL_LINUX_AGENT_USER_IDS ?? "")
    .replace(/[[\]"]/g, "")
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => UUID_RE.test(s)); // "*" é ignorado de propósito
  return {
    enabled: ON.test(String(env.VERTAL_LINUX_AGENT_ENABLED ?? "").trim()),
    userIds: ids.length ? ids : [...LINUX_OWNER_IDS],
    prices: pricesFrom(env.VERTAL_LINUX_AGENT_PRICES),
    url: String(env.VERTAL_LINUX_URL ?? "").trim().replace(/\/+$/, ""),
    token: String(env.VERTAL_LINUX_TOKEN ?? "").trim(),
  };
}

export function linuxAllowed(cfg: LinuxConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.userIds.includes(String(userId).trim().toLowerCase());
}

/** Créditos de varejo a partir do custo em créditos de atacado (×1,20) → ×1,69. */
export function retailFromWholesale(wholesale: number, p: Prices = DEFAULT_PRICES): number {
  if (!(wholesale > 0)) return 0;
  return Math.ceil((wholesale / p.wholesaleMarkup) * p.retailMarkup - 1e-9);
}
/** Custo real em US$ → créditos de atacado (como a API Vertal AI devolve). */
export function wholesaleFromUsd(costUsd: number, p: Prices = DEFAULT_PRICES): number {
  if (!(costUsd > 0)) return 0;
  return (costUsd * p.wholesaleMarkup) / CREDIT_USD;
}
/** Quanto cobrar no fim de um pedido ao agente: entre o mínimo e a reserva; zero se falhou. */
export function agentCharge(wholesale: number, ok: boolean, p: Prices = DEFAULT_PRICES): number {
  if (!ok) return 0;
  return Math.min(p.agentHold, Math.max(p.agentMin, retailFromWholesale(wholesale, p)));
}
/** LONG_RUN: mesma conta de agentCharge, mas o teto é o total reservado no pedido (a reserva é renovada de agentHold em
 * agentHold enquanto há saldo). Com uma reserva só, dá exatamente o mesmo valor de antes. */
export function agentChargeUpTo(wholesale: number, ok: boolean, held: number, p: Prices = DEFAULT_PRICES): number {
  if (!ok) return 0;
  return Math.min(Math.max(held, 0), Math.max(p.agentMin, retailFromWholesale(wholesale, p)));
}
export const cloudStartCost = (p: Prices = DEFAULT_PRICES) => p.cloudStart + p.cloudBlock;

export const lang = (l: unknown): Lang => {
  const s = String(l ?? "pt").slice(0, 2).toLowerCase();
  return s === "en" ? "en" : s === "es" ? "es" : "pt";
};

export function noCreditLine(needed: number, balance: number, l: Lang): string {
  return {
    pt: `Você precisa de ${needed} créditos e tem ${balance}. Recarregue para continuar.`,
    en: `You need ${needed} credits and have ${balance}. Top up to continue.`,
    es: `Necesitas ${needed} créditos y tienes ${balance}. Recarga para continuar.`,
  }[l];
}

export function noCreditBody(needed: number, balance: number | null, l: Lang, extra: Record<string, unknown> = {}) {
  const bal = balance ?? 0;
  return { ok: false, error: "insufficient_credits", needed, balance: bal, missing: Math.max(0, needed - bal), recharge_url: RECHARGE_URL, line: noCreditLine(needed, bal, l), ...extra };
}

// ── Agente ──────────────────────────────────────────────────────────────────────────────────────────────
export interface Action { id: string; tool: "run" | "write" | "read" | "list"; cmd?: string; path?: string; content?: string; verdict?: Verdict }
export interface ActResult { code?: number; out?: string; err?: string; skipped?: string }
export type Ev = { type: "say"; text: string } | { type: "action"; action: Action; result?: ActResult };

export function agentSystem(mode: Mode, l: Lang): string {
  const where = mode === "cloud"
    ? "You work inside a Debian Linux sandbox in the cloud (bash, git, python3, pip, node, curl, apt). The project folder is the current directory (/work); files there are saved. The sandbox reaches only the public internet."
    : "You work inside a Linux (Alpine, proot) that runs on the user's own Android phone. Install packages with \"apk add\". The project folder is the current directory; files there stay on the phone. It can reach the user's home network (their router, their TV, their devices) only for the user's own things.";
  const language = l === "en" ? 'Write "say" in simple English.' : l === "es" ? 'Write "say" in Spanish.' : 'Write "say" in Brazilian Portuguese.';
  return `You are the Vertal coding agent. ${where}
Speak in a clear, friendly and concise way. ${language}

Work in small steps. Reply with ONE JSON object and nothing else:
{"say":"short message to the user (plan, progress or final answer)","actions":[...],"done":false}
Actions (at most 8 per reply; JSON strings must escape double quotes as \\" and newlines as \\n):
 {"tool":"run","cmd":"shell command"}            run a command in the project folder (bash -lc)
 {"tool":"write","path":"relative/path","content":"full file content"}   create or replace a file
 {"tool":"read","path":"relative/path"}          read a file
 {"tool":"list","path":"."}                      list files
After actions you get their results and continue. When the task is finished (or impossible), reply with "actions":[] and "done":true and a short summary in "say" (what you did, how to run it).
Rules:
- Only work on the user's own project and the user's own devices on their own network. Never scan, attack or brute-force other people's devices, networks or accounts; never steal or extract credentials; never bypass logins, paywalls or someone else's account; never message third parties or act on dating apps for the user. If asked, refuse in one line and offer a legit alternative.
- Never write passwords, tokens or API keys into project files; use environment variables or a .env the user fills in themselves.
- Destructive commands (rm -r, wiping disks, flashing devices, force-push, reboot) need the user's confirmation: the app asks them for you. Prefer safe alternatives.
- Commands time out after 2 minutes: avoid servers that never exit (start them with "timeout 20s ..." or in the background with "nohup ... &").
- Keep outputs short (use head/tail). Be efficient: few steps.`;
}

/** Conserta o JSON comum de modelo: quebras de linha/tab cruas dentro de strings e escapes inválidos. */
export function repairJson(t: string): string {
  let out = "", inStr = false;
  const stack: string[] = [];
  const next = (k: number) => { let m = k; while (m < t.length && /\s/.test(t[m])) m++; return m; };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (!inStr) {
      if (c === '"') inStr = true;
      else if (c === "{" || c === "[") stack.push(c);
      else if (c === "}" || c === "]") stack.pop();
      out += c;
      continue;
    }
    if (c === "\\") {
      const n = t[i + 1];
      if (n !== undefined && '"\\/bfnrtu'.includes(n)) { out += c + n; i++; } else if (n !== undefined) { out += n === "'" ? "'" : `\\\\${n}`; i++; }
      continue;
    }
    if (c === '"') {
      const j = next(i + 1), ch = t[j] ?? "", top = stack[stack.length - 1];
      const after = t[next(j + 1)] ?? "";
      const closes = j >= t.length ||
        (top === "{" && (ch === ":" || (ch === "," && after === '"') || (ch === "}" && (after === "" || ",}]".includes(after))))) ||
        (top === "[" && ((ch === "," && /["{[]/.test(after)) || (ch === "]" && (after === "" || ",}]".includes(after)))));
      if (closes) { inStr = false; out += c; } else out += '\\"';
      continue;
    }
    if (c === "\n") { out += "\\n"; continue; }
    if (c === "\r") { out += "\\r"; continue; }
    if (c === "\t") { out += "\\t"; continue; }
    out += c.charCodeAt(0) < 0x20 ? " " : c;
  }
  return out;
}

let seq = 0;
const shortId = () => `${Date.now().toString(36).slice(-4)}${(seq++ % 1296).toString(36).padStart(2, "0")}${Math.random().toString(36).slice(2, 4)}`;

/** Extrai o JSON da resposta do modelo (tolerante a ```json, texto em volta e formatos alternativos de ação). */
export function parseAgent(text: string): { say: string; actions: Action[]; done: boolean; rawCount?: number } | null {
  let t = text.trim();
  const a = t.indexOf("{");
  if (a < 0) return null;
  let depth = 0, inStr = false, end = -1;
  for (let i = a; i < t.length; i++) {
    const c = t[i];
    if (inStr) { if (c === "\\") i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}") { depth--; if (depth === 0) { end = i; break; } }
  }
  t = end > 0 ? t.slice(a, end + 1) : t.slice(a, t.lastIndexOf("}") + 1);
  let o: { say?: unknown; actions?: unknown; done?: unknown; tools?: unknown };
  try { o = JSON.parse(t); } catch { try { o = JSON.parse(repairJson(t)); } catch { return null; } }
  const raw = Array.isArray(o.actions) ? o.actions : Array.isArray(o.tools) ? o.tools : [];
  const actions: Action[] = [];
  const str = (...v: unknown[]) => { for (const x of v) if (typeof x === "string" && x) return x; return undefined; };
  for (const r0 of (raw as unknown[]).slice(0, 8) as Array<Record<string, unknown>>) {
    if (!r0 || typeof r0 !== "object") continue;
    let x: Record<string, unknown> = r0;
    let tool = String(str(r0.tool, r0.type, r0.action, r0.name) ?? "").toLowerCase();
    for (const k of ["run", "write", "read", "list", "bash", "shell", "exec"]) {
      if (!tool && k in r0) { tool = k; const v = r0[k]; x = typeof v === "object" && v ? { ...(v as Record<string, unknown>) } : { cmd: v, path: v }; }
    }
    if (["bash", "shell", "exec", "command", "run_command", "execute"].includes(tool)) tool = "run";
    if (["write_file", "create_file", "file"].includes(tool)) tool = "write";
    if (["read_file", "cat"].includes(tool)) tool = "read";
    if (["ls", "list_files"].includes(tool)) tool = "list";
    const cmd = str(x.cmd, x.command, x.input);
    const path = str(x.path, x.file, x.filename, x.name !== tool ? x.name : undefined);
    const content = typeof x.content === "string" ? x.content : typeof x.text === "string" ? x.text : typeof x.code === "string" ? x.code : undefined;
    if (tool === "run" && cmd) actions.push({ id: shortId(), tool, cmd: cmd.slice(0, 6000) });
    else if (tool === "write" && path && content !== undefined) actions.push({ id: shortId(), tool, path, content: content.slice(0, 200_000) });
    else if (tool === "read" && path) actions.push({ id: shortId(), tool, path });
    else if (tool === "list") actions.push({ id: shortId(), tool, path: path ?? "." });
  }
  return { say: typeof o.say === "string" ? o.say.slice(0, 4000) : "", actions, done: o.done === true || (!actions.length && o.done !== false), rawCount: raw.length };
}

/** Decide o que cada ação precisa: ok, confirmação (destrutiva) ou bloqueio. */
export function judge(a: Action, mode: Mode): Verdict {
  if (a.tool === "run") return checkCommand(a.cmd ?? "", mode);
  const p = safePath(a.path === "." && a.tool === "list" ? "x" : a.path);
  if (!p) return { kind: "blocked", why: "bad_path" };
  if (a.tool === "write" && hasSecret(a.content ?? "")) return { kind: "blocked", why: "secret_in_file" };
  return { kind: "ok" };
}

const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
export function b64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Ação → comando de shell (nuvem). */
export function actionCommand(a: Action): { cmd: string; stdin?: string } {
  if (a.tool === "run") return { cmd: a.cmd! };
  if (a.tool === "list") { const p = a.path && a.path !== "." ? safePath(a.path) ?? "." : "."; return { cmd: `find ${q(p)} -maxdepth 3 -not -path '*/.git/*' -not -path '*/node_modules/*' | head -200` }; }
  const p = safePath(a.path)!;
  if (a.tool === "read") return { cmd: `head -c 20000 -- ${q(p)}` };
  return { cmd: `mkdir -p -- "$(dirname -- ${q(p)})" && cat > ${q(p)} && echo "escrito: ${p.replace(/["$`\\]/g, "")} ($(wc -c < ${q(p)}) bytes)"`, stdin: b64(a.content ?? "") };
}

export const cut = (s: string, n = 3500) => (s.length <= n ? s : `${s.slice(0, n / 2)}\n…[cortado]…\n${s.slice(-n / 2)}`);
export function resultText(a: Action, r: ActResult): string {
  const head = a.tool === "run" ? `$ ${cut(a.cmd ?? "", 300)}` : `${a.tool} ${a.path ?? ""}`;
  if (r.skipped) return `${head}\n[not run: ${r.skipped}]`;
  return `${head}\n[exit ${r.code ?? "?"}]\n${cut(`${r.out ?? ""}${r.err ? `\n[stderr]\n${r.err}` : ""}`)}`;
}
export function compactHist(h: Array<{ role: string; content: string }>): Array<{ role: string; content: string }> {
  if (h.length <= 12) return h;
  return [h[0], { role: "user", content: "[earlier steps omitted]" }, ...h.slice(-10)];
}

export const STEP_LINES = {
  maxSteps: { pt: "Cheguei no limite de passos deste pedido. Peça de novo que eu continuo.", en: "I reached the step limit for this request. Ask again to continue.", es: "Llegué al límite de pasos de este pedido. Pide de nuevo para seguir." },
  reserve: { pt: "Este pedido usou a reserva inteira. Peça de novo que eu continuo de onde parei.", en: "This request used its whole reserve. Ask again to continue.", es: "Este pedido usó toda su reserva. Pide de nuevo para seguir." },
  credits: { pt: "Parei aqui: seus créditos acabaram. Recarregue e peça de novo que eu continuo de onde parei.", en: "I stopped here: your credits ran out. Top up and ask again to continue from here.", es: "Me detuve aquí: se acabaron tus créditos. Recarga y pide de nuevo para seguir desde aquí." },
  loop: { pt: "Parei: a mesma ação falhou várias vezes seguidas. Veja os resultados acima e me diga como seguir.", en: "I stopped: the same action kept failing. Check the results above and tell me how to continue.", es: "Me detuve: la misma acción falló varias veces. Mira los resultados arriba y dime cómo seguir." },
  badFormat: { pt: "O agente se enrolou no formato. Parei e devolvi os créditos. Tente de novo com um pedido mais simples.", en: "The agent got confused with the format. I stopped and gave back the credits. Try again with a simpler request.", es: "El agente se confundió con el formato. Paré y devolví los créditos. Intenta de nuevo con un pedido más simple." },
} as const;
