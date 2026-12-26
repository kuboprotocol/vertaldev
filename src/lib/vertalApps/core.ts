/**
 * Vertal Apps · núcleo sem React (testável): caminhos, nome/cor/ícone, permissões, sandbox, lista de apps
 * instalados (localStorage) e detecção de plataforma para o passo "instalar".
 * Os mesmos cálculos de nome/cor/iniciais existem no Worker (worker/vertalAppsRoutes.ts); o teste confere que batem.
 */

export const VERTAL_APPS_BASE = "/apps";
export const VERTAL_APPS_REGISTRY_KEY = "vertal:apps:installed:v1";
export const VERTAL_APPS_DATA_PREFIX = "vertal:apps:data:";
/** Limite dos dados salvos por app (localStorage do app, guardado pelo Vertal no aparelho). */
export const VERTAL_APPS_DATA_MAX_CHARS = 2_000_000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PALETTE = ["#1F3A5F", "#2E5E4E", "#7A3E2E", "#4B3F72", "#2F4858", "#7A5A12", "#3D5A80", "#5B4636", "#1E4D5C", "#6B2D3E"];

export const isAppId = (id: string | null | undefined): id is string => !!id && UUID_RE.test(id);

export const appBase = (id: string) => `${VERTAL_APPS_BASE}/${id.toLowerCase()}/`;

export type AppsRoute = { kind: "list" } | { kind: "app"; id: string } | null;

/** /apps ou /apps/ → lista "Meus apps instalados"; /apps/<uuid>/… → o app. Outro caminho → null. */
export function parseAppsPath(pathname: string): AppsRoute {
  if (pathname === VERTAL_APPS_BASE || pathname === `${VERTAL_APPS_BASE}/`) return { kind: "list" };
  const m = /^\/apps\/([0-9a-fA-F-]{36})(\/.*)?$/.exec(pathname);
  if (m && isAppId(m[1])) return { kind: "app", id: m[1].toLowerCase() };
  return null;
}

