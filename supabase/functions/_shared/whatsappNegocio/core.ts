// WhatsApp Business do PRÓPRIO cliente no Vertal Chat (WHATSAPP_NEGOCIO; ver docs/WHATSAPP-NEGOCIO.md).
//
// Pedido de 24/12/2026: o Vertal Chat usar o WhatsApp Business do cliente. Caminho: só a WhatsApp Business
// Cloud API oficial da Meta. Nada de automatizar o WhatsApp Web (whatsapp-web.js, Baileys, robô no navegador):
// os termos do WhatsApp proíbem clientes não oficiais e o número é banido. O Vertal é usado por muitos
// clientes, então esse risco cairia em todos.
//
// O que já existia: ENVIO pelo número do cliente (app "whatsapp-cloud" do motor do Vertal Fluxos, com token:
// sendText e sendTemplate). O que este módulo acrescenta: RECEBER as mensagens do número do cliente (webhook
// por cliente) para o Vertal Chat ler a caixa e responder dentro da janela de 24 h.
//
// Puro (sem Deno, sem rede): roda nas edge functions e nos testes.
// Flag: VERTAL_WHATSAPP_NEGOCIO=on + VERTAL_WHATSAPP_NEGOCIO_USER_IDS (vazio = ninguém; "*" = todos). Desligado por padrão.

type Env = (k: string) => string | undefined;

/** App do motor que guarda o token do WhatsApp do cliente (o mesmo da tela Conectores → WhatsApp). */
export const WHATSAPP_NEGOCIO_APP = "whatsapp-cloud";
export const WHATSAPP_NEGOCIO_TABLE = "whatsapp_negocio_hooks";
export const WHATSAPP_NEGOCIO_FUNCTION = "whatsapp-negocio-webhook";

const ON = /^(1|true|on|yes|sim|ligado)$/i;
const UUID_RE = /^[0-9a-f-]{36}$/i;
export const HOOK_ID_RE = /^[a-f0-9]{32}$/;
export const PHONE_ID_RE = /^\d{5,25}$/;
/** App secret da Meta: 32 caracteres hexadecimais (aceita um pouco mais de folga). */
export const APP_SECRET_RE = /^[A-Za-z0-9]{16,128}$/;

/** A flag está ligada no servidor (para alguém)? */
export function whatsappNegocioFlagOn(env: Env): boolean {
  return ON.test((env("VERTAL_WHATSAPP_NEGOCIO") ?? "").trim());
}

/** Flag ligada E a conta na lista (VERTAL_WHATSAPP_NEGOCIO_USER_IDS; "*" = todos). Falha fechada. */
export function whatsappNegocioAllowed(env: Env, userId: string | null | undefined): boolean {
  if (!userId || !UUID_RE.test(userId) || !whatsappNegocioFlagOn(env)) return false;
  const list = (env("VERTAL_WHATSAPP_NEGOCIO_USER_IDS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.includes("*") || list.some((id) => id.toLowerCase() === userId.toLowerCase());
}

/** Id aleatório do webhook do cliente (vai no endereço; não é segredo sozinho: a assinatura da Meta é). */
export function newHookId(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return Array.from(random(16), (b) => b.toString(16).padStart(2, "0")).join("");
}

function hex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Token de verificação do webhook (o "Verify token" que o cliente cola na Meta). Derivado do hook_id com a
 * chave do servidor, então não precisa ser guardado e não dá para adivinhar sem a chave.
 */
export async function deriveVerifyToken(hookId: string, serverKey: string): Promise<string> {
  if (!HOOK_ID_RE.test(hookId) || !serverKey) throw new Error("verify_token_unavailable");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(serverKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`whatsapp-negocio:${hookId}`));
  return `vertal_${hex(mac).slice(0, 32)}`;
}

/** Endereço do webhook que o cliente cola na Meta (App → WhatsApp → Configuração → Webhook). */
export function webhookUrl(supabaseUrl: string, hookId: string): string {
  return `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/${WHATSAPP_NEGOCIO_FUNCTION}?h=${hookId}`;
}

export interface HookInput { phoneNumberId: string; appSecret: string }
export type HookInputError = "phone_number_id" | "app_secret";

export function validateHookInput(raw: unknown): { ok: true; value: HookInput } | { ok: false; errors: HookInputError[] } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const phoneNumberId = typeof r.phoneNumberId === "string" ? r.phoneNumberId.trim() : "";
  const appSecret = typeof r.appSecret === "string" ? r.appSecret.trim() : "";
  const errors: HookInputError[] = [];
  if (!PHONE_ID_RE.test(phoneNumberId)) errors.push("phone_number_id");
  if (!APP_SECRET_RE.test(appSecret)) errors.push("app_secret");
  return errors.length ? { ok: false, errors } : { ok: true, value: { phoneNumberId, appSecret } };
}

