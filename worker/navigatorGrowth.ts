// Crescer na internet (WEB_GROWTH) · rota interna do Navigator, SÓ LEITURA.
//   POST /api/navigator/internal/growth {userId, op:"x_search"|"x_profile", query?, handle?, tab?}
// O creative-router chama com x-navigator-token = NAVIGATOR_INTERNAL_TOKEN (servidor→servidor, sem JWT do usuário).
// Abre (ou reaproveita) o navegador do PRÓPRIO usuário com os cookies DELE, chama navd POST /growth (navd_growth.py:
// navega, lê os posts visíveis com as métricas públicas, sem IA, sem clicar em nada que escreva), salva os cookies e
// fecha o navegador que abriu. Deslogado/captcha/2FA → errorClass "login_required"/"challenge" (nunca digita senha/código).
// Desligada por padrão: sem NAVIGATOR_GROWTH=on responde 404. Mesmo padrão da rota de posts via navegador do PR #467.
import { createSandbox, E2BError, navd, setSandboxTimeout, waitNavd, type NavdTarget } from './e2bClient';
import { randomPassword, randomToken, EncKeyMissingError } from './navigatorCrypto';
import { NAVIGATOR_LIMITS, type NavigatorAuditKind } from '../supabase/functions/_shared/navigatorCore';
import { safeErrorMessage } from '../supabase/functions/_shared/logRedact.ts';
import type { NavigatorEnv } from './navigatorRoutes';

export const NAVIGATOR_GROWTH_ROUTE = 'internal/growth';

export interface GrowthInternalRequest {
  userId: string;
  op: 'x_search' | 'x_profile';
  query?: string;
  handle?: string;
  tab?: 'top' | 'live';
}

export function parseGrowthInternalBody(body: Record<string, unknown> | null): { ok: true; data: GrowthInternalRequest } | { ok: false; detail: string } {
  if (!body) return { ok: false, detail: 'body' };
  const userId = String(body.userId ?? '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) return { ok: false, detail: 'userId' };
  const op = body.op === 'x_search' ? 'x_search' : body.op === 'x_profile' ? 'x_profile' : null;
  if (!op) return { ok: false, detail: 'op' };
  if (op === 'x_search') {
    const query = typeof body.query === 'string' ? body.query.trim().replace(/\s+/g, ' ') : '';
    if (!query || query.length > 200) return { ok: false, detail: 'query' };
    return { ok: true, data: { userId, op, query, tab: body.tab === 'live' ? 'live' : 'top' } };
  }
  const handle = typeof body.handle === 'string' ? body.handle.trim().replace(/^@/, '') : '';
  if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) return { ok: false, detail: 'handle' };
  return { ok: true, data: { userId, op, handle } };
}

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;

/** Funções privadas do navigatorRoutes.ts, passadas aqui para não duplicar a gestão de sessões. */
export interface GrowthHelpers {
  activeSessionOf: (env: NavigatorEnv, userId: string) => Promise<Row | null>;
  secretsOf: (env: NavigatorEnv, row: Row) => Promise<{ token: string; viewPassword: string; controlPassword: string }>;
  sealSecrets: (env: NavigatorEnv, s: { token: string; viewPassword: string; controlPassword: string }) => Promise<Record<string, string>>;
  endSession: (env: NavigatorEnv, row: Row, reason: string) => Promise<void>;
  recordAudit: (env: NavigatorEnv, userId: string, sessionId: string | null, kind: NavigatorAuditKind, detail?: Record<string, unknown>) => Promise<void>;
  loadProfileCookies: (env: NavigatorEnv, userId: string) => Promise<unknown[]>;
  saveProfile: (env: NavigatorEnv, userId: string, target: NavdTarget) => Promise<number | null>;
  sessions: (env: NavigatorEnv) => { select: <T>(q: Record<string, string>) => Promise<T[]>; insert: (row: Record<string, unknown>) => Promise<unknown>; update: (q: Record<string, string>, patch: Record<string, unknown>) => Promise<unknown> };
  maxSessions: (env: NavigatorEnv) => number;
  navKey: (env: NavigatorEnv) => string | undefined;
  readBody: (request: Request) => Promise<Record<string, unknown> | null>;
}

function sameToken(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const plain = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });

