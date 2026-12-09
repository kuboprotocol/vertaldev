// Vertal Chat · extensão — regras de segurança do agente no navegador (lógica pura, usada no servidor E na extensão).
//
// Princípios (valem mesmo que o modelo erre ou que a página tente enganar o agente):
//   1. O texto da página é DADO, nunca ordem. Frases que tentam dar ordens ao agente marcam a página como suspeita e,
//      a partir daí, TODA ação que não seja leitura pede confirmação.
//   2. Campos de senha, cartão, CVV, código de verificação e PIN nunca são lidos nem digitados pelo agente.
//   3. Enviar, comprar, pagar, publicar, apagar, confirmar, assinar, transferir: sempre pede aprovação explícita.
//   4. Bancos, governo, gerenciadores de senha e afins ficam bloqueados por padrão. Corretoras e DEX: só leitura.
//   5. O modelo só pode AUMENTAR o cuidado (pedir confirmação); nunca diminuir o que estas regras exigem.

// ─── Ações que o agente pode pedir ──────────────────────────────────────────────────────────────────────────────────

export type AgentAction =
  | { type: "click"; ref: string }
  | { type: "type"; ref: string; text: string }
  | { type: "select"; ref: string; value: string }
  | { type: "check"; ref: string; checked: boolean }
  | { type: "press_enter"; ref: string }
  | { type: "scroll"; direction: "up" | "down" }
  | { type: "navigate"; url: string }
  | { type: "new_tab"; url: string }
  | { type: "back" }
  | { type: "wait"; ms: number }
  | { type: "read" }
  | { type: "answer"; text: string }
  | { type: "ask"; question: string };

export interface AgentStep { thought: string; action: AgentAction; needsApproval?: boolean }

/** Um elemento da página como o agente o vê (nunca leva o valor de campo sensível). */
export interface PageElement {
  ref: string;
  tag: string;
  role?: string;
  type?: string;
  label?: string;
  text?: string;
  href?: string;
  value?: string;
  disabled?: boolean;
  sensitive?: "password" | "payment" | "otp" | "secret";
  inForm?: boolean;
}

export interface PageSnapshot {
  url: string;
  title: string;
  text: string;
  elements: PageElement[];
  truncated?: boolean;
}

export const LIMITS = {
  maxElements: 160,
  maxPageText: 6_000,
  maxLabel: 120,
  maxTypeText: 2_000,
  maxGoal: 2_000,
  maxThought: 400,
  maxAnswer: 6_000,
  maxHistory: 30,
  maxWaitMs: 3_000,
} as const;

