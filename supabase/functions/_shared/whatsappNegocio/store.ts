// WHATSAPP_NEGOCIO · webhook por cliente: leitura e gravação em public.whatsapp_negocio_hooks (service role).
// O App Secret da Meta fica criptografado (AES-GCM, CONNECTOR_ENC_KEY) e nunca volta para o navegador.
import { decryptSecret, encryptSecret } from "../connectorCrypto.ts";
import { HOOK_ID_RE, newHookId, WHATSAPP_NEGOCIO_TABLE } from "./core.ts";

export interface HookRow {
  user_id: string;
  hook_id: string;
  phone_number_id: string;
  app_secret_ct: string;
  app_secret_iv: string;
  app_secret_tag: string;
  last_event_at: string | null;
  updated_at: string | null;
}

const COLS = "user_id,hook_id,phone_number_id,app_secret_ct,app_secret_iv,app_secret_tag,last_event_at,updated_at";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = any;

export async function hookByUser(admin: Admin, userId: string): Promise<HookRow | null> {
  const { data, error } = await admin.from(WHATSAPP_NEGOCIO_TABLE).select(COLS).eq("user_id", userId).maybeSingle();
  if (error) throw new Error(`hook lookup ${error.code ?? "error"}`);
  return (data as HookRow | null) ?? null;
}

export async function hookById(admin: Admin, hookId: string): Promise<HookRow | null> {
  if (!HOOK_ID_RE.test(hookId)) return null;
  const { data, error } = await admin.from(WHATSAPP_NEGOCIO_TABLE).select(COLS).eq("hook_id", hookId).maybeSingle();
  if (error) throw new Error(`hook lookup ${error.code ?? "error"}`);
  return (data as HookRow | null) ?? null;
}

/** Salva (ou troca) o número e o App Secret. Mantém o hook_id existente para o endereço na Meta não mudar. */
export async function saveHook(admin: Admin, userId: string, phoneNumberId: string, appSecret: string): Promise<HookRow> {
  const current = await hookByUser(admin, userId);
  const enc = await encryptSecret(appSecret);
  const row = {
    user_id: userId,
    hook_id: current?.hook_id ?? newHookId(),
    phone_number_id: phoneNumberId,
    app_secret_ct: enc.ciphertext,
    app_secret_iv: enc.iv,
    app_secret_tag: enc.tag,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await admin.from(WHATSAPP_NEGOCIO_TABLE).upsert(row, { onConflict: "user_id" }).select(COLS).single();
  if (error) throw new Error(`hook save ${error.code ?? "error"}`);
  return data as HookRow;
}

export async function removeHook(admin: Admin, userId: string): Promise<void> {
  const { error } = await admin.from(WHATSAPP_NEGOCIO_TABLE).delete().eq("user_id", userId);
  if (error) throw new Error(`hook remove ${error.code ?? "error"}`);
}

export async function touchHook(admin: Admin, hookId: string): Promise<void> {
  await admin.from(WHATSAPP_NEGOCIO_TABLE).update({ last_event_at: new Date().toISOString() }).eq("hook_id", hookId);
}

export function hookAppSecret(row: HookRow): Promise<string> {
  return decryptSecret({ ciphertext: row.app_secret_ct, iv: row.app_secret_iv, tag: row.app_secret_tag });
}