export function cleanAppName(raw: string | null | undefined): string {
  // eslint-disable-next-line no-control-regex
  const s = String(raw ?? "").replace(/[\u0000-\u001f\u007f<>"`]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40).trim();
  return s || "App";
}

export function appColor(raw: string | null | undefined, name: string): string {
  const c = String(raw ?? "").trim();
  if (/^#[0-9a-f]{6}$/i.test(c)) return c.toUpperCase();
  let h = 2166136261;
  for (const ch of name) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function appInitials(name: string): string {
  const words = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  if (!words.length) return "V";
  if (words.length === 1) return words[0].slice(0, 2);
  return (words[0][0] + words[words.length - 1][0]).slice(0, 2); // primeira e última palavra: "Controle de Gastos" → CG
}

/** Versão curta (FNV-1a, 8 hex) do carimbo do projeto: muda quando qualquer arquivo ou o app salvo muda. */
export function versionOf(stamp: string): string {
  let h = 2166136261;
  for (let i = 0; i < stamp.length; i++) h = Math.imul(h ^ stamp.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, "0");
}

export function assetQuery(name: string, color: string, version: string): string {
  return `n=${encodeURIComponent(name)}&c=${encodeURIComponent(color)}&v=${encodeURIComponent(version)}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Permissões: tudo desligado por padrão, o dono liga uma a uma, e pode desligar depois.
// ---------------------------------------------------------------------------------------------------------------
export const APP_PERMISSIONS = ["notifications", "files", "camera", "microphone", "location"] as const;
export type AppPermission = (typeof APP_PERMISSIONS)[number];
export type AppPermissions = Record<AppPermission, boolean>;

export const DEFAULT_PERMISSIONS: AppPermissions = { notifications: false, files: false, camera: false, microphone: false, location: false };

export function normalizePermissions(p: Partial<Record<string, unknown>> | null | undefined): AppPermissions {
  const out = { ...DEFAULT_PERMISSIONS };
  for (const k of APP_PERMISSIONS) out[k] = p?.[k] === true;
  return out;
}

/** Letras para o QR code: n=notificações, f=arquivos, c=câmera, m=microfone, l=localização. */
export function permissionsToCode(p: AppPermissions): string {
  return APP_PERMISSIONS.filter((k) => p[k]).map((k) => (k === "microphone" ? "m" : k === "location" ? "l" : k[0])).join("");
}

export function permissionsFromCode(code: string | null | undefined): AppPermissions {
  const s = String(code ?? "");
  return { notifications: s.includes("n"), files: s.includes("f"), camera: s.includes("c"), microphone: s.includes("m"), location: s.includes("l") };
}

/**
 * sandbox do iframe do app. NUNCA allow-same-origin (o app não enxerga a sessão do Vertal Dev, nem outros apps)
 * e nunca allow-top-navigation. Download de arquivos só com a permissão "Arquivos".
 */
export function sandboxFor(p: AppPermissions): string {
  const base = ["allow-scripts", "allow-forms", "allow-modals", "allow-popups", "allow-popups-to-escape-sandbox"];
  if (p.files) base.push("allow-downloads");
  return base.join(" ");
}

/** allow (Permissions Policy) do iframe: compartilhar e tela cheia sempre; câmera/microfone/local só se liberado. */
export function iframeAllowFor(p: AppPermissions): string {
  const parts = ["web-share *", "fullscreen *", "clipboard-write *"];
  if (p.camera) parts.push("camera *");
  if (p.microphone) parts.push("microphone *");
  if (p.location) parts.push("geolocation *");
  return parts.join("; ");
}

// ---------------------------------------------------------------------------------------------------------------
// Lista de apps instalados neste aparelho (localStorage do vertal.dev; nada no banco).
// ---------------------------------------------------------------------------------------------------------------
export interface InstalledApp {
  id: string;
  name: string;
  color: string;
  version: string;
  permissions: AppPermissions;
  installedAt: string;
  updatedAt: string;
  /** De onde o código veio: projeto do dono, app publicado ou QR code. */
  source: "owner" | "published" | "ticket";
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function readRegistry(storage: StorageLike | null | undefined): InstalledApp[] {
  try {
    const raw = storage?.getItem(VERTAL_APPS_REGISTRY_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(list)) return [];
    return list
      .filter((a): a is InstalledApp => !!a && typeof a === "object" && isAppId((a as InstalledApp).id))
      .map((a) => ({ ...a, name: cleanAppName(a.name), permissions: normalizePermissions(a.permissions) }));
  } catch {
    return [];
  }
}

export function getInstalled(storage: StorageLike | null | undefined, id: string): InstalledApp | null {
  return readRegistry(storage).find((a) => a.id === id.toLowerCase()) ?? null;
}

export function upsertInstalled(storage: StorageLike | null | undefined, app: InstalledApp): InstalledApp[] {
  const list = readRegistry(storage).filter((a) => a.id !== app.id.toLowerCase());
  const next = [{ ...app, id: app.id.toLowerCase() }, ...list].slice(0, 100);
  try {
    storage?.setItem(VERTAL_APPS_REGISTRY_KEY, JSON.stringify(next));
  } catch {
    /* armazenamento cheio/bloqueado: o app ainda abre nesta visita */
  }
  return next;
}

export function removeInstalled(storage: StorageLike | null | undefined, id: string): InstalledApp[] {
  const next = readRegistry(storage).filter((a) => a.id !== id.toLowerCase());
  try {
    storage?.setItem(VERTAL_APPS_REGISTRY_KEY, JSON.stringify(next));
    storage?.removeItem(VERTAL_APPS_DATA_PREFIX + id.toLowerCase());
  } catch {
    /* ignore */
  }
  return next;
}

export function readAppData(storage: StorageLike | null | undefined, id: string): Record<string, string> {
  try {
    const raw = storage?.getItem(VERTAL_APPS_DATA_PREFIX + id.toLowerCase());
    const obj = raw ? (JSON.parse(raw) as unknown) : {};
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) if (typeof v === "string") out[k] = v;
    return out;
  } catch {
    return {};
  }
}

/** Grava os dados do app; acima do limite não grava (devolve false) para não estourar o armazenamento do site. */
export function writeAppData(storage: StorageLike | null | undefined, id: string, data: Record<string, string>): boolean {
  const raw = JSON.stringify(data);
  if (raw.length > VERTAL_APPS_DATA_MAX_CHARS) return false;
  try {
    storage?.setItem(VERTAL_APPS_DATA_PREFIX + id.toLowerCase(), raw);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Plataforma: como instalar em cada aparelho.
// ---------------------------------------------------------------------------------------------------------------
export type Platform = "android" | "ios" | "ipados" | "mac-safari" | "desktop-chromium" | "firefox" | "other";
export type InstallMethod = "prompt" | "ios-share" | "mac-dock" | "browser-menu";

export function detectPlatform(ua: string, maxTouchPoints = 0): Platform {
  const s = ua || "";
  if (/Android/i.test(s)) return /Firefox/i.test(s) ? "firefox" : "android";
  if (/iPhone|iPod/i.test(s)) return "ios";
  if (/iPad/i.test(s) || (/Macintosh/i.test(s) && maxTouchPoints > 1)) return "ipados";
  if (/Firefox\//i.test(s)) return "firefox";
  if (/Macintosh/i.test(s) && /Safari\//i.test(s) && !/(Chrome|Chromium|Edg|OPR)\//i.test(s)) return "mac-safari";
  if (/(Chrome|Chromium|Edg|OPR)\//i.test(s)) return "desktop-chromium";
  return "other";
}

/** "prompt" = o navegador mostra o botão de instalar (Android, Windows, Mac, Linux, ChromeOS com Chrome/Edge). */
export function installMethodFor(p: Platform): InstallMethod {
  if (p === "ios" || p === "ipados") return "ios-share";
  if (p === "mac-safari") return "mac-dock";
  if (p === "android" || p === "desktop-chromium") return "prompt";
  return "browser-menu";
}

export function isMobilePlatform(p: Platform): boolean {
  return p === "android" || p === "ios" || p === "ipados";
}

/** Atalhos de teclado do app instalado (computador). */
export function shortcutFor(e: { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }): "menu" | "update" | "close-menu" | null {
  const mod = !!(e.ctrlKey || e.metaKey);
  const k = (e.key || "").toLowerCase();
  if (mod && !e.shiftKey && k === "k") return "menu";
  if (mod && e.shiftKey && k === "u") return "update";
  if (k === "escape") return "close-menu";
  return null;
}