/**
 * Deixa no corpo do webhook só as mudanças do número do cliente (value.metadata.phone_number_id).
 * Um app da Meta pode ter vários números; mensagem de outro número não entra na caixa deste cliente.
 */
export function onlyPhone(body: unknown, phoneNumberId: string): unknown {
  const root = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  if (!root || !Array.isArray(root.entry)) return { object: root?.object, entry: [] };
  const entry = root.entry.map((e) => {
    const er = e && typeof e === "object" ? (e as Record<string, unknown>) : {};
    const changes = Array.isArray(er.changes) ? er.changes : [];
    return {
      ...er,
      changes: changes.filter((c) => {
        const value = (c as { value?: { metadata?: { phone_number_id?: unknown } } })?.value;
        return String(value?.metadata?.phone_number_id ?? "") === phoneNumberId;
      }),
    };
  });
  return { ...root, entry };
}

/** A conversa fala de WhatsApp? (para a regra de prontidão entrar no prompt só quando importa) */
export function wantsWhatsApp(texts: string[]): boolean {
  const t = texts.slice(-6).join("\n").toLowerCase();
  return /(whats\s?app|\bwhats\b|\bzap\b|zapzap|\bwpp\b|wa\.me)/.test(t);
}

export type TokenState = "connected" | "pending" | "missing";

export interface NegocioReadiness {
  allowed: boolean;
  token: TokenState;
  receiving: boolean;
  lastEventAt: string | null;
}

export function tokenStateOf(rows: Array<{ app_key: string; status: string | null }>): TokenState {
  const mine = rows.filter((r) => r.app_key === WHATSAPP_NEGOCIO_APP);
  if (mine.some((r) => r.status === "connected")) return "connected";
  return mine.length ? "pending" : "missing";
}

/** Regra que vale sempre que a conversa fala de WhatsApp (com a flag ligada para a conta). */
export const WHATSAPP_ALWAYS_RULE =
  "WhatsApp: só pela WhatsApp Business Cloud API oficial da Meta. Nunca abra nem automatize o WhatsApp Web (navegador, " +
  "navigator, script, QR Code) para mandar ou ler mensagens: os termos do WhatsApp proíbem e o número do cliente é banido. " +
  "Se pedirem isso, explique em uma frase e ofereça o caminho oficial. Não mande mensagem em massa para quem não pediu.";

/** Uma linha para o chat: o que funciona agora e o que falta, em ordem. */
export function negocioReadinessLine(r: NegocioReadiness): string {
  const parts: string[] = [WHATSAPP_ALWAYS_RULE];
  if (r.token === "connected") {
    parts.push(
      "Envio pelo número do cliente está pronto: texto livre com {\"tool\":\"fluxos\",\"op\":\"run\",\"app\":\"whatsapp-cloud\",\"kind\":\"action\",\"key\":\"sendText\",\"parameters\":{\"to\":\"5511…\",\"body\":\"…\"}} " +
      "(só para quem escreveu nas últimas 24 h) e template aprovado com key \"sendTemplate\" (parameters: to, template, language, bodyParameters) para quem não escreveu; " +
      "veja os aprovados com kind \"search\", key \"listTemplates\". O usuário aprova cada envio no cartão.",
    );
  } else {
    parts.push(
      r.token === "pending"
        ? "O WhatsApp do cliente começou a ser conectado e não terminou: peça para concluir em Conectores → WhatsApp (token permanente e ID do número)."
        : "O WhatsApp do cliente não está conectado: peça para conectar em Conectores → WhatsApp (token permanente e ID do número da Meta).",
    );
  }
  if (r.receiving) {
    parts.push(
      "Mensagens recebidas estão chegando na caixa: leia com {\"tool\":\"channel_inbox\",\"channel\":\"whatsapp\"} e responda dentro de 24 h com " +
      "{\"tool\":\"channel_send\",\"channel\":\"whatsapp\",\"to\":\"id da caixa\",\"text\":\"…\"}.",
    );
  } else if (r.token === "connected") {
    parts.push("Para ler o que os clientes mandam, falta ligar o webhook em Conectores → WhatsApp → Receber mensagens no Vertal Chat (App Secret + endereço na Meta).");
  }
  return parts.join(" ");
}
