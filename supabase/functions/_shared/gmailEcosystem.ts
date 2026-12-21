// Gmail no ecossistema Vertal (Vertal Chat, Picucho, LOUCA, MABUX).
//
// O mesmo conector Gmail do Vertal Dev (gmail_accounts + funções gmail-*) atende todos os apps:
// o app manda a sessão Vertal do usuário e nada de chatCharge. Este módulo é PURO (sem Deno/rede),
// testado em src/test/gmail-ecosystem.test.ts.
//
// O que ele liga (só para a allowlist, desligado por padrão):
//   - Vertal Chat: ações do Gmail pelo chat SEM a cobrança de 2 créditos.
//   - gmail-list-messages { labels: true }: lista os rótulos da conta.
//   - gmail-list-messages { waitCode: {...} }: espera (até 45 s) o e-mail de confirmação de um cadastro
//     e devolve o código e/ou o link de confirmação.
//
// Flags (segredo avulso ou chave dentro do VERTAL_GPU_CONFIG; o avulso vence):
//   VERTAL_GMAIL_ECOSYSTEM_ENABLED  "true" liga; vazio/"false" = desligado para todos (nada muda).
//   VERTAL_GMAIL_ECOSYSTEM_EMAILS   e-mails da allowlist (vírgula). Vazio = contas do Laércio
//                                   (kuboprotocol@, borgessument@, brazilverde@gmail.com + kuboprotocol+*@gmail.com).
//                                   "*" = todos (só com decisão dele).

type Env = Record<string, string | undefined>;

export const GMAIL_ECOSYSTEM_OWNER_EMAILS = ["kuboprotocol@gmail.com", "borgessument@gmail.com", "brazilverde@gmail.com"];
const OWNER_PLUS_RE = /^kuboprotocol\+[a-z0-9._-]+@gmail\.com$/i;
const FLAG_KEY = /^VERTAL_GMAIL_ECOSYSTEM_[A-Z_]+$/;
const TRUE_RE = /^(1|true|on|yes|sim)$/i;

export function gmailEcosystemEnvFrom(env: Env): Env {
  const out: Env = { ...env };
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  let cfg: unknown;
  try { cfg = JSON.parse(raw); } catch { return out; }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!FLAG_KEY.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
    else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === "string").join(",");
  }
  return out;
}

export interface GmailEcosystemConfig { enabled: boolean; emails: string[]; allUsers: boolean }

export function loadGmailEcosystemConfig(envIn: Env): GmailEcosystemConfig {
  const env = gmailEcosystemEnvFrom(envIn ?? {});
  const enabled = TRUE_RE.test((env.VERTAL_GMAIL_ECOSYSTEM_ENABLED ?? "").trim());
  const raw = (env.VERTAL_GMAIL_ECOSYSTEM_EMAILS ?? "").trim();
  const emails = raw ? raw.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean) : [];
  return { enabled, emails, allUsers: emails.includes("*") };
}

export function gmailEcosystemAllowed(cfg: GmailEcosystemConfig, email: string | null | undefined): boolean {
  if (!cfg.enabled || !email) return false;
  if (cfg.allUsers) return true;
  const e = String(email).trim().toLowerCase();
  if (cfg.emails.length) return cfg.emails.includes(e);
  return GMAIL_ECOSYSTEM_OWNER_EMAILS.includes(e) || OWNER_PLUS_RE.test(e);
}

// ---------------------------------------------------------------------------
// Esperar o e-mail de confirmação (cadastro em site): busca + extração de código/link
// ---------------------------------------------------------------------------

export interface WaitCodeInput {
  from?: string;      // remetente (e-mail ou parte dele)
  domain?: string;    // domínio do site (ex.: "github.com"); vira from:github.com OR texto
  subject?: string;   // trecho do assunto
  sinceMs?: number;   // só e-mails depois disso (epoch ms); padrão: agora − 10 min
  timeoutSec?: number;// quanto esperar (0–45 s)
  kind?: "code" | "link" | "any";
}

