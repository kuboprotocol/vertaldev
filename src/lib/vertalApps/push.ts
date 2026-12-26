/**
 * Vertal Apps · notificações com o app FECHADO (Web Push). Servidor: worker/vertalAppsPush.ts.
 * Só com a permissão "Notificações" ligada pela pessoa (opt-in) e com o navegador permitindo.
 * iPhone/iPad: só app adicionado à Tela de Início, iOS/iPadOS 16.4 ou mais novo (fora disso o navegador não tem PushManager).
 * Flag do navegador: VITE_VERTAL_APPS_PUSH. O Worker tem a própria: VERTAL_APPS_PUSH_ENABLED.
 */
import { supabase } from "@/integrations/supabase/client";
import { appBase } from "./core";

type Env = Record<string, string | boolean | undefined>;
const ENV = (): Env => (import.meta.env ?? {}) as Env;
export const PUSH_MARK_PREFIX = "vertal:apps:push:";

export function vertalAppsPushEnabled(env: Env = ENV()): boolean {
  return /^(1|true|yes|on|sim)$/i.test(String(env.VITE_VERTAL_APPS_PUSH ?? "").trim());
}

export function b64urlToBytes(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export type PushState = "ok" | "unsupported" | "denied" | "error";

/** Assina este aparelho para receber avisos do app (idempotente). */
export async function ensurePushSubscription(id: string): Promise<PushState> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission !== "granted") return "denied";
  try {
    const reg = await navigator.serviceWorker.getRegistration(appBase(id));
    if (!reg?.pushManager) return "unsupported";
    const k = await fetch("/apps/api/push/key").then((r) => (r.ok ? (r.json() as Promise<{ publicKey?: string }>) : null));
    if (!k?.publicKey) return "error";
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(k.publicKey) }));
    const r = await fetch("/apps/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ appId: id, subscription: sub.toJSON() }) });
    if (!r.ok) return "error";
    localStorage.setItem(PUSH_MARK_PREFIX + id, sub.endpoint);
    return "ok";
  } catch {
    return "error";
  }
}

/** Desliga os avisos deste aparelho (permissão desligada ou app removido). */
export async function removePushSubscription(id: string): Promise<void> {
  try {
    const endpoint = localStorage.getItem(PUSH_MARK_PREFIX + id);
    if (!endpoint) return;
    localStorage.removeItem(PUSH_MARK_PREFIX + id);
    const reg = await navigator.serviceWorker?.getRegistration(appBase(id));
    const sub = await reg?.pushManager?.getSubscription();
    await sub?.unsubscribe().catch(() => undefined);
    await fetch("/apps/api/push/unsubscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ appId: id, endpoint }) });
  } catch {
    /* melhor esforço */
  }
}

/** Dono do app: manda um aviso para todos os aparelhos que instalaram e ligaram as notificações. */
export async function sendPushToInstalls(id: string, title: string, body: string): Promise<{ ok: boolean; devices?: number; error?: string }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { ok: false, error: "login_required" };
  const r = await fetch("/apps/api/push/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ appId: id, title, body }),
  }).catch(() => null);
  const j = (r ? await r.json().catch(() => ({})) : {}) as { ok?: boolean; sent?: number; error?: string };
  return r?.ok && j.ok ? { ok: true, devices: j.sent ?? 0 } : { ok: false, error: j.error ?? "error" };
}
