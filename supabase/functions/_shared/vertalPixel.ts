// vertal.js (pixel do Vertal DePIN) — eventos do servidor do Vertal Dev (estilo Conversions API).
// DESLIGADO por padrão. Liga só com os segredos das Edge Functions:
//   VERTAL_PIXEL_ENABLED=true, VERTAL_JS_SRC=https://<gateway>/sdk/v1/vertal.js,
//   VERTAL_PIXEL_LEGAL_BASIS=<decisão LGPD do dono>, VERTAL_PIXEL_SERVER_TOKEN=<token do app vertal-dev>.
// O que sai: nome do evento, id do evento, horário, sha256("vertal-dev:<user id>"), valor e moeda.
// Nunca: e-mail, nome, CPF/CNPJ, cartão, prompt, código, mensagem, segredos. O gateway ainda aplica HMAC
// com PIXEL_ID_SALT no id e trunca o IP (/24, /48).

export type ServerEvent = "Subscribe" | "Purchase" | "StartTrial";

export interface PixelSettings {
  on: boolean;
  appId: string;
  gateway: string;
  serverToken: string;
  /** VERTAL_PIXEL_LEGAL_BASIS=consent: evento só sai quando a escolha do usuário (cookie vertal_consent) era "granted". */
  consentRequired?: boolean;
}

type EnvGet = (k: string) => string | undefined;
const denoEnv: EnvGet = (k) => {
  try {
    return (globalThis as unknown as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k);
  } catch {
    return undefined;
  }
};

export function pixelSettings(get: EnvGet = denoEnv): PixelSettings {
  const appId = (get("VERTAL_APP_ID") || "vertal-dev").trim();
  let gateway = "";
  try {
    const u = new URL((get("VERTAL_JS_SRC") || "").trim());
    if (u.protocol === "https:") gateway = u.origin;
  } catch {
    gateway = "";
  }
  const on = get("VERTAL_PIXEL_ENABLED") === "true" && !!(get("VERTAL_PIXEL_LEGAL_BASIS") || "").trim() && !!gateway &&
    /^[a-z0-9][a-z0-9._-]{1,63}$/.test(appId);
  return { on, appId, gateway: on ? gateway : "", serverToken: on ? (get("VERTAL_PIXEL_SERVER_TOKEN") || "").trim() : "",
    consentRequired: (get("VERTAL_PIXEL_LEGAL_BASIS") || "").trim() === "consent" };
}

export async function externalId(userId: string, appId: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${appId}:${userId}`));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface TrackInput {
  userId: string;
  eventId: string;
  /** Valor na menor unidade da moeda (centavos), como a Stripe manda. */
  amountMinor?: number | null;
  currency?: string | null;
  contentType?: "plan" | "credits";
  now?: number;
  /** Escolha do usuário no banner quando abriu o checkout (metadata vertal_consent). */
  consent?: boolean;
}

export async function serverPayload(name: ServerEvent, i: TrackInput, appId: string) {
  const custom: Record<string, unknown> = {};
  const cur = (i.currency || "").toUpperCase();
  if (typeof i.amountMinor === "number" && Number.isFinite(i.amountMinor) && /^[A-Z]{3}$/.test(cur)) {
    custom.value = Math.round(i.amountMinor) / 100;
    custom.currency = cur;
  }
  if (i.contentType) custom.content_type = i.contentType;
  return {
    event_name: name,
    event_id: i.eventId.replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 64),
    event_time: Math.floor((i.now ?? Date.now()) / 1000),
    action_source: "system_generated",
    user_data: { external_id: await externalId(i.userId, appId) },
    custom_data: custom,
  };
}

/** Nunca lança e nunca atrasa o webhook mais que 3 s. Desligado ou sem token: não faz nada. */
export async function trackServer(
  name: ServerEvent,
  i: TrackInput,
  f: typeof fetch = fetch,
  s: PixelSettings = pixelSettings(),
): Promise<boolean> {
  if (!s.on || !s.serverToken || !i.userId || !i.eventId) return false;
  if (s.consentRequired && i.consent !== true) return false;
  try {
    const r = await f(`${s.gateway}/v1/pixel/server`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.serverToken}` },
      body: JSON.stringify({ data: [await serverPayload(name, i, s.appId)] }),
      signal: AbortSignal.timeout(3000),
    });
    return r.ok;
  } catch (e) {
    console.warn("[vertal-pixel]", (e as Error).message);
    return false;
  }
}
