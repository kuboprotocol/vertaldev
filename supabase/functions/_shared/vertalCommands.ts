// Comandos "/" + agente guia + proteção de chaves (Vertal Chat e Vibe Code). Módulo PURO:
// sem Deno, sem DOM, sem rede. O navegador e as edge functions importam daqui; o Vitest testa
// exatamente isto (src/test/vertal-commands.test.ts).
//
//   • Configuração: VERTAL_COMMANDS_ENABLED (desligado por padrão) + allowlist
//     VERTAL_COMMANDS_USER_IDS (sem lista = só a de teste: a conta do Laércio; "*" = todos).
//     Pode vir como segredo avulso ou como chave dentro do segredo JSON VERTAL_GPU_CONFIG
//     (o projeto está no limite de 100 segredos). O segredo avulso vence.
//   • Proteção de chaves: detectar chave/token colado no texto e trocar por um marcador ANTES
//     de qualquer modelo ver. A chave nunca vai para o chat nem para o contexto do LLM.
//   • Guia: o pedido precisa de um conector/chave? Devolve UMA sugestão de comando
//     ("/conectar spotify") com 1–2 frases e os passos. Nunca bloqueia o fluxo.

type Env = Record<string, string | undefined>;

export const VERTAL_COMMANDS_TEST_USER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const truthy = (v: string | undefined) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());
const falsy = (v: string | undefined) => /^(0|false|no|off|nao|não)$/i.test((v ?? "").trim());
const FLAG_KEY = /^VERTAL_COMMANDS_[A-Z_]+$/;

// ---------------------------------------------------------------------------
// Configuração
// ---------------------------------------------------------------------------

