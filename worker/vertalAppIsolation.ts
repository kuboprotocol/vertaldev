// Vertal Apps · isolamento dos apps publicados em /app/<id> (docs/VERTAL-APP-ISOLATION.md).
//
// A correção principal é no navegador (src/pages/PublicAppPage.tsx + src/lib/vertalApps/isolation.ts:
// iframe srcdoc SEM allow-same-origin). Aqui fica só o reforço por header, que vale para TODO visitante de
// /app/<id> (o Worker não sabe quem está logado), por isso tem chave própria e começa DESLIGADO:
//
//   VERTAL_APP_ISOLATION_CSP = "true"  →  /app/<id> e /app/<id>/<slug> recebem
//     Content-Security-Policy: <frame-ancestors do site>; object-src 'none'; base-uri 'self' https:; upgrade-insecure-requests
//
// O iframe srcdoc herda esta CSP da página, então ela também vale dentro do app. As regras escolhidas não mudam
// apps normais: sem plugins (<object>/<embed>), <base> só https, http:// vira https:// (http misto já é bloqueado).
import { FRAME_ANCESTORS } from './embedPolicy';

export interface VertalAppIsolationEnv {
  /** "true" liga a CSP reforçada em /app/<id>. Vazio/ausente = desligado (padrão; a página fica como antes). */
  VERTAL_APP_ISOLATION_CSP?: string;
}

export const PUBLIC_APP_CSP = `${FRAME_ANCESTORS}; object-src 'none'; base-uri 'self' https:; upgrade-insecure-requests`;

const PUBLIC_APP_PATH = /^\/app\/[0-9a-fA-F-]{36}(\/[^/]*)?\/?$/;

/** /app/<uuid> e /app/<uuid>/<slug>. Nunca /apps/... (Vertal Apps instalável), nem /app sozinho. */
export function isPublicAppPath(pathname: string): boolean {
  return PUBLIC_APP_PATH.test(pathname);
}

export function vertalAppIsolationCspEnabled(env: VertalAppIsolationEnv): boolean {
  return /^(1|true|yes|on|sim)$/i.test(String(env.VERTAL_APP_ISOLATION_CSP ?? '').trim());
}
