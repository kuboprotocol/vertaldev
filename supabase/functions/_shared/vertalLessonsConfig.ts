// Memória que aprende com os próprios erros (Vertal Chat + Vibe Code): configuração + proteção de chaves.
// Módulo PURO (sem Deno, sem rede); o Vitest testa isto (src/test/vertal-lessons.test.ts).
//
//   • VERTAL_LESSONS_ENABLED (desligado por padrão) + allowlist VERTAL_LESSONS_USER_IDS
//     (sem lista = só a conta de teste do Laércio; "*" = todos).
//   • VERTAL_LESSONS_CHAT (padrão ligado quando a flag está ligada): lições do Vertal Chat.
//   • VERTAL_LESSONS_VIBE (padrão ligado quando a flag está ligada): lições do Vibe Code.
//   • VERTAL_LESSONS_MAX_TOKENS (padrão 400; 50–2000): teto do bloco de lições por pedido.
//   Pode vir como segredo avulso ou como chave dentro do segredo JSON VERTAL_GPU_CONFIG
//   (o projeto está no limite de 100 segredos). O segredo avulso vence.
//
// Revive só a parte "lições de erro" do PR #346 (comandos "/" ficaram de fora). Complementa o Motor
// Vertal de Skills: o motor aprende MÉTODOS (global, por tarefa concluída); as lições guardam, por
// usuário, o erro + a correção que ele confirmou (Chat: pedido → correção dele; Vibe Code: erro de
// build/runtime → arquivos/correção). Nunca guarda segredo.

type Env = Record<string, string | undefined>;

export const VERTAL_LESSONS_TEST_USER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const truthy = (v: string | undefined) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());
const falsy = (v: string | undefined) => /^(0|false|no|off|nao|não)$/i.test((v ?? "").trim());
const FLAG_KEY = /^VERTAL_LESSONS_[A-Z_]+$/;

/** Traz VERTAL_LESSONS_* de dentro do VERTAL_GPU_CONFIG. O segredo avulso vence. */
export function vertalLessonsEnvFrom(env: Env): Env {
  const out: Env = { ...env };
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!FLAG_KEY.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
    else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === "string").join(",");
  }
  return out;
}

export interface VertalLessonsConfig {
  enabled: boolean;
  userIds: string[];
  allUsers: boolean;
  chat: boolean;
  vibe: boolean;
  maxTokens: number;
}

