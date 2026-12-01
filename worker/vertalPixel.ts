// vertal.js (pixel do Vertal DePIN) no vertal.dev — só o site do Vertal Dev e a UI do builder.
// Os apps que os clientes geram/publicam (/app/:projectId, /embed, domínios próprios) NUNCA recebem o pixel.
//
// DESLIGADO por padrão. Liga só com as três variáveis do Worker (wrangler vars / painel da Cloudflare):
//   VERTAL_PIXEL_ENABLED=true
//   VERTAL_JS_SRC=https://<gateway>/sdk/v1/vertal.js
//   VERTAL_PIXEL_LEGAL_BASIS=<decisão LGPD do dono, ex.: legitimate_interest>
// GET /api/vertal-pixel/config devolve só { on, src, appId } (nada secreto).
// Caminho primário (padrão): src = https://<host>/vt/sdk/v1/vertal.js, servido pelo proxy /vt/* (worker/vertalProxy.ts)
// a partir da origem do VERTAL_JS_SRC. VERTAL_FIRST_PARTY=false volta a usar o domínio do gateway.

export const VERTAL_PIXEL_CONFIG_PATH = '/api/vertal-pixel/config';

export interface VertalPixelEnv {
  VERTAL_PIXEL_ENABLED?: string;
  VERTAL_JS_SRC?: string;
  VERTAL_PIXEL_LEGAL_BASIS?: string;
  VERTAL_APP_ID?: string;
  VERTAL_FIRST_PARTY?: string;
}

/** Origem do gateway (proxy /vt/*), tirada do VERTAL_JS_SRC. */
export function vertalGatewayOrigin(env: VertalPixelEnv): string {
  try {
    const u = new URL((env.VERTAL_JS_SRC || '').trim());
    return u.protocol === 'https:' ? u.origin : '';
  } catch {
    return '';
  }
}

const APP_ID = /^[a-z0-9][a-z0-9._-]{1,63}$/;

export function vertalPixelConfig(env: VertalPixelEnv): { on: boolean; src: string; appId: string } {
  const appId = (env.VERTAL_APP_ID || 'vertal-dev').trim();
  const src = (env.VERTAL_JS_SRC || '').trim();
  let https = false;
  try {
    https = new URL(src).protocol === 'https:';
  } catch {
    https = false;
  }
  const on = env.VERTAL_PIXEL_ENABLED === 'true' && !!(env.VERTAL_PIXEL_LEGAL_BASIS || '').trim() && https && APP_ID.test(appId);
  return on ? { on, src, appId } : { on: false, src: '', appId: '' };
}

export function handleVertalPixelConfig(env: VertalPixelEnv, url?: URL): Response {
  const cfg = vertalPixelConfig(env);
  const gw = vertalGatewayOrigin(env);
  if (cfg.on && url && env.VERTAL_FIRST_PARTY !== 'false' && gw && cfg.src.startsWith(`${gw}/sdk/v1/`)) {
    cfg.src = `${url.origin}/vt${cfg.src.slice(gw.length)}`;
  }
  return new Response(JSON.stringify(cfg), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300', 'X-Robots-Tag': 'noindex' },
  });
}