/** Traz VERTAL_COMMANDS_* de dentro do VERTAL_GPU_CONFIG. O segredo avulso vence. */
export function vertalCommandsEnvFrom(env: Env): Env {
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

export interface VertalCommandsConfig {
  enabled: boolean;
  userIds: string[];
  allUsers: boolean;
  /** Sugestões do agente guia (padrão: ligadas quando os comandos estão ligados). */
  guide: boolean;
  /** Troca chaves coladas por marcador antes do modelo (padrão: ligada quando os comandos estão ligados). */
  redact: boolean;
  /** Memória que aprende com erros (padrão: DESLIGADA; liga em separado). */
  lessons: boolean;
  /** Teto das lições injetadas por pedido, em tokens (~4 caracteres por token). */
  lessonsMaxTokens: number;
}

export function loadVertalCommandsConfig(envIn: Env): VertalCommandsConfig {
  const env = vertalCommandsEnvFrom(envIn);
  const rawIds = (env.VERTAL_COMMANDS_USER_IDS ?? "").trim();
  const ids = (rawIds || VERTAL_COMMANDS_TEST_USER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const maxTok = Number.parseInt(env.VERTAL_COMMANDS_LESSONS_MAX_TOKENS ?? "", 10);
  return {
    enabled: truthy(env.VERTAL_COMMANDS_ENABLED),
    userIds: ids.filter((s) => UUID_RE.test(s)),
    allUsers: ids.includes("*"),
    guide: !falsy(env.VERTAL_COMMANDS_GUIDE_ENABLED),
    redact: !falsy(env.VERTAL_COMMANDS_REDACT_ENABLED),
    lessons: truthy(env.VERTAL_COMMANDS_LESSONS_ENABLED),
    lessonsMaxTokens: Number.isFinite(maxTok) && maxTok >= 50 && maxTok <= 2000 ? maxTok : 400,
  };
}

/** Comandos ligados para este usuário? Flag + allowlist (sem lista = só a de teste). */
export function vertalCommandsAllowed(cfg: VertalCommandsConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.allUsers || cfg.userIds.includes(userId.toLowerCase());
}

/** O que o navegador recebe do servidor (sem nada sensível). */
export function vertalCommandsStatus(cfg: VertalCommandsConfig, userId: string | null | undefined) {
  const allowed = vertalCommandsAllowed(cfg, userId);
  return { allowed, guide: allowed && cfg.guide, lessons: allowed && cfg.lessons, redact: allowed && cfg.redact };
}

// ---------------------------------------------------------------------------
// Idioma (pt / en / es)
// ---------------------------------------------------------------------------

export type CommandLang = "pt" | "en" | "es";

/** "pt-BR" → pt, "es-MX" → es, resto → en. Vazio → pt (público principal). */
export function commandLang(raw: string | null | undefined): CommandLang {
  const v = (raw ?? "").trim().toLowerCase();
  if (!v) return "pt";
  if (v.startsWith("pt")) return "pt";
  if (v.startsWith("es")) return "es";
  return "en";
}

// ---------------------------------------------------------------------------
// Proteção de chaves coladas no chat
// ---------------------------------------------------------------------------

export interface SecretFinding {
  /** Tipo provável (para o cartão sugerir o nome da variável). */
  kind: string;
  /** Nome de variável sugerido (ex.: STRIPE_SECRET_KEY). */
  envKey: string;
  /** Prévia mascarada (nunca o valor): "sk_l••••7890". */
  masked: string;
  start: number;
  end: number;
}

interface SecretRule {
  kind: string;
  envKey: string;
  re: RegExp;
  /** Grupo de captura com o valor (0 = casamento inteiro). */
  group?: number;
}

// Ordem importa: os específicos antes dos genéricos.
const SECRET_RULES: SecretRule[] = [
  { kind: "vertal_ai", envKey: "VERTAL_AI_API_KEY", re: /\bvtl_ai_[A-Za-z0-9_-]{20,}/g },
  { kind: "stripe", envKey: "STRIPE_SECRET_KEY", re: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}/g },
  { kind: "stripe_webhook", envKey: "STRIPE_WEBHOOK_SECRET", re: /\bwhsec_[A-Za-z0-9]{16,}/g },
  { kind: "anthropic", envKey: "ANTHROPIC_API_KEY", re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { kind: "openrouter", envKey: "OPENROUTER_API_KEY", re: /\bsk-or-[A-Za-z0-9_-]{20,}/g },
  { kind: "openai", envKey: "OPENAI_API_KEY", re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/g },
  { kind: "github", envKey: "GITHUB_TOKEN", re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g },
  { kind: "google", envKey: "GOOGLE_API_KEY", re: /\bAIza[0-9A-Za-z_-]{30,}/g },
  { kind: "slack", envKey: "SLACK_TOKEN", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  { kind: "aws", envKey: "AWS_ACCESS_KEY_ID", re: /\bAKIA[0-9A-Z]{16}\b/g },
  { kind: "groq", envKey: "GROQ_API_KEY", re: /\bgsk_[A-Za-z0-9]{20,}/g },
  { kind: "huggingface", envKey: "HF_TOKEN", re: /\bhf_[A-Za-z0-9]{20,}/g },
  { kind: "resend", envKey: "RESEND_API_KEY", re: /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{10,}/g },
  { kind: "jwt", envKey: "API_TOKEN", re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  { kind: "private_key", envKey: "PRIVATE_KEY", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g },
  { kind: "bearer", envKey: "API_TOKEN", re: /\bBearer\s+([A-Za-z0-9._~+/=-]{24,})/g, group: 1 },
  // "API_KEY=abc…", "minha chave da api é abc…", "token: abc…" com valor longo.
  {
    kind: "generic",
    envKey: "API_KEY",
    re: /\b(?:[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET)|api[\s_-]?key|chave(?:\s+d[ae]\s+api)?|token|secret|segredo)\b["']?\s*(?:[:=]|\s[ée]\s|\sis\s)\s*["']?([A-Za-z0-9_\-./+=]{20,})/gi,
    group: 1,
  },
];

/** Entropia de Shannon por caractere (texto comum fica < 3,3; chaves aleatórias > 3,5). */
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

/** Máscara curta: 4 primeiros + •••• + 4 últimos (≤ 12 caracteres: só ••••). */
export function maskValue(v: string): string {
  const t = v.trim();
  if (t.length <= 12) return "••••";
  return `${t.slice(0, 4)}••••${t.slice(-4)}`;
}

/** Token solto, longo e aleatório (ex.: chave sem prefixo colada sozinha na mensagem). */
const LONE_TOKEN = /(?<![A-Za-z0-9_/.:-])([A-Za-z0-9_-]{32,}|[A-Za-z0-9+/]{40,}={0,2})(?![A-Za-z0-9_/.-])/g;

function looksRandom(tok: string): boolean {
  if (/^[a-z-]+$/.test(tok) || /^[A-Z_]+$/.test(tok) || /^\d+$/.test(tok)) return false;
  const classes = [/[a-z]/, /[A-Z]/, /\d/].filter((re) => re.test(tok)).length;
  return classes >= 2 && shannonEntropy(tok) >= 3.6;
}

/** Acha chaves/tokens no texto. Nunca devolve o valor, só a posição e a prévia mascarada. */
export function detectSecrets(text: string): SecretFinding[] {
  if (!text || typeof text !== "string") return [];
  const found: SecretFinding[] = [];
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
      // Exemplo/placeholder ("sk-xxxxxxxx…", "sua_chave_aqui") não é chave de verdade.
      if (rule.kind !== "private_key" && (shannonEntropy(value) < 3 || /x{6,}|\.{3}|your[_-]?key|sua[_-]?chave/i.test(value))) continue;
      found.push({ kind: rule.kind, envKey: rule.envKey, masked: maskValue(value), start, end });
    }
  }
  // URLs e hashes de commit/arquivo não são chave: o token solto só conta fora de URL e se não for hex puro.
  for (const m of text.matchAll(LONE_TOKEN)) {
    const value = m[1];
    const start = m.index ?? 0;
    const end = start + value.length;
    if (overlaps(start, end)) continue;
    const before = text.slice(Math.max(0, start - 200), start);
    if (/https?:\/\/\S*$/.test(before)) continue;
    if (/^[0-9a-f]+$/i.test(value)) continue;
    if (!looksRandom(value)) continue;
    found.push({ kind: "unknown", envKey: "API_KEY", masked: maskValue(value), start, end });
  }
  return found.sort((a, b) => a.start - b.start);
}

export const hasSecret = (text: string): boolean => detectSecrets(text).length > 0;

export const REDACTED_MARK = "[chave removida pela Vertal — guardada só no cofre]";

/** Troca cada chave por um marcador. É isto que pode chegar a um modelo, nunca o original. */
export function redactSecrets(text: string, mark = REDACTED_MARK): string {
  const found = detectSecrets(text);
  if (!found.length) return text;
  let out = "";
  let at = 0;
  for (const f of found) {
    out += text.slice(at, f.start) + mark;
    at = f.end;
  }
  return out + text.slice(at);
}

/** Separa a(s) chave(s) do texto, para o cartão do cofre (só no navegador; nunca vai para o servidor do chat). */
export function extractSecrets(text: string): { values: Array<{ value: string; envKey: string; kind: string; masked: string }>; rest: string } {
  const found = detectSecrets(text);
  return {
    values: found.map((f) => ({ value: text.slice(f.start, f.end), envKey: f.envKey, kind: f.kind, masked: f.masked })),
    rest: redactSecrets(text, "").replace(/\s{2,}/g, " ").trim(),
  };
}

/** Mensagens de chat (role/content): tira chave do que é do usuário, em cópia. */
export function redactChatMessages<T extends { role: string; content: unknown }>(messages: T[]): { messages: T[]; redacted: number } {
  let redacted = 0;
  const out = messages.map((m) => {
    if (m.role !== "user" || typeof m.content !== "string") return m;
    const clean = redactSecrets(m.content);
    if (clean === m.content) return m;
    redacted += 1;
    return { ...m, content: clean };
  });
  return { messages: out, redacted };
}

/** Mesma coisa, mas no próprio array (para o motor: uma linha nova, nada existente muda). */
export function redactChatMessagesInPlace(messages: Array<{ role: string; content: unknown }>): number {
  let n = 0;
  for (const m of messages) {
    if (m.role !== "user" || typeof m.content !== "string") continue;
    const clean = redactSecrets(m.content);
    if (clean !== m.content) {
      m.content = clean;
      n += 1;
    }
  }
  return n;
}

// ---------------------------------------------------------------------------
// Agente guia: o pedido precisa de conector/chave?
// ---------------------------------------------------------------------------

export interface GuideTarget {
  /** slug do comando: /conectar <slug>. */
  slug: string;
  label: string;
  /** Como liga: um clique (Vertal AI), OAuth (página do conector) ou chave no cofre. */
  how: "one_click" | "oauth" | "api_key";
  /** Variável no cofre quando how = api_key. */
  envKey?: string;
  re: RegExp;
}

/** Alvos que o guia conhece (todos têm ação real: /conectar abre/ativa). */
export const GUIDE_TARGETS: GuideTarget[] = [
  { slug: "spotify", label: "Spotify", how: "oauth", re: /\bspotify\b/i },
  { slug: "gmail", label: "Gmail", how: "oauth", re: /\bgmail\b|\b(meus|ler|enviar)\s+e-?mails?\b/i },
  { slug: "github", label: "GitHub", how: "oauth", re: /\bgit\s?hub\b|\breposit[óo]rio\b/i },
  { slug: "slack", label: "Slack", how: "oauth", re: /\bslack\b/i },
  { slug: "stripe", label: "Stripe", how: "api_key", envKey: "STRIPE_SECRET_KEY", re: /\bstripe\b/i },
  { slug: "resend", label: "Resend", how: "api_key", envKey: "RESEND_API_KEY", re: /\bresend\b/i },
  { slug: "supabase", label: "Supabase", how: "api_key", envKey: "SUPABASE_ACCESS_TOKEN", re: /\bsupabase\b/i },
  // Vertal AI por último: "app com IA" é o caso mais comum e o mais genérico.
  {
    slug: "vertal-ai",
    label: "Vertal AI",
    how: "one_click",
    re: /\b(com|usando|use|usar|with|using|con)\s+(a\s+|la\s+)?(ia|ai|intelig[êe]ncia artificial|llm|chatbot|gpt)\b|\b(chatbot|assistente virtual|gerar (imagens?|v[íi]deos?|textos?) com ia)\b|\bvertal\s?ai\b/i,
  },
];

export interface GuideSuggestion {
  slug: string;
  label: string;
  how: GuideTarget["how"];
  envKey?: string;
  /** Comando pronto para digitar/clicar. */
  command: string;
  /** 1–2 frases. */
  text: string;
  steps: string[];
}

const CONNECT_WORD: Record<CommandLang, string> = { pt: "/conectar", en: "/connect", es: "/conectar" };

function guideText(t: GuideTarget, lang: CommandLang): { text: string; steps: string[] } {
  const cmd = `${CONNECT_WORD[lang]} ${t.slug}`;
  if (lang === "en") {
    if (t.how === "one_click") return { text: `This needs AI inside your app. Type ${cmd} (or tap the button) and Vertal AI turns on in one click — no key to copy.`, steps: [`Type ${cmd}`, "Confirm the activation", "Ask again: the app will use Vertal AI"] };
    if (t.how === "oauth") return { text: `This needs your ${t.label} account. Type ${cmd} to connect it safely (you sign in on ${t.label}, we never see your password).`, steps: [`Type ${cmd}`, `Sign in and allow access on ${t.label}`, "Come back and ask again"] };
    return { text: `This needs your ${t.label} API key. Type ${cmd}: a masked card saves it straight into your vault — never paste keys in the chat.`, steps: [`Type ${cmd}`, "Paste the key in the masked card and save", "Ask again: I only see “connected”"] };
  }
  if (lang === "es") {
    if (t.how === "one_click") return { text: `Esto necesita IA dentro de tu app. Escribe ${cmd} (o toca el botón) y Vertal AI se activa con un clic, sin copiar claves.`, steps: [`Escribe ${cmd}`, "Confirma la activación", "Pide de nuevo: la app usará Vertal AI"] };
    if (t.how === "oauth") return { text: `Esto necesita tu cuenta de ${t.label}. Escribe ${cmd} para conectarla con seguridad (entras en ${t.label}; nunca vemos tu contraseña).`, steps: [`Escribe ${cmd}`, `Inicia sesión y autoriza en ${t.label}`, "Vuelve y pide de nuevo"] };
    return { text: `Esto necesita tu clave de API de ${t.label}. Escribe ${cmd}: una tarjeta enmascarada la guarda directo en tu bóveda; nunca pegues claves en el chat.`, steps: [`Escribe ${cmd}`, "Pega la clave en la tarjeta y guarda", "Pide de nuevo: solo veo “conectado”"] };
  }
  if (t.how === "one_click") return { text: `Isso precisa de IA dentro do seu app. Digite ${cmd} (ou toque no botão) e a Vertal AI liga com um clique, sem copiar chave.`, steps: [`Digite ${cmd}`, "Confirme a ativação", "Peça de novo: o app passa a usar a Vertal AI"] };
  if (t.how === "oauth") return { text: `Isso precisa da sua conta do ${t.label}. Digite ${cmd} para conectar com segurança (você entra no ${t.label}; nunca vemos sua senha).`, steps: [`Digite ${cmd}`, `Entre e autorize no ${t.label}`, "Volte e peça de novo"] };
  return { text: `Isso precisa da sua chave de API do ${t.label}. Digite ${cmd}: um cartão mascarado salva direto no seu cofre — nunca cole chaves no chat.`, steps: [`Digite ${cmd}`, "Cole a chave no cartão mascarado e salve", "Peça de novo: eu só vejo “conectado”"] };
}

/**
 * No máximo UMA sugestão por pedido. Nada quando: o texto já é um comando, o alvo já está
 * conectado, ou o Dev dispensou esse alvo (dismissed).
 */
export function suggestGuide(
  prompt: string,
  opts: { lang?: CommandLang; connected?: string[]; dismissed?: string[] } = {},
): GuideSuggestion | null {
  const text = (prompt ?? "").trim();
  if (!text || text.startsWith("/") || text.length < 8) return null;
  const lang = opts.lang ?? "pt";
  const connected = new Set((opts.connected ?? []).map((s) => s.toLowerCase()));
  const dismissed = new Set((opts.dismissed ?? []).map((s) => s.toLowerCase()));
  for (const t of GUIDE_TARGETS) {
    if (!t.re.test(text)) continue;
    if (connected.has(t.slug) || dismissed.has(t.slug)) return null;
    const g = guideText(t, lang);
    return { slug: t.slug, label: t.label, how: t.how, envKey: t.envKey, command: `${CONNECT_WORD[lang]} ${t.slug}`, ...g };
  }
  return null;
}