export function loadVertalLessonsConfig(envIn: Env): VertalLessonsConfig {
  const env = vertalLessonsEnvFrom(envIn);
  const rawIds = (env.VERTAL_LESSONS_USER_IDS ?? "").trim();
  const ids = (rawIds || VERTAL_LESSONS_TEST_USER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const maxTok = Number.parseInt(env.VERTAL_LESSONS_MAX_TOKENS ?? "", 10);
  return {
    enabled: truthy(env.VERTAL_LESSONS_ENABLED),
    userIds: ids.filter((s) => UUID_RE.test(s)),
    allUsers: ids.includes("*"),
    chat: !falsy(env.VERTAL_LESSONS_CHAT),
    vibe: !falsy(env.VERTAL_LESSONS_VIBE),
    maxTokens: Number.isFinite(maxTok) && maxTok >= 50 && maxTok <= 2000 ? maxTok : 400,
  };
}

/** Lições ligadas para este usuário? Flag + allowlist (sem lista = só a de teste). */
export function vertalLessonsAllowed(cfg: VertalLessonsConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.allUsers || cfg.userIds.includes(userId.toLowerCase());
}

// ---------------------------------------------------------------------------
// Proteção de chaves (do PR #346): nada que pareça chave entra numa lição.
// ---------------------------------------------------------------------------

interface SecretRule {
  kind: string;
  re: RegExp;
  group?: number;
}

const SECRET_RULES: SecretRule[] = [
  { kind: "vertal_ai", re: /\bvtl_ai_[A-Za-z0-9_-]{20,}/g },
  { kind: "stripe", re: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}/g },
  { kind: "stripe_webhook", re: /\bwhsec_[A-Za-z0-9]{16,}/g },
  { kind: "anthropic", re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { kind: "openrouter", re: /\bsk-or-[A-Za-z0-9_-]{20,}/g },
  { kind: "openai", re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/g },
  { kind: "github", re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g },
  { kind: "google", re: /\bAIza[0-9A-Za-z_-]{30,}/g },
  { kind: "slack", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  { kind: "aws", re: /\bAKIA[0-9A-Z]{16}\b/g },
  { kind: "groq", re: /\bgsk_[A-Za-z0-9]{20,}/g },
  { kind: "huggingface", re: /\bhf_[A-Za-z0-9]{20,}/g },
  { kind: "resend", re: /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{10,}/g },
  { kind: "jwt", re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  { kind: "private_key", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g },
  { kind: "bearer", re: /\bBearer\s+([A-Za-z0-9._~+/=-]{24,})/g, group: 1 },
  {
    kind: "generic",
    re: /\b(?:[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET)|api[\s_-]?key|chave(?:\s+d[ae]\s+api)?|token|secret|segredo)\b["']?\s*(?:[:=]|\s[ée]\s|\sis\s)\s*["']?([A-Za-z0-9_\-./+=]{20,})/gi,
    group: 1,
  },
];

export function shannonEntropy(s: string): number {
  if (!s) return 0;
  const freq = new Map<string, number>();
  for (const c of s) freq.set(c, (freq.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of freq.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

const LONE_TOKEN = /(?<![A-Za-z0-9_/.:-])([A-Za-z0-9_-]{32,}|[A-Za-z0-9+/]{40,}={0,2})(?![A-Za-z0-9_/.-])/g;

function looksRandom(tok: string): boolean {
  if (/^[a-z-]+$/.test(tok) || /^[A-Z_]+$/.test(tok) || /^\d+$/.test(tok)) return false;
  const classes = [/[a-z]/, /[A-Z]/, /\d/].filter((re) => re.test(tok)).length;
  return classes >= 2 && shannonEntropy(tok) >= 3.6;
}

function findSecrets(text: string): Array<{ start: number; end: number }> {
  if (!text || typeof text !== "string") return [];
  const found: Array<{ start: number; end: number }> = [];
  const overlaps = (s: number, e: number) => found.some((f) => s < f.end && e > f.start);
  for (const rule of SECRET_RULES) {
    rule.re.lastIndex = 0;
    for (const m of text.matchAll(rule.re)) {
      const value = rule.group ? m[rule.group] : m[0];
      if (!value) continue;
      const offset = rule.group ? m[0].lastIndexOf(value) : 0;
      const start = (m.index ?? 0) + offset;
      const end = start + value.length;
      if (overlaps(start, end)) continue;
      if (rule.kind === "generic" && !looksRandom(value)) continue;
      if (rule.kind !== "private_key" && (shannonEntropy(value) < 3 || /x{6,}|\.{3}|your[_-]?key|sua[_-]?chave/i.test(value))) continue;
      found.push({ start, end });
    }
  }
  for (const m of text.matchAll(LONE_TOKEN)) {
    const value = m[1];
    const start = m.index ?? 0;
    const end = start + value.length;
    if (overlaps(start, end)) continue;
    const before = text.slice(Math.max(0, start - 200), start);
    if (/https?:\/\/\S*$/.test(before)) continue;
    if (/^[0-9a-f]+$/i.test(value)) continue;
    if (!looksRandom(value)) continue;
    found.push({ start, end });
  }
  return found.sort((a, b) => a.start - b.start);
}

export const hasSecret = (text: string): boolean => findSecrets(text).length > 0;

/** Troca cada chave por um marcador (padrão: vazio). */
export function redactSecrets(text: string, mark = ""): string {
  const found = findSecrets(text);
  if (!found.length) return text;
  let out = "";
  let at = 0;
  for (const f of found) {
    out += text.slice(at, f.start) + mark;
    at = f.end;
  }
  return out + text.slice(at);
}