async function growthSession(env: NavigatorEnv, h: GrowthHelpers, userId: string): Promise<{ ok: true; row: Row; token: string; created: boolean } | { ok: false; status: string }> {
  const existing = await h.activeSessionOf(env, userId);
  if (existing) {
    if (existing.status === 'starting') return { ok: false, status: 'busy' };
    const alive = Date.parse(existing.expires_at) > Date.now() && existing.sandbox_id && (await waitNavd(env, existing.sandbox_id, 4_000));
    if (alive) {
      await setSandboxTimeout(env, existing.sandbox_id, NAVIGATOR_LIMITS.idleTimeoutSeconds);
      return { ok: true, row: existing, token: (await h.secretsOf(env, existing)).token, created: false };
    }
    await h.endSession(env, existing, 'sandbox_gone');
  }
  const live = await h.sessions(env).select<{ id: string }>({ status: 'in.(starting,active)', expires_at: `gt.${new Date().toISOString()}`, select: 'id' });
  if (live.length >= h.maxSessions(env)) return { ok: false, status: 'capacity' };
  const secrets = { token: randomToken(), viewPassword: randomPassword(), controlPassword: randomPassword() };
  while (secrets.controlPassword === secrets.viewPassword) secrets.controlPassword = randomPassword();
  const id = crypto.randomUUID();
  const now = Date.now();
  const row: Row = {
    id, user_id: userId, sandbox_id: null, status: 'starting', secret_ciphertext: null, secret_iv: null, secret_tag: null,
    started_at: new Date(now).toISOString(), expires_at: new Date(now + 10 * 60_000).toISOString(), billed_minutes: 0, ended_at: null,
  };
  try {
    await h.sessions(env).insert({ ...row, ...(await h.sealSecrets(env, secrets)) });
  } catch {
    return { ok: false, status: 'busy' };
  }
  try {
    const sandbox = await createSandbox(env, { timeoutSeconds: NAVIGATOR_LIMITS.idleTimeoutSeconds, metadata: { app: 'vertal-navigator', session: id, purpose: 'web_growth' } });
    row.sandbox_id = sandbox.sandboxId;
    await h.sessions(env).update({ id: `eq.${id}` }, { sandbox_id: sandbox.sandboxId });
    if (!(await waitNavd(env, sandbox.sandboxId))) throw new E2BError('navd_not_ready');
    const init = await navd<{ ok?: boolean }>(env, { sandboxId: sandbox.sandboxId }, 'POST', '/init', {
      token: secrets.token, viewPassword: secrets.viewPassword, controlPassword: secrets.controlPassword, cookies: await h.loadProfileCookies(env, userId),
    }, 60_000);
    if (!init.data.ok) throw new E2BError('navd_init_failed');
    await h.sessions(env).update({ id: `eq.${id}` }, { status: 'active', last_activity_at: new Date().toISOString() });
    row.status = 'active';
    await h.recordAudit(env, userId, id, 'session_start', { source: 'web_growth' });
    return { ok: true, row, token: secrets.token, created: true };
  } catch (e) {
    console.warn('[navigator] growth: abrir falhou', safeErrorMessage(e));
    await h.endSession(env, row, 'start_failed');
    return { ok: false, status: 'sandbox_error' };
  }
}

export async function handleInternalGrowth(request: Request, env: NavigatorEnv & { NAVIGATOR_GROWTH?: string; NAVIGATOR_INTERNAL_TOKEN?: string }, h: GrowthHelpers): Promise<Response> {
  if (env.NAVIGATOR_GROWTH !== 'on') return plain({ ok: false, status: 'not_found' }, 404);
  const token = env.NAVIGATOR_INTERNAL_TOKEN ?? '';
  if (token.length < 16 || !sameToken(request.headers.get('x-navigator-token') ?? '', token)) return plain({ ok: false, status: 'unauthorized' }, 401);
  if (!env.E2B_API_KEY || !env.SUPABASE_SECRET_KEY || !h.navKey(env)) return plain({ ok: false, status: 'not_configured', errorClass: 'transient' }, 503);
  const parsed = parseGrowthInternalBody(await h.readBody(request));
  if (!parsed.ok) return plain({ ok: false, status: 'bad_request', errorClass: 'invalid', detail: parsed.detail }, 400);
  const q = parsed.data;
  try {
    const opened = await growthSession(env, h, q.userId);
    if (!opened.ok) return plain({ ok: false, status: opened.status, errorClass: 'transient' });
    const target: NavdTarget = { sandboxId: opened.row.sandbox_id, token: opened.token };
    let res: { status: number; data: Record<string, unknown> };
    try {
      res = await navd<Record<string, unknown>>(env, target, 'POST', '/growth', { op: q.op, query: q.query, handle: q.handle, tab: q.tab }, 90_000);
    } catch (e) {
      console.warn('[navigator] growth: navd sem resposta', safeErrorMessage(e));
      res = { status: 504, data: { ok: false, errorClass: 'transient', message: 'navd_timeout' } };
    }
    const d = res.data ?? {};
    let out: Record<string, unknown>;
    if (res.status === 409) out = { ok: false, errorClass: 'transient', status: 'busy', message: 'O navegador está ocupado com outra tarefa.' };
    else if (res.status === 501 || res.status === 404) out = { ok: false, errorClass: 'transient', status: 'template_outdated', message: 'O navegador ainda não tem a leitura do Crescer na internet (rebuild do template vertal-browser).' };
    else if (res.status === 400) out = { ok: false, errorClass: 'invalid', message: String(d.error ?? 'bad_request') };
    else out = {
      ok: d.ok === true,
      items: Array.isArray(d.items) ? (d.items as unknown[]).slice(0, 60) : [],
      profile: d.profile && typeof d.profile === 'object' ? d.profile : null,
      errorClass: typeof d.errorClass === 'string' ? d.errorClass : undefined,
      message: typeof d.message === 'string' ? d.message.slice(0, 300) : undefined,
    };
    await h.saveProfile(env, q.userId, target);
    if (opened.created) {
      await navd(env, target, 'POST', '/stop', {}, 12_000).catch(() => undefined);
      await h.endSession(env, opened.row, 'growth_done');
    }
    await h.recordAudit(env, q.userId, opened.row.id, 'auto_action', { source: 'web_growth', op: q.op, ok: out.ok, items: Array.isArray(out.items) ? out.items.length : 0, errorClass: out.errorClass ?? undefined });
    return plain(out);
  } catch (e) {
    if (e instanceof EncKeyMissingError) return plain({ ok: false, status: 'not_configured', errorClass: 'transient' }, 503);
    console.error('[navigator] growth: erro', safeErrorMessage(e));
    return plain({ ok: false, status: 'error', errorClass: 'transient' }, 502);
  }
}
