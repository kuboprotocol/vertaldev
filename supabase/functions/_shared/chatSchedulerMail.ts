// Vertal Chat · Agendador — regras puras do Gmail nas tarefas agendadas (sem rede, sem Deno.env).
// Testadas em src/lib/chatScheduler/mail.test.ts.
//
// - Qual(is) conta(s) Gmail a tarefa usa (campo gmail_accounts da tarefa; sem ele, a 1ª conta, como sempre foi).
// - Responder na mesma conversa: só ao remetente (Reply-To quando houver), com In-Reply-To/References e threadId.
// - Organizar: aplicar rótulo e arquivar (tirar da Caixa de entrada). NÃO existe ação de lixeira/apagar aqui.
// - Resumo diário: uma vez por dia, a partir do horário daily_digest (local da tarefa).

/** Ações de e-mail que uma tarefa pode ter (dadas pelo usuário na criação). Lixeira/apagar não existe de propósito. */
export const MAIL_ACTIONS = ["reply", "label", "archive"] as const;
export type MailAction = (typeof MAIL_ACTIONS)[number];

/** Limites das ferramentas de e-mail das tarefas. */
export const MAIL_LIMITS = {
  /** Contas Gmail por tarefa. */
  maxAccounts: 5,
  /** Resultados por busca (antes era 5). */
  maxSearch: 25,
  defaultSearch: 10,
  /** Rótulos por mensagem numa chamada. */
  maxLabels: 5,
  maxLabelName: 80,
  maxReplyChars: 10_000,
  /** Janela do resumo diário. */
  digestHours: 24,
} as const;

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const lower = (s: unknown) => String(s ?? "").trim().toLowerCase();

export function parseMailActions(v: unknown): MailAction[] {
  const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[\s,;|]+/) : [];
  const out = list.map(lower).filter((x): x is MailAction => (MAIL_ACTIONS as readonly string[]).includes(x));
  return [...new Set(out)];
}

export function parseGmailAccounts(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,;\s]+/) : [];
  const out = list.map(lower).filter((x) => EMAIL_RE.test(x) && x.length <= 200);
  return [...new Set(out)].slice(0, MAIL_LIMITS.maxAccounts);
}

export interface AccountLike { id: string; email: string | null; created_at?: string | null }

/**
 * Contas que a tarefa usa, na ordem pedida.
 * - Sem gmail_accounts: só a 1ª conta ligada (comportamento antigo, para não mudar tarefas existentes).
 * - Com gmail_accounts: as contas ligadas com esses e-mails; `missing` lista as que não estão ligadas.
 */
export function pickTaskAccounts<T extends AccountLike>(all: T[], wanted: string[] | null | undefined): { accounts: T[]; missing: string[]; explicit: boolean } {
  const sorted = [...all].sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")));
  const want = parseGmailAccounts(wanted ?? []);
  if (!want.length) return { accounts: sorted.slice(0, 1), missing: [], explicit: false };
  const byEmail = new Map(sorted.map((a) => [lower(a.email), a]));
  const accounts: T[] = [];
  const missing: string[] = [];
  for (const w of want) {
    const a = byEmail.get(w);
    if (a) accounts.push(a);
    else missing.push(w);
  }
  return { accounts, missing, explicit: true };
}

/** Escolhe a conta de uma chamada de ferramenta ("account":"x@y") entre as da tarefa; padrão a 1ª. */
export function chooseAccount<T extends AccountLike>(accounts: T[], requested: unknown): T | null {
  const r = lower(requested);
  if (!r) return accounts[0] ?? null;
  return accounts.find((a) => lower(a.email) === r) ?? null;
}