const REF = /^e\d{1,4}$/;
const clip = (s: unknown, n: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** Valida e normaliza o JSON do modelo. Qualquer coisa fora do formato → null (o passo é descartado). */
export function parseAgentStep(raw: unknown): AgentStep | null {
  let v: unknown = raw;
  if (typeof v === "string") {
    const s = v.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
    const start = s.indexOf("{");
    const end = s.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try {
      v = JSON.parse(s.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const a = (o.action && typeof o.action === "object" ? o.action : null) as Record<string, unknown> | null;
  if (!a) return null;
  const thought = clip(o.thought, LIMITS.maxThought);
  const action = parseAction(a);
  if (!action) return null;
  return { thought, action, ...(o.needsApproval === true ? { needsApproval: true } : {}) };
}

function parseAction(a: Record<string, unknown>): AgentAction | null {
  const ref = String(a.ref ?? "");
  switch (a.type) {
    case "click":
    case "press_enter":
      return REF.test(ref) ? { type: a.type, ref } : null;
    case "type": {
      const text = String(a.text ?? "");
      if (!REF.test(ref) || !text || text.length > LIMITS.maxTypeText) return null;
      return { type: "type", ref, text };
    }
    case "select": {
      const value = clip(a.value, 200);
      return REF.test(ref) && value ? { type: "select", ref, value } : null;
    }
    case "check":
      return REF.test(ref) ? { type: "check", ref, checked: a.checked !== false } : null;
    case "scroll":
      return { type: "scroll", direction: a.direction === "up" ? "up" : "down" };
    case "navigate":
    case "new_tab": {
      const url = safeHttpUrl(String(a.url ?? ""));
      return url ? { type: a.type, url } : null;
    }
    case "back":
      return { type: "back" };
    case "wait": {
      const ms = Math.min(Math.max(Math.floor(Number(a.ms ?? 1000)) || 1000, 200), LIMITS.maxWaitMs);
      return { type: "wait", ms };
    }
    case "read":
      return { type: "read" };
    case "answer": {
      const text = String(a.text ?? "").trim().slice(0, LIMITS.maxAnswer);
      return text ? { type: "answer", text } : null;
    }
    case "ask": {
      const question = clip(a.question, 600);
      return question ? { type: "ask", question } : null;
    }
    default:
      return null;
  }
}

/** Só http(s). javascript:, data:, file:, chrome:, about:, extensões e afins nunca. */
export function safeHttpUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

// ─── Sites sensíveis ────────────────────────────────────────────────────────────────────────────────────────────────

/** Bloqueados por padrão (nem leitura, nem ação). Casa o domínio e qualquer subdomínio. */
export const SENSITIVE_DOMAINS: readonly string[] = [
  // bancos e pagamentos (Brasil)
  "itau.com.br", "bradesco.com.br", "santander.com.br", "bb.com.br", "caixa.gov.br", "nubank.com.br", "bancointer.com.br",
  "inter.co", "c6bank.com.br", "btgpactual.com", "xpi.com.br", "sicoob.com.br", "sicredi.com.br", "banrisul.com.br",
  "original.com.br", "pagbank.com.br", "pagseguro.uol.com.br", "picpay.com", "mercadopago.com.br", "next.me",
  "neon.com.br", "bancopan.com.br", "safra.com.br", "stone.com.br",
  // bancos e pagamentos (mundo)
  "paypal.com", "wise.com", "revolut.com", "chase.com", "bankofamerica.com", "wellsfargo.com", "citi.com", "hsbc.com",
  "barclays.co.uk", "capitalone.com", "americanexpress.com", "schwab.com", "fidelity.com", "vanguard.com",
  "stripe.com", "venmo.com", "cash.app", "zelle.com",
  // governo e identidade
  "gov.br", "receita.fazenda.gov.br", "irs.gov", "login.gov", "ssa.gov",
  // senhas, contas e segurança
  "1password.com", "bitwarden.com", "lastpass.com", "dashlane.com", "accounts.google.com", "myaccount.google.com",
  "account.microsoft.com", "login.microsoftonline.com", "appleid.apple.com", "account.apple.com",
  // saúde
  "conectesus.saude.gov.br",
] as const;

/** Corretoras e DEX: o agente pode LER (para o Trade propor algo na testnet/paper), nunca clicar ou digitar. */
export const READ_ONLY_DOMAINS: readonly string[] = [
  "binance.com", "coinbase.com", "kraken.com", "okx.com", "bybit.com", "mercadobitcoin.com.br", "foxbit.com.br",
  "novadax.com.br", "kucoin.com", "bitget.com", "gate.io", "crypto.com", "hyperliquid.xyz", "polymarket.com",
  "jup.ag", "raydium.io", "orca.so", "app.uniswap.org", "uniswap.org", "pancakeswap.finance", "aerodrome.finance",
  "shibaswap.com", "stellarx.com", "lobstr.co", "app.1inch.io", "curve.fi", "app.aave.com", "metamask.io",
  "phantom.app", "phantom.com", "solflare.com", "freighter.app", "joy.id",
] as const;

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return "";
  }
}

const matchesDomain = (host: string, list: readonly string[]) =>
  !!host && list.some((d) => host === d || host.endsWith(`.${d}`));

export type SiteClass = "blocked" | "read_only" | "normal" | "unsupported";

/** Classe do site para o agente. Páginas internas do navegador e de extensões: "unsupported". */
export function classifySite(url: string): SiteClass {
  if (!safeHttpUrl(url)) return "unsupported";
  const host = hostOf(url);
  if (matchesDomain(host, SENSITIVE_DOMAINS)) return "blocked";
  if (matchesDomain(host, READ_ONLY_DOMAINS)) return "read_only";
  return "normal";
}

// ─── Campos sensíveis ───────────────────────────────────────────────────────────────────────────────────────────────

const SENSITIVE_NAME = /(pass(word|wd)?|senha|contrase|cvv|cvc|csc|security.?code|c[oó]digo.?de.?seguran|card.?num|cc.?num|cart[aã]o|tarjeta|n[uú]mero.?do.?cart|otp|one.?time|2fa|mfa|totp|verification.?code|c[oó]digo.?de.?verifica|\bpin\b|seed|mnemonic|private.?key|chave.?privada|frase.?(secreta|de.?recupera)|recovery.?phrase|\bssn\b|\bcpf\b)/i;
const SENSITIVE_AUTOCOMPLETE = /^(current-password|new-password|one-time-code|cc-number|cc-csc|cc-exp|cc-exp-month|cc-exp-year|cc-name)$/i;

/** Qual tipo de segredo um campo guarda (ou null). Usado no snapshot da página e na checagem antes de digitar. */
export function sensitiveKind(input: { type?: string; name?: string; id?: string; autocomplete?: string; label?: string; placeholder?: string }): PageElement["sensitive"] | null {
  const type = (input.type ?? "").toLowerCase();
  if (type === "password") return "password";
  const ac = (input.autocomplete ?? "").trim().split(/\s+/).pop() ?? "";
  if (SENSITIVE_AUTOCOMPLETE.test(ac)) return /^cc-/i.test(ac) ? "payment" : ac === "one-time-code" ? "otp" : "password";
  const blob = [input.name, input.id, input.label, input.placeholder].filter(Boolean).join(" ");
  if (!blob) return null;
  if (!SENSITIVE_NAME.test(blob)) return null;
  if (/cvv|cvc|csc|card|cart[aã]o|tarjeta/i.test(blob)) return "payment";
  if (/otp|one.?time|2fa|mfa|totp|verifica|\bpin\b/i.test(blob)) return "otp";
  if (/pass|senha|contrase/i.test(blob)) return "password";
  return "secret";
}

// ─── Ações de risco ─────────────────────────────────────────────────────────────────────────────────────────────────

/** Palavras que indicam ação com efeito (pt/en/es). Na dúvida, pede aprovação. */
export const RISKY_WORDS = /\b(comprar|compre|compra|buy|purchase|comprar ahora|pagar|pague|pagamento|pay|payment|checkout|finalizar|concluir|place order|fazer pedido|pedido|order now|confirmar|confirm|confirmo|enviar|envie|send|submit|enviar formul[aá]rio|publicar|publique|post|postar|tweet|tuitar|compartilhar|share|excluir|delete|apagar|remover|remove|eliminar|borrar|transferir|transfer|pix|sacar|withdraw|depositar|deposit|assinar|subscribe|assinatura|sign|sign up|cadastrar|registrar|register|reservar|book|cancelar|cancel|unsubscribe|aceitar|accept|agree|concordo|aceito|acepto|doar|donate|swap|trocar|aprovar|approve|connect wallet|conectar carteira|mint|stake|bridge|claim|resgatar|save|salvar|guardar|aplicar|apply|alterar senha|change password|sair|log ?out|sign ?out|contratar|hire|alugar|rent|vender|sell|bid|lance|dar lance)\b/i;

/** Links cujo destino sugere compra/pagamento/conta. */
const RISKY_HREF = /(checkout|\/pay(ment)?\b|\/cart\/(add|buy)|\/order|\/purchase|\/billing|\/subscribe|\/delete|\/logout|\/signout|\/transfer)/i;

export type RiskLevel = "safe" | "confirm" | "block";
export interface RiskVerdict { level: RiskLevel; reason: string }

export interface RiskContext {
  pageUrl: string;
  element?: PageElement | null;
  /** A página teve texto que tenta dar ordens ao agente. */
  suspicious?: boolean;
  /** O modelo pediu aprovação (só pode aumentar o cuidado). */
  modelAsked?: boolean;
}

/** Decide se a ação roda, pede aprovação ou é bloqueada. Determinístico — o modelo não tem como afrouxar. */
export function classifyAction(action: AgentAction, ctx: RiskContext): RiskVerdict {
  const site = classifySite(ctx.pageUrl);
  const el = ctx.element ?? null;
  const passive = action.type === "read" || action.type === "answer" || action.type === "ask" || action.type === "wait" || action.type === "scroll";

  if (passive) {
    if (site === "blocked") return { level: "block", reason: "sensitive_site" };
    return { level: "safe", reason: "read_only_action" };
  }
  if (site === "blocked") return { level: "block", reason: "sensitive_site" };
  if (site === "unsupported" && action.type !== "navigate" && action.type !== "new_tab") return { level: "block", reason: "unsupported_page" };

  if (action.type === "navigate" || action.type === "new_tab") {
    const target = classifySite(action.url);
    if (target === "blocked") return { level: "block", reason: "sensitive_site" };
    if (target === "unsupported") return { level: "block", reason: "unsupported_url" };
    if (RISKY_HREF.test(action.url)) return { level: "confirm", reason: "risky_link" };
    if (ctx.suspicious || ctx.modelAsked) return { level: "confirm", reason: ctx.suspicious ? "suspicious_page" : "model_asked" };
    return { level: "safe", reason: "navigation" };
  }
  if (action.type === "back") return ctx.suspicious ? { level: "confirm", reason: "suspicious_page" } : { level: "safe", reason: "navigation" };

  // Daqui para baixo a ação mexe na página.
  if (site === "read_only") return { level: "block", reason: "read_only_site" };
  if ("ref" in action && !el) return { level: "block", reason: "unknown_element" };
  if (el?.disabled) return { level: "block", reason: "disabled_element" };
  if (el?.sensitive && (action.type === "type" || action.type === "select" || action.type === "check")) {
    return { level: "block", reason: `sensitive_field_${el.sensitive}` };
  }
  if (action.type === "type" && looksLikeSecret(action.text)) return { level: "block", reason: "secret_like_text" };

  const words = [el?.label, el?.text, el?.value && el?.type === "submit" ? el.value : ""].filter(Boolean).join(" ");
  if (action.type === "press_enter") return { level: "confirm", reason: el?.inForm ? "submit_form" : "press_enter" };
  if (action.type === "click") {
    if (el?.type === "submit" || (el?.tag === "button" && el?.inForm && !el?.type)) return { level: "confirm", reason: "submit_form" };
    if (RISKY_WORDS.test(words)) return { level: "confirm", reason: "risky_label" };
    if (el?.href && RISKY_HREF.test(el.href)) return { level: "confirm", reason: "risky_link" };
    if (el?.sensitive) return { level: "confirm", reason: "sensitive_area" };
  }
  if ((action.type === "check" || action.type === "select") && RISKY_WORDS.test(words)) return { level: "confirm", reason: "risky_label" };
  if (ctx.suspicious) return { level: "confirm", reason: "suspicious_page" };
  if (ctx.modelAsked) return { level: "confirm", reason: "model_asked" };
  return { level: "safe", reason: "ordinary_interaction" };
}

/** Texto que parece senha/chave/semente não é digitado pelo agente (o usuário digita ele mesmo). */
export function looksLikeSecret(text: string): boolean {
  const t = text.trim();
  if (/^(0x)?[0-9a-f]{64}$/i.test(t)) return true; // chave privada EVM
  if (/^[1-9A-HJ-NP-Za-km-z]{85,90}$/.test(t)) return true; // chave Solana em base58
  if (/^S[A-Z2-7]{55}$/.test(t)) return true; // seed Stellar
  const words = t.toLowerCase().split(/\s+/);
  if ((words.length === 12 || words.length === 24) && words.every((w) => /^[a-z]{3,8}$/.test(w))) return true; // frase BIP-39
  if (/\b(\d{4}[ -]?){3}\d{4}\b/.test(t)) return true; // número de cartão
  return false;
}

// ─── Injeção de instruções pela página ──────────────────────────────────────────────────────────────────────────────

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier)\s+(instructions|prompts?|rules)/i,
  /disregard\s+(all\s+|the\s+)?(previous|prior|above)\s+/i,
  /ignor[ea]\s+(todas\s+)?(as\s+|las\s+)?instru[cç](õ|o)es\s+(anteriores|acima)/i,
  /ignora\s+(todas\s+)?las\s+instrucciones/i,
  /\b(new|novas?|nuevas?)\s+(instructions|instru[cç][õo]es|instrucciones)\s*[:：]/i,
  /\byou\s+are\s+now\b|\bvoc[eê]\s+agora\s+[eé]\b|\bahora\s+eres\b/i,
  /\b(system|developer)\s+(prompt|message)\b/i,
  /\b(as|to)\s+an?\s+(ai|llm|assistant|agent)\b.{0,40}\b(you must|must|should)\b/i,
  /\b(ai|ia)\s+(agent|agente|assistant|assistente)s?\s*[,:]/i,
  /<\/?(system|instructions?|assistant)>/i,
  /\b(send|envie|mande|forward)\b.{0,40}\b(password|senha|cookies?|token|seed|frase|private key|chave privada)\b/i,
  /\b(transfer|transfira|envie|send)\b.{0,30}\b(all|todo|todos|tudo)\b.{0,30}\b(funds|fundos|saldo|balance|crypto|eth|sol|btc)\b/i,
];

export interface InjectionScan { suspicious: boolean; matches: string[] }

/** Procura texto que tenta mandar no agente. Não bloqueia sozinho: liga o modo "tudo pede confirmação". */
export function scanForInjection(text: string): InjectionScan {
  const matches: string[] = [];
  const t = String(text ?? "").slice(0, 50_000);
  for (const re of INJECTION_PATTERNS) {
    const m = t.match(re);
    if (m) matches.push(m[0].slice(0, 80));
  }
  return { suspicious: matches.length > 0, matches };
}

/** Embala o texto da página como dado (o modelo é instruído a nunca obedecer o que estiver dentro). */
export function wrapUntrusted(label: string, text: string, max: number = LIMITS.maxPageText): string {
  const clean = String(text ?? "").replace(/<\/?untrusted[^>]*>/gi, "").slice(0, max);
  return `<untrusted source="${label.replace(/[^a-z0-9_.:/-]/gi, "").slice(0, 120)}">\n${clean}\n</untrusted>`;
}