const DOMAIN_RE = /^[a-z0-9.-]+\.[a-z]{2,}$/i;

export function cleanDomain(d: string | undefined): string {
  if (!d) return "";
  let s = String(d).trim().toLowerCase();
  try { if (/^https?:\/\//.test(s)) s = new URL(s).hostname; } catch { return ""; }
  s = s.replace(/^www\./, "").replace(/\/.*$/, "");
  return DOMAIN_RE.test(s) ? s : "";
}

/** Consulta do Gmail para o e-mail de confirmação (em segundos desde a época: after:). */
export function buildWaitQuery(input: WaitCodeInput, nowMs: number): string {
  const parts: string[] = [];
  const since = Math.floor(((input.sinceMs && input.sinceMs > 0 ? input.sinceMs : nowMs - 10 * 60_000)) / 1000) - 60;
  parts.push(`after:${since}`);
  const from = (input.from ?? "").replace(/["\r\n]/g, "").trim();
  const dom = cleanDomain(input.domain);
  if (from) parts.push(`from:${from}`);
  else if (dom) {
    const segs = dom.split(".");
    const two = segs.slice(-2).join(".");
    const base = /^(com|net|org|gov|edu|co|ac)\.[a-z]{2}$/.test(two) && segs.length > 2 ? segs.slice(-3).join(".") : two;
    parts.push(`(from:${base} OR "${base}")`);
  }
  const subj = (input.subject ?? "").replace(/["\r\n]/g, "").trim();
  if (subj) parts.push(`subject:"${subj.slice(0, 80)}"`);
  return parts.join(" ");
}

function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|td|h\d|li)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]{2,}/g, " ");
}

const CODE_HINT = /(c[oó]digo|code|c[oó]d\.?|otp|pin|token|verif|confirma|confirmation|one[- ]time|senha tempor[aá]ria|security|seguran[cç]a|login|sign[- ]?in|acesso)/i;
const LINK_HINT = /(verif|confirm|activat|ativ|valid|magic|login|signin|sign-in|auth|token|registration|cadastro|email)/i;
const LINK_SKIP = /(unsubscribe|descadastr|cancelar-inscri|privacy|privacidade|terms|termos|help|ajuda|support|suporte|facebook\.com|twitter\.com|x\.com\/|instagram\.com|linkedin\.com|youtube\.com|\.(png|jpe?g|gif|svg|webp)(\?|$))/i;

/**
 * Tira do texto o que nunca é código: URLs (http, www, caminhos), sequências codificadas de URL (%2F…),
 * query strings, e-mails e atributos/tags de HTML. Sem isso, "%2F673" num link do GitHub virava o código "2F673".
 * Preserva as quebras de linha (a busca usa a linha vizinha).
 */
export function stripCodeNoise(s: string): string {
  return s
    .replace(/<[^>\n]*>/g, " ")                                         // tag de HTML que sobrou (com atributos)
    .replace(/[\w:-]+\s*=\s*("[^"\n]*"|'[^'\n]*')/g, " ")                // atributo href="…", style='…'
    .replace(/\b(?:https?|ftp):\/\/[^\s<>"')\]]*/gi, " ")             // URL completa
    .replace(/\bwww\.[^\s<>"')\]]*/gi, " ")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, " ")                        // e-mail
    .replace(/[^\s]*%[0-9A-Fa-f]{2}[^\s]*/g, " ")                        // pedaço codificado (%2F673)
    .replace(/[^\s]*[?&][\w.-]+=[^\s]*/g, " ")                          // query string solta
    .replace(/(^|[ \t(])\/[\w./%-]+/gm, "$1 ")                             // caminho /a/b/123
    .replace(/\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|dev|io|app|br|co|me|ai)(?:\/[^\s]*)?/gi, " "); // domínio/caminho sem http
}

/**
 * Acha o código mais provável: 4–8 caracteres, só dígitos ou maiúsculas+dígitos (com pelo menos um dígito),
 * preferindo os que estão perto de código/code/verification/verify/OTP. URLs e HTML são removidos antes.
 */
export function extractCode(subject: string, text: string): string | null {
  const hay = stripCodeNoise(`${subject}\n${text}`.slice(0, 20_000));
  const lines = hay.split(/\n+/);
  type C = { code: string; score: number };
  const cands: C[] = [];
  lines.forEach((line, i) => {
    const hint = line.match(CODE_HINT);
    const near = !!hint || CODE_HINT.test(lines[i - 1] ?? "") || CODE_HINT.test(lines[i + 1] ?? "");
    // código logo depois da palavra na mesma linha ("Seu código é 482913") ganha um ponto a mais
    const after = (idx: number) => (hint && hint.index !== undefined && idx > hint.index ? 1 : 0);
    // números com espaço/hífen no meio ("123 456", "123-456")
    for (const m of line.matchAll(/(?<![\w.,/:#%-])(\d{3})[ -](\d{3})(?![\w,/%-]|[.,]\d)/g)) cands.push({ code: m[1] + m[2], score: (near ? 5 : 1) + after(m.index ?? 0) });
    for (const m of line.matchAll(/(?<![\w.,/:#$€£%=&?-])(\d{4,8})(?![\w,/%=&-]|[.,]\d)/g)) {
      const c = m[1];
      if (/^(19|20)\d{2}$/.test(c) && c.length === 4 && !near) continue; // ano
      cands.push({ code: c, score: (near ? 6 : 1) + (c.length === 6 ? 2 : 0) + after(m.index ?? 0) });
    }
    if (near) {
      for (const m of line.matchAll(/(?<![\w%=&?\/.-])([A-Z0-9]{4,8})(?![\w%=&\/-])/g)) {
        const c = m[1];
        if (/\d/.test(c) && /[A-Z]/.test(c)) cands.push({ code: c, score: 4 + after(m.index ?? 0) });
      }
    }
  });
  if (!cands.length) return null;
  cands.sort((a, b) => b.score - a.score);
  return cands[0].score >= 2 ? cands[0].code : null;
}

/** Link de confirmação mais provável (http/https, sem descadastro/redes sociais). */
export function extractLink(text: string, html: string): string | null {
  const urls: Array<{ url: string; label: string }> = [];
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    urls.push({ url: m[1].replace(/&amp;/g, "&"), label: htmlToText(m[2]).trim() });
  }
  for (const m of text.matchAll(/https?:\/\/[^\s<>"')\]]+/g)) urls.push({ url: m[0], label: "" });
  let best: { url: string; score: number } | null = null;
  for (const u of urls) {
    if (!/^https?:\/\//i.test(u.url) || LINK_SKIP.test(u.url)) continue;
    let score = 0;
    if (LINK_HINT.test(u.url)) score += 3;
    if (LINK_HINT.test(u.label) || /(confirmar|verificar|ativar|confirm|verify|activate|validar|entrar)/i.test(u.label)) score += 4;
    if (u.url.length > 60) score += 1;
    if (!best || score > best.score) best = { url: u.url, score };
  }
  return best && best.score >= 3 ? best.url : null;
}

export interface VerificationFound { code: string | null; link: string | null }

export function extractVerification(m: { subject?: string; bodyText?: string; bodyHtml?: string }): VerificationFound {
  const html = m.bodyHtml ?? "";
  const text = (m.bodyText && m.bodyText.trim()) ? m.bodyText : htmlToText(html);
  return { code: extractCode(m.subject ?? "", text), link: extractLink(text, html) };
}

export function waitSatisfied(found: VerificationFound, kind: WaitCodeInput["kind"]): boolean {
  if (kind === "code") return !!found.code;
  if (kind === "link") return !!found.link;
  return !!(found.code || found.link);
}
