/**
 * WEB_PUSH · notificação por push do vertal.dev no navegador (docs/PUSH-VERTAL-DEV.md).
 * Servidor: supabase/functions/web-push (flag VERTAL_WEB_PUSH + VERTAL_WEB_PUSH_USER_IDS). Sem a flag, status
 * responde enabled=false e a tela não aparece. Só assina com a permissão "Notificações" dada pela pessoa.
 * Android: Chrome, Edge, Firefox, Samsung Internet. iPhone/iPad: só com o Vertal na Tela de Início (iOS 16.4+).
 */
import { supabase } from "@/integrations/supabase/client";

export interface PushSettingsView {
  reminders: boolean;
  chat_tasks: boolean;
  messages: boolean;
  builds: boolean;
  show_preview: boolean;
}

export interface WebPushStatus {
  enabled: boolean;
  publicKey?: string;
  devices?: number;
  settings?: PushSettingsView;
}

export type DeviceState = "on" | "off" | "denied" | "unsupported" | "ios_needs_home_screen";
export const PUSH_DEVICE_MARK = "vertal:web-push:endpoint";

export function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function bytesToB64url(b: ArrayBuffer | null | undefined): string {
  if (!b) return "";
  let s = "";
  for (const x of new Uint8Array(b)) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function isIos(nav: Navigator = navigator): boolean {
  return /iphone|ipad|ipod/i.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
}

export function isStandalone(win: Window = window): boolean {
  return win.matchMedia?.("(display-mode: standalone)").matches === true || (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function pushSupported(win: Window = window): boolean {
  return typeof win !== "undefined" && "serviceWorker" in win.navigator && "PushManager" in win && "Notification" in win;
}

/** Nome curto do aparelho para a lista (sem dado pessoal). */
export function deviceLabel(nav: Navigator = navigator): string {
  const ua = nav.userAgent;
  const os = /android/i.test(ua) ? "Android" : isIos(nav) ? "iPhone/iPad" : /windows/i.test(ua) ? "Windows" : /mac os/i.test(ua) ? "Mac" : /linux/i.test(ua) ? "Linux" : "Navegador";
  const br = /edg\//i.test(ua) ? "Edge" : /samsungbrowser/i.test(ua) ? "Samsung Internet" : /firefox/i.test(ua) ? "Firefox" : /chrome|crios/i.test(ua) ? "Chrome" : /safari/i.test(ua) ? "Safari" : "";
  return br ? `${br} · ${os}` : os;
}

async function call<T>(body: Record<string, unknown>): Promise<T | null> {
  const { data, error } = await supabase.functions.invoke("web-push", { body });
  if (error) return null;
  return data as T;
}

export async function fetchPushStatus(): Promise<WebPushStatus> {
  const r = await call<WebPushStatus & { ok?: boolean }>({ op: "status" });
  return r ?? { enabled: false };
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!pushSupported()) return null;
  const reg = (await navigator.serviceWorker.getRegistration("/")) ?? null;
  return reg?.pushManager ? reg : null;
}

/** Como está este aparelho agora (sem pedir nada). */
export async function deviceState(): Promise<DeviceState> {
  if (!pushSupported()) return isIos() && !isStandalone() ? "ios_needs_home_screen" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await registration();
  if (!reg) return "unsupported";
  const sub = await reg.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "on" : "off";
}

/**
 * Liga os avisos neste aparelho: pede a permissão (precisa vir de um toque), assina com a chave do servidor e grava.
 * Se a assinatura antiga é de outra chave, troca. Idempotente.
 */
export async function enableOnThisDevice(publicKey: string): Promise<DeviceState | "error"> {
  if (!pushSupported()) return isIos() && !isStandalone() ? "ios_needs_home_screen" : "unsupported";
  const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "denied" : "off";
  try {
    const reg = await registration();
    if (!reg) return "unsupported";
    let sub = await reg.pushManager.getSubscription();
    if (sub && bytesToB64url(sub.options?.applicationServerKey) && bytesToB64url(sub.options.applicationServerKey) !== publicKey) {
      await sub.unsubscribe().catch(() => undefined);
      sub = null;
    }
    sub = sub ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(publicKey) }));
    const r = await call<{ ok?: boolean }>({ op: "subscribe", subscription: sub.toJSON(), label: deviceLabel() });
    if (!r?.ok) return "error";
    localStorage.setItem(PUSH_DEVICE_MARK, sub.endpoint);
    return "on";
  } catch {
    return "error";
  }
}

export async function disableOnThisDevice(): Promise<void> {
  try {
    const reg = await registration();
    const sub = await reg?.pushManager.getSubscription();
    const endpoint = sub?.endpoint ?? localStorage.getItem(PUSH_DEVICE_MARK) ?? "";
    await sub?.unsubscribe().catch(() => undefined);
    localStorage.removeItem(PUSH_DEVICE_MARK);
    if (endpoint) await call({ op: "unsubscribe", endpoint });
  } catch {
    /* melhor esforço */
  }
}

/** Ao abrir a tela: se este aparelho já tinha ligado, confere a assinatura (chave nova ou assinatura trocada). */
export async function refreshThisDevice(publicKey: string): Promise<void> {
  if (!pushSupported() || Notification.permission !== "granted" || !localStorage.getItem(PUSH_DEVICE_MARK)) return;
  await enableOnThisDevice(publicKey);
}

export async function savePushSettings(settings: Partial<PushSettingsView>): Promise<PushSettingsView | null> {
  const r = await call<{ ok?: boolean; settings?: PushSettingsView }>({ op: "settings", settings });
  return r?.ok && r.settings ? r.settings : null;
}

export async function sendTestPush(): Promise<{ ok: boolean; sent: number }> {
  const r = await call<{ ok?: boolean; sent?: number }>({ op: "test" });
  return { ok: r?.ok === true, sent: r?.sent ?? 0 };
}
