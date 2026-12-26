/**
 * vertal.js (pixel do Vertal DePIN) no Vertal Dev — helpers do navegador.
 * Tudo aqui é no-op até o <VertalPixel/> montar (o Worker disse que está ligado).
 * Só nomes de evento: nunca prompt, código, mensagem, e-mail, valores de formulário ou segredos.
 */
type V = {
  q?: unknown[];
  init: (o: unknown) => Promise<void>;
  track: (e: string, d?: unknown, o?: unknown) => Promise<boolean>;
  trackCustom: (e: string, d?: unknown, o?: unknown) => Promise<boolean>;
  identify: (id: string | null) => void;
  consent: { grant: () => Promise<void> };
};
export type VertalWindow = Window & { Vertal?: V; __vertalPixelOn?: boolean };

/** Apps gerados/publicados por clientes: o pixel nunca roda nessas rotas. */
export function isCustomerAppPath(path: string): boolean {
  return /^\/(app|embed)(\/|$)/.test(path);
}

/**
 * Telas onde o banner de cookies do vertal.dev não aparece: apps dos clientes e
 * apps de tela cheia com campo de digitação embaixo (Dona Maria Pix), onde o
 * banner cobria o input no celular (07/12/2026).
 */
export const NO_CONSENT_BANNER_PATHS = [/^\/creative\/dona-maria-pix(\/|$)/];

export function hidesConsentBanner(path: string): boolean {
  return isCustomerAppPath(path) || NO_CONSENT_BANNER_PATHS.some((re) => re.test(path));
}

function v(): V | undefined {
  if (typeof window === 'undefined') return undefined;
  const w = window as VertalWindow;
  if (!w.__vertalPixelOn || isCustomerAppPath(window.location.pathname)) return undefined;
  return w.Vertal;
}

/** Evento padrão (PageView, CompleteRegistration, InitiateCheckout...). */
export function vtrack(event: string): void {
  void v()?.track(event)?.catch?.(() => {});
}

/** Evento próprio do app, sem payload (ex.: "Login", "ProjectCreated"). */
export function vtrackCustom(event: string): void {
  if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(event)) return;
  void v()?.trackCustom(event)?.catch?.(() => {});
}

/** sha256("<app>:<id>") — igual ao externalId do servidor; o gateway ainda aplica HMAC com PIXEL_ID_SALT. */
export async function hashedId(appId: string, userId: string): Promise<string | null> {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${appId}:${userId}`));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}
