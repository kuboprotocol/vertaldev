// VERTAL · envio de e-mail pelo Resend (substitui o envio pela Lovable, que saiu: sem LOVABLE_API_KEY).
// Módulo PURO: recebe a chave e o fetch por parâmetro, então os testes rodam sem rede.
//
// Remetente: o único domínio verificado no Resend hoje é vertalrun.com (chave no Vault
// "resend_api_key_vertalrun", restrita a só enviar). kubovibe.dev saiu do ar e não envia mais.
export const VERTAL_EMAIL_FROM_ADDRESS = "ola@vertalrun.com";
export const VERTAL_EMAIL_VERIFIED_DOMAINS = ["vertalrun.com"] as const;
export const VERTAL_EMAIL_REPLY_TO = "contato@vertal.dev";

export interface ResendMessage {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  idempotencyKey?: string;
  tags?: Record<string, string>;
}

export type ResendResult = { sent: true; id: string } | { sent: false; reason: string; status?: number };

type FetchLike = (input: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

/** "Nome <addr@dominio>" só com domínio verificado; qualquer outro cai no remetente padrão. */
export function safeFrom(fromName: string, address?: string | null): string {
  const name = (fromName || "Vertal").replace(/[^\w .-]/g, "").trim().slice(0, 40) || "Vertal";
  const addr = String(address ?? "").trim().toLowerCase();
  const domain = addr.split("@")[1] ?? "";
  const ok = /^[^\s@<>"]+@[^\s@<>"]+$/.test(addr) && (VERTAL_EMAIL_VERIFIED_DOMAINS as readonly string[]).includes(domain);
  return `${name} <${ok ? addr : VERTAL_EMAIL_FROM_ADDRESS}>`;
}

const tagValue = (v: string) => v.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 256);

export async function sendViaResend(apiKey: string, msg: ResendMessage, fetchImpl: FetchLike): Promise<ResendResult> {
  if (!apiKey) return { sent: false, reason: "no_provider_key" };
  const headers: Record<string, string> = {
    authorization: `Bearer ${apiKey}`,
    "content-type": "application/json",
    "user-agent": "VertalDev/1.0",
  };
  if (msg.idempotencyKey) headers["idempotency-key"] = msg.idempotencyKey.slice(0, 256);
  const r = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers,
    body: JSON.stringify({
      from: msg.from,
      to: [msg.to],
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
      ...(msg.replyTo ? { reply_to: msg.replyTo } : {}),
      ...(msg.tags
        ? { tags: Object.entries(msg.tags).map(([name, value]) => ({ name: tagValue(name), value: tagValue(value) })) }
        : {}),
    }),
  });
  const body = (await r.json().catch(() => ({}))) as { id?: string; message?: string };
  if (r.ok && body?.id) return { sent: true, id: String(body.id) };
  throw new Error(`resend_${r.status}: ${String(body?.message ?? "").slice(0, 200)}`);
}
