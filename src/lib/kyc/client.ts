// Cliente do "KYC no celular" (/api/kyc/* no Worker do vertal.dev).
import { supabase } from '@/integrations/supabase/client';
import type { KycLang } from '../../../supabase/functions/_shared/kycHandoff';
import { navigatorApiBase } from '@/lib/navigator/client';

export type KycOwnerHandoff = {
  id: string;
  sessionId: string;
  status: 'waiting' | 'opened' | 'applied' | 'done' | 'cancelled' | 'expired' | 'failed';
  kind: 'liveness' | 'selfie' | 'document' | 'identity';
  vendor: { id: string; name: string } | null;
  hasVendorLink: boolean;
  uploadSlots: Array<{ slot: number; label: string; accept: string; side: 'front' | 'back' | 'selfie' | 'any' }>;
  liveCameraOnly: boolean;
  lang: KycLang;
  linkExpiresAt: number;
  reason: string | null;
  updatedAt: number;
  files: Array<{ name: string; mime: string; size: number; slot: number; side: string }>;
};

export interface KycWatchResponse {
  ok: boolean;
  error?: string;
  supported?: boolean;
  pending?: boolean;
  handoff?: KycOwnerHandoff | null;
  link?: string;
}

export type KycPhoneView = {
  status: KycOwnerHandoff['status'];
  kind: KycOwnerHandoff['kind'];
  vendor: { id: string; name: string } | null;
  vendorPhoneUrl: string | null;
  pageUrl: string | null;
  uploadSlots: Array<{ slot: number; label: string; side: 'front' | 'back' | 'selfie' | 'any'; photoOnly?: boolean }>;
  liveCameraOnly: boolean;
  lang: KycLang;
  linkExpiresAt: number;
  sent: Array<{ slot: number; name: string; size: number; side: string }>;
};

export interface KycPhoneResponse {
  ok: boolean;
  error?: string;
  deviceKey?: string;
  view?: KycPhoneView;
  /** page_changed: campos da página nova que aceitam o arquivo enviado (o celular reenvia sozinho se houver um só). */
  mimeFits?: number[];
  /** Idioma da passagem (o da conversa) também nos erros sem `view` (ex.: aberto em outro aparelho). */
  lang?: KycLang;
}

/** Mesma origem das rotas do Navigator, trocando o prefixo. */
export function kycApiBase(base: string = navigatorApiBase()): string {
  return base.replace(/\/api\/navigator$/, '/api/kyc');
}

async function post<T>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<T | null> {
  try {
    const res = await fetch(`${kycApiBase()}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => null)) as T | null;
    if (data) return data;
    return { ok: false, error: res.status === 404 ? 'not_found' : 'generic' } as T;
  } catch {
    return null;
  }
}

export async function callKyc(route: 'access' | 'watch' | 'cancel', body: Record<string, unknown>): Promise<KycWatchResponse> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { ok: false, error: 'unauthorized' };
  return (await post<KycWatchResponse>(route, body, { Authorization: `Bearer ${session.access_token}` })) ?? { ok: false, error: 'generic' };
}

const DEVICE_KEY = (token: string) => `vertal.kyc.device.${token.slice(0, 16)}`;

export function storedDeviceKey(token: string): string | null {
  try {
    return sessionStorage.getItem(DEVICE_KEY(token));
  } catch {
    return null;
  }
}

function rememberDeviceKey(token: string, key: string): void {
  try {
    sessionStorage.setItem(DEVICE_KEY(token), key);
  } catch { /* modo privado: vale só nesta aba */ }
}

export async function phoneOpen(token: string): Promise<KycPhoneResponse> {
  const known = storedDeviceKey(token);
  const res = (await post<KycPhoneResponse>(`h/${token}/open`, known ? { deviceKey: known } : {})) ?? { ok: false, error: 'generic' };
  if (res.ok && res.deviceKey) rememberDeviceKey(token, res.deviceKey);
  return res;
}

export async function phoneFinish(token: string, op: 'done' | 'cancel'): Promise<KycPhoneResponse> {
  return (await post<KycPhoneResponse>(`h/${token}/${op}`, { deviceKey: storedDeviceKey(token) ?? '' })) ?? { ok: false, error: 'generic' };
}

export async function phoneUpload(token: string, file: Blob, meta: { slot: number; side: string; name: string }): Promise<KycPhoneResponse> {
  try {
    const res = await fetch(`${kycApiBase()}/h/${token}/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
        'X-Kyc-Device': storedDeviceKey(token) ?? '',
        'X-Kyc-Slot': String(meta.slot),
        'X-Kyc-Side': meta.side,
        'X-Kyc-Name': encodeURIComponent(meta.name.slice(0, 80)),
      },
      body: file,
    });
    return ((await res.json().catch(() => null)) as KycPhoneResponse | null) ?? { ok: false, error: 'generic' };
  } catch {
    return { ok: false, error: 'generic' };
  }
}