/** "Fulano <a@b.com>, c@d.com" → ["a@b.com", "c@d.com"]. */
export function parseAddressList(v: string): string[] {
  const out: string[] = [];
  for (const m of String(v ?? "").matchAll(/<([^<>\s]+@[^<>\s]+)>|([^\s<>,;"']+@[^\s<>,;"']+)/g)) {
    const e = lower(m[1] ?? m[2]).replace(/[.;,]+$/, "");
    if (EMAIL_RE.test(e)) out.push(e);
  }
  return [...new Set(out)];
}

/** Para quem vai a resposta: o Reply-To (1º endereço) se houver, senão o remetente. Nunca outros destinatários. */
export function replyTarget(headers: { from: string; replyTo?: string | null }): string | null {
  const rt = parseAddressList(headers.replyTo ?? "");
  if (rt.length) return rt[0];
  return parseAddressList(headers.from)[0] ?? null;
}

/** Endereços automáticos que não recebem resposta. */
export function isAutomatedAddress(email: string): boolean {
  return /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounce[s]?|notifications?|notificacoes|nao-?responda)([+.\-_].*)?@/i.test(email);
}

export function replySubject(subject: string): string {
  const s = String(subject ?? "").replace(/[\r\n]+/g, " ").trim() || "(sem assunto)";
  return /^(re|res|resp|aw|sv):/i.test(s) ? s : `Re: ${s}`;
}

/** References = References do original + Message-ID dele (sem repetir), limitado. */
export function buildReferences(references: string | null | undefined, messageId: string | null | undefined): string {
  const ids = [...String(references ?? "").matchAll(/<[^<>\s]+>/g)].map((m) => m[0]);
  const mid = String(messageId ?? "").trim();
  if (/^<[^<>\s]+>$/.test(mid) && !ids.includes(mid)) ids.push(mid);
  return ids.slice(-20).join(" ");
}

export interface ThreadMsg { id: string; internalDate: number; labelIds: string[]; from: string }

/**
 * A conversa já tem resposta da conta depois desta mensagem? (mensagem com rótulo SENT, ou enviada
 * pelo próprio endereço da conta, com data igual ou posterior). Evita responder duas vezes.
 */
export function threadAnsweredAfter(msgs: ThreadMsg[], messageId: string, accountEmail: string | null): boolean {
  const target = msgs.find((m) => m.id === messageId);
  const since = target ? target.internalDate : 0;
  const own = lower(accountEmail);
  return msgs.some((m) => m.id !== messageId && m.internalDate >= since &&
    (m.labelIds.includes("SENT") || (own && parseAddressList(m.from).includes(own))));
}

/** A mensagem foi enviada pela própria conta? (não se responde a si mesmo). */
export function isOwnMessage(m: Pick<ThreadMsg, "labelIds" | "from">, accountEmail: string | null): boolean {
  const own = lower(accountEmail);
  return m.labelIds.includes("SENT") || (!!own && parseAddressList(m.from).includes(own));
}

export function cleanLabelNames(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,;]+/) : [];
  const out = list.map((x) => String(x ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, MAIL_LIMITS.maxLabelName)).filter(Boolean)
    // Rótulos do sistema que mudam o estado da caixa não entram por aqui (lixeira, spam, entrada…).
    .filter((x) => !/^(trash|spam|inbox|sent|draft|lixeira|caixa de entrada)$/i.test(x));
  return [...new Set(out)].slice(0, MAIL_LIMITS.maxLabels);
}

/** Chave do registro "já respondida" em chat_email_trigger_seen (separada dos gatilhos de e-mail). */
export const replyClaimKey = (messageId: string) => `reply:${messageId}`;

/** Data local YYYY-MM-DD no fuso. */
export function localDate(ms: number, tz: string): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

function localMinutes(ms: number, tz: string): number {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
  const h = Number(p.find((x) => x.type === "hour")?.value ?? 0);
  const m = Number(p.find((x) => x.type === "minute")?.value ?? 0);
  return (h % 24) * 60 + m;
}

/** Hora do resumo diário chegou e ainda não saiu hoje? */
export function digestDue(time: string | null | undefined, lastDate: string | null | undefined, nowMs: number, tz: string): boolean {
  const m = /^(\d{2}):(\d{2})$/.exec(String(time ?? ""));
  if (!m) return false;
  const today = localDate(nowMs, tz);
  if (lastDate === today) return false;
  return localMinutes(nowMs, tz) >= Number(m[1]) * 60 + Number(m[2]);
}

/** Linhas do cartão de confirmação para contas/ações de e-mail (pt/en/es; outros idiomas em inglês). */
export function mailSummaryLines(spec: { gmail_accounts?: string[]; mail_actions?: string[]; daily_digest?: string; mail_dry_run?: boolean }, lang?: string | null): string[] {
  const l = lower(lang);
  const T = l.startsWith("pt")
    ? { acc: "Conta(s) Gmail", reply: "responder ao remetente na mesma conversa", label: "aplicar rótulos", archive: "arquivar (tirar da Caixa de entrada)", acts: "Pode, nessa(s) conta(s)", digest: "Resumo diário às", dry: "Modo simulação: nada é enviado nem mudado" }
    : l.startsWith("es")
    ? { acc: "Cuenta(s) de Gmail", reply: "responder al remitente en el mismo hilo", label: "aplicar etiquetas", archive: "archivar (sacar de Recibidos)", acts: "Puede, en esa(s) cuenta(s)", digest: "Resumen diario a las", dry: "Modo simulación: no se envía ni cambia nada" }
    : { acc: "Gmail account(s)", reply: "reply to the sender in the same thread", label: "apply labels", archive: "archive (remove from Inbox)", acts: "Allowed, in that account", digest: "Daily summary at", dry: "Dry run: nothing is sent or changed" };
  const lines: string[] = [];
  const acc = parseGmailAccounts(spec.gmail_accounts ?? []);
  if (acc.length) lines.push(`${T.acc}: ${acc.join(", ")}`);
  const acts = parseMailActions(spec.mail_actions ?? []);
  if (acts.length) lines.push(`${T.acts}: ${acts.map((a) => T[a]).join(", ")}`);
  if (spec.daily_digest) lines.push(`${T.digest} ${spec.daily_digest}`);
  if (spec.mail_dry_run) lines.push(T.dry);
  return lines;
}

/** Erro do refresh que só some reconectando a conta (token revogado/vencido). */
export function isReconnectError(err: string): boolean {
  return /invalid_grant|invalid_token|unauthorized_client|token has been expired or revoked/i.test(err);
}

export const GMAIL_RECONNECT_URL = "https://vertal.dev/connectors/gmail";
