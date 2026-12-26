// KYC no celular — rotas do Worker (docs/VERTAL-KYC-CELULAR.md).
//
// Dono (JWT do Supabase, chamadas do Vertal Chat / Vibe Code):
//   POST /api/kyc/access  {}                         → {enabled} (flag VERTAL_KYC_HANDOFF_* via creative-router)
//   POST /api/kyc/watch   {sessionId, lang?}         → arma o navd (só quem tem a flag) e devolve a passagem pendente:
//                                                       QR/link curto assinado, uso único, ~10 min, preso à sessão
//   POST /api/kyc/cancel  {handoffId}                → cancela; o agente para com status claro
// Celular (sem login; o token do link é a credencial, e só o 1º aparelho que abre vale):
//   POST /api/kyc/h/<token>/open    {deviceKey?}     → o que fazer (link oficial do fornecedor, campos de arquivo)
//   POST /api/kyc/h/<token>/upload  corpo = arquivo  → confere tipo/tamanho e coloca no <input type=file> da página
//                                                       (cabeçalhos X-Kyc-Device, X-Kyc-Slot, X-Kyc-Name, X-Kyc-Side)
//   POST /api/kyc/h/<token>/done    {deviceKey}      → "terminei no celular": o agente continua
//   POST /api/kyc/h/<token>/cancel  {deviceKey}      → cancela pelo celular
//
// Nunca injeta/emula câmera no navegador remoto. O arquivo NÃO é guardado no banco: chega do celular e vai
// na mesma requisição (em memória) para o navd. O registro da passagem (só metadados) fica cifrado
// (AES-GCM, NAVIGATOR_ENC_KEY/CONNECTOR_ENC_KEY) em ai_gateway_cache (service role, RLS sem acesso público),
// com validade de 30 min; nunca vai para log. Flag desligada → todas as rotas do dono respondem 404 e nada
// é armado no navd.
import { createRateLimiter } from '../supabase/functions/_shared/browserForm';
import {
  KYC_LIMITS, allSlotsFilled, acceptsMime, deviceHash, rearmHandoff, wantsPhotoOnly, detectKycStep, isEnded, isHandoffId, isKycLang, isKycSide, kycLang, navdAnswerFor,
  newDeviceKey, newHandoffId, newHandoffRecord, ownerView, phoneView, signHandoffToken, transitionHandoff, validateKycFile,
  uploadSlotsFrom, verifyHandoffToken, withExpiry, type KycDetection, type KycHandoffRecord, type KycProbe, type KycStepKind,
} from '../supabase/functions/_shared/kycHandoff.ts';
import { safeErrorMessage } from '../supabase/functions/_shared/logRedact.ts';
import { E2BError, navd, type NavdTarget } from './e2bClient';
import { decryptWithConnectorKey, encryptWithConnectorKey, EncKeyMissingError } from './navigatorCrypto';
import type { NavigatorEnv } from './navigatorRoutes';
import { isAllowedOrigin } from './spotifyRoutes';
import { getUserId, table } from './supabaseRest';

export const KYC_API_PREFIX = '/api/kyc';
/** Página do celular (SPA). O Worker libera a câmera (Permissions-Policy) só neste caminho. */
export const KYC_PHONE_PATH = '/k/';

export interface KycEnv extends NavigatorEnv {
  APP_ORIGIN?: string;
}

const accessLimiter = createRateLimiter(600, 10 * 60_000);
const watchLimiter = createRateLimiter(400, 10 * 60_000);
const phoneLimiter = createRateLimiter(60, 10 * 60_000);
const uploadLimiter = createRateLimiter(12, 10 * 60_000);

const accessCache = new Map<string, { ok: boolean; exp: number }>();
const armed = new Map<string, number>();

function cors(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin');
  const h: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, content-type, x-kyc-device, x-kyc-slot, x-kyc-name, x-kyc-side',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
  if (isAllowedOrigin(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

function json(request: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(request), 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' },
  });
}

const fail = (request: Request, error: string, status = 400, extra: Record<string, unknown> = {}) => json(request, { ok: false, error, ...extra }, status);

const encKey = (env: KycEnv): string | undefined => env.NAVIGATOR_ENC_KEY || env.CONNECTOR_ENC_KEY;
const appOrigin = (env: KycEnv) => (env.APP_ORIGIN || 'https://vertal.dev').replace(/\/+$/, '');

// ─── Flag (lida pela edge function, que tem o VERTAL_GPU_CONFIG) ──────────
export async function kycAccess(env: KycEnv, authorization: string | null, userId: string, now = Date.now()): Promise<boolean> {
  const hit = accessCache.get(userId);
  if (hit && hit.exp > now) return hit.ok;
  let ok = false;
  try {
    const res = await fetch(`${String(env.SUPABASE_URL ?? '').replace(/\/+$/, '')}/functions/v1/creative-router`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authorization ?? '', apikey: env.SUPABASE_PUBLISHABLE_KEY ?? '' },
      body: JSON.stringify({ tool: 'kyc_access' }),
      signal: AbortSignal.timeout(8_000),
    });
    const data = (await res.json().catch(() => null)) as { enabled?: unknown } | null;
    ok = res.status === 200 && data?.enabled === true;
  } catch {
    ok = false;
  }
  accessCache.set(userId, { ok, exp: now + 60_000 });
  if (accessCache.size > 2_000) accessCache.delete(accessCache.keys().next().value as string);
  return ok;
}

// ─── Registro cifrado (ai_gateway_cache, só service role) ─────────────────
const cache = (env: KycEnv) => table(env, 'ai_gateway_cache');
const recKey = (id: string) => `kyc:h:${id}`;
const reqKey = (sessionId: string, requestId: string) => `kyc:r:${sessionId}:${requestId}`;
const lastKey = (sessionId: string) => `kyc:s:${sessionId}`;

async function putRaw(env: KycEnv, key: string, value: string, expiresAt: number): Promise<void> {
  const sealed = await encryptWithConnectorKey(encKey(env), value);
  await cache(env).upsert({ key, content: JSON.stringify(sealed), task_kind: 'kyc_handoff', model: '-', expires_at: new Date(expiresAt).toISOString() }, 'key');
}

async function getRaw(env: KycEnv, key: string): Promise<string | null> {
  const rows = await cache(env).select<{ content: string }>({ key: `eq.${key}`, expires_at: `gt.${new Date().toISOString()}`, select: 'content', limit: '1' });
  if (!rows[0]) return null;
  try {
    return await decryptWithConnectorKey(encKey(env), JSON.parse(rows[0].content));
  } catch {
    return null;
  }
}

async function saveRecord(env: KycEnv, rec: KycHandoffRecord): Promise<void> {
  const exp = rec.createdAt + KYC_LIMITS.recordTtlMs;
  await putRaw(env, recKey(rec.id), JSON.stringify(rec), exp);
  await putRaw(env, reqKey(rec.sessionId, rec.requestId), rec.id, exp);
  await putRaw(env, lastKey(rec.sessionId), rec.id, exp);
}

async function loadRecord(env: KycEnv, id: string): Promise<KycHandoffRecord | null> {
  const raw = await getRaw(env, recKey(id));
  if (!raw) return null;
  try {
    const rec = JSON.parse(raw) as KycHandoffRecord;
    return rec && rec.v === 1 && rec.id === id ? rec : null;
  } catch {
    return null;
  }
}

/** Apaga registros vencidos (o próprio ai_gateway_cache não tem limpeza). Nunca derruba a rota. */
async function sweep(env: KycEnv): Promise<void> {
  await cache(env).delete({ key: 'like.kyc:*', expires_at: `lt.${new Date().toISOString()}` }).catch(() => undefined);
}

// ─── Sessão do Navigator (mesma tabela e mesma cifra das rotas do Navigator) ─
interface SessionRow { id: string; user_id: string; sandbox_id: string | null; status: string; expires_at: string; secret_ciphertext: string | null; secret_iv: string | null; secret_tag: string | null }

async function sessionTarget(env: KycEnv, userId: string, sessionId: string): Promise<NavdTarget | null> {
  const rows = await table(env, 'navigator_sessions').select<SessionRow>({ id: `eq.${sessionId}`, user_id: `eq.${userId}`, limit: '1' });
  const row = rows[0];
  if (!row || row.status === 'ended' || !row.sandbox_id || Date.parse(row.expires_at) <= Date.now()) return null;
  if (!row.secret_ciphertext || !row.secret_iv || !row.secret_tag) return null;
  const s = JSON.parse(await decryptWithConnectorKey(encKey(env), { ciphertext: row.secret_ciphertext, iv: row.secret_iv, tag: row.secret_tag })) as { token: string };
  return { sandboxId: row.sandbox_id, token: s.token };
}

/** Responde o pedido pausado no navd (o agente continua ou para). Idempotente: "not_pending" é ignorado. */
async function answerNavd(env: KycEnv, rec: KycHandoffRecord): Promise<void> {
  const value = navdAnswerFor(rec);
  if (!value) return;
  const target = await sessionTarget(env, rec.userId, rec.sessionId).catch(() => null);
  if (!target) return;
  await navd(env, target, 'POST', '/input', { id: rec.requestId, kind: 'kyc', value }, 10_000).catch(() => undefined);
}

// ─── Entrada ──────────────────────────────────────────────────────────────
export async function handleKyc(request: Request, env: KycEnv, url: URL): Promise<Response> {
  const route = url.pathname.slice(KYC_API_PREFIX.length).replace(/^\/+|\/+$/g, '');
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request) });
  if (request.method !== 'POST') return fail(request, 'method', 405);
  if (!env.SUPABASE_SECRET_KEY || !encKey(env)) return fail(request, 'not_configured', 503);
  try {
    const phone = /^h\/([A-Za-z0-9_-]{32})\/(open|upload|done|cancel)$/.exec(route);
    if (phone) return await phoneRoute(request, env, phone[1], phone[2] as 'open' | 'upload' | 'done' | 'cancel');
    if (!['access', 'watch', 'cancel'].includes(route)) return fail(request, 'not_found', 404);
    const authorization = request.headers.get('Authorization');
    const userId = await getUserId(env, authorization);
    if (!userId) return fail(request, 'unauthorized', 401);
    if (!accessLimiter.take(userId)) return fail(request, 'rate_limited', 429);
    // Flag desligada (ou fora da allowlist): 404, como se a rota não existisse.
    if (!(await kycAccess(env, authorization, userId))) return fail(request, 'not_found', 404);
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') return fail(request, 'bad_request');
    if (route === 'access') return json(request, { ok: true, enabled: true });
    if (route === 'watch') return await watchRoute(request, env, userId, body);
    return await cancelRoute(request, env, userId, body);
  } catch (e) {
    if (e instanceof EncKeyMissingError) return fail(request, 'not_configured', 503);
    if (e instanceof E2BError) return fail(request, 'sandbox_error', 502);
    console.error('kyc: erro', route.startsWith('h/') ? 'phone' : route, safeErrorMessage(e));
    return fail(request, 'error', 500);
  }
}

const SESSION_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_RE = /^[a-f0-9]{16}$/;

interface RawKycPending { id?: unknown; kind?: unknown; kycKind?: unknown; probe?: unknown; liveCameraOnly?: unknown }

/** Detecção para o pedido do navd: a sonda decide; se o agente pediu sem sinal forte, vale o tipo que ele disse. */
export function detectionForPending(p: RawKycPending): KycDetection {
  const probe = (p.probe && typeof p.probe === 'object' ? p.probe : {}) as KycProbe;
  const det = detectKycStep(probe);
  if (det.detected) return det;
  const kind = (['liveness', 'selfie', 'document', 'identity'] as KycStepKind[]).find((k) => k === p.kycKind) ?? 'identity';
  const slots = kind === 'liveness' ? [] : uploadSlotsFrom(probe);
  return { detected: true, kind, vendor: null, vendorPhoneUrl: null, uploadSlots: slots, liveCameraOnly: slots.length === 0, reasons: ['agent_request'] };
}

async function watchRoute(request: Request, env: KycEnv, userId: string, body: Record<string, unknown>): Promise<Response> {
  const sessionId = typeof body.sessionId === 'string' && SESSION_RE.test(body.sessionId) ? body.sessionId : null;
  if (!sessionId) return fail(request, 'bad_request');
  if (!watchLimiter.take(userId)) return fail(request, 'rate_limited', 429);
  const lang = isKycLang(body.lang) ? body.lang : kycLang(typeof body.lang === 'string' ? body.lang : null);
  const target = await sessionTarget(env, userId, sessionId);
  if (!target) return json(request, { ok: true, supported: false, reason: 'no_session' });

  // Arma o navd (por isolate; repetir é barato e idempotente). Template antigo → sem KYC.
  const armKey = `${sessionId}:${target.sandboxId}`;
  // O arm vence sozinho no navd em 6 min (rollback seguro): renovamos a cada 2 min enquanto o cartão está aberto.
  if (!armed.has(armKey) || Date.now() - (armed.get(armKey) ?? 0) > 2 * 60_000) {
    const res = await navd<{ ok?: boolean; armed?: boolean }>(env, target, 'POST', '/kyc/arm', { enabled: true }, 8_000).catch(() => null);
    if (!res || res.status === 404 || res.data.armed !== true) return json(request, { ok: true, supported: false, reason: 'template' });
    armed.set(armKey, Date.now());
    if (armed.size > 2_000) armed.delete(armed.keys().next().value as string);
  }

  const pend = await navd<{ ok?: boolean; pending?: RawKycPending[] }>(env, target, 'GET', '/pending', undefined, 8_000);
  const p = (pend.data.pending ?? []).find((x) => x?.kind === 'kyc' && typeof x.id === 'string' && REQUEST_RE.test(x.id));
  const now = Date.now();
  let rec: KycHandoffRecord | null = null;
  if (p) {
    const known = await getRaw(env, reqKey(sessionId, String(p.id)));
    rec = known && isHandoffId(known) ? await loadRecord(env, known) : null;
    if (!rec) {
      await sweep(env);
      const det = detectionForPending(p);
      const probe = (p.probe && typeof p.probe === 'object' ? p.probe : {}) as KycProbe;
      rec = newHandoffRecord({ id: newHandoffId(), userId, sessionId, requestId: String(p.id), detection: det, pageUrl: probe.url ?? null, lang, now });
      await saveRecord(env, rec);
      rearmChecked.set(rec.id, now); // acabou de ler a página: a 1ª conferência de "página mudou" fica para daqui a ~10 s
    }
  } else {
    // Sem pedido pendente: devolve a última passagem desta sessão (para o cartão mostrar como terminou).
    const lastId = await getRaw(env, lastKey(sessionId));
    rec = lastId && isHandoffId(lastId) ? await loadRecord(env, lastId) : null;
    // O navd não espera mais esta passagem (a tarefa parou, venceu ou o cartão foi solto) e ela ainda está
    // aberta: termina aqui, para o cartão e a página do celular não ficarem "esperando" (bug do teste real 05/12).
    if (rec && rec.userId === userId) rec = await closeIfOrphan(env, rec, Date.now());
  }
  if (!rec || rec.userId !== userId) return json(request, { ok: true, supported: true, handoff: null });
  if (p) rec = await maybeRearm(env, target, rec, now);
  const fresh = withExpiry(rec, now);
  if (fresh.status !== rec.status) await saveRecord(env, fresh);
  const ended = isEnded(fresh.status);
  // Passagem terminou mas o navd ainda espera (ex.: resposta perdida): responde de novo (idempotente).
  if (p && ended) await answerNavd(env, fresh);
  const token = ended ? null : await signHandoffToken(encKey(env)!, fresh.id);
  return json(request, {
    ok: true, supported: true, pending: !!p,
    handoff: ownerView(fresh, now),
    ...(token ? { link: `${appOrigin(env)}${KYC_PHONE_PATH}${token}` } : {}),
  });
}

/** Passagem ainda aberta sem pedido pendente no navd → "cancelled/run_stopped" (idempotente). */
export async function closeIfOrphan(env: KycEnv, rec: KycHandoffRecord, now: number): Promise<KycHandoffRecord> {
  const fresh = withExpiry(rec, now);
  if (isEnded(fresh.status)) return fresh;
  // Margem curta: o registro nasce ao ver o pedido; o pedido some só depois da resposta.
  if (now - fresh.createdAt < 5_000) return fresh;
  const t = transitionHandoff(fresh, { type: 'close', reason: 'run_stopped' }, now);
  if (!t.ok) return fresh;
  await saveRecord(env, t.record);
  return t.record;
}

async function cancelRoute(request: Request, env: KycEnv, userId: string, body: Record<string, unknown>): Promise<Response> {
  if (!isHandoffId(body.handoffId)) return fail(request, 'bad_request');
  const rec = await loadRecord(env, body.handoffId);
  if (!rec || rec.userId !== userId) return fail(request, 'not_found', 404);
  const t = transitionHandoff(rec, { type: 'cancel', by: 'owner' }, Date.now());
  if (!t.ok) return json(request, { ok: true, handoff: ownerView(withExpiry(rec, Date.now()), Date.now()) });
  await saveRecord(env, t.record);
  await answerNavd(env, t.record);
  return json(request, { ok: true, handoff: ownerView(t.record, Date.now()) });
}

// ─── Celular ──────────────────────────────────────────────────────────────
const DEVICE_RE = /^[A-Za-z0-9_-]{32}$/;

async function phoneRoute(request: Request, env: KycEnv, token: string, op: 'open' | 'upload' | 'done' | 'cancel'): Promise<Response> {
  const key = encKey(env)!;
  const id = await verifyHandoffToken(key, token);
  if (!id) return fail(request, 'invalid_link', 404);
  if (!phoneLimiter.take(id)) return fail(request, 'rate_limited', 429);
  const rec0 = await loadRecord(env, id);
  if (!rec0) return fail(request, 'expired', 410);
  const now = Date.now();
  const rec = withExpiry(rec0, now);
  if (rec.status !== rec0.status) {
    await saveRecord(env, rec);
    await answerNavd(env, rec);
  }
  if (isEnded(rec.status)) return json(request, { ok: false, error: rec.status === 'expired' ? 'expired' : 'ended', view: phoneView(rec, now) }, 410);

  if (op === 'upload') return await phoneUpload(request, env, rec);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const given = typeof body.deviceKey === 'string' && DEVICE_RE.test(body.deviceKey) ? body.deviceKey : null;
  if (op === 'open') {
    const deviceKey = given ?? newDeviceKey();
    const t = transitionHandoff(rec, { type: 'open', deviceHash: await deviceHash(key, id, deviceKey) }, now);
    // lang: a página do celular mostra o erro no idioma da conversa (gravado com a passagem), não no do aparelho.
    if (!t.ok) return fail(request, t.error, t.error === 'used_elsewhere' ? 409 : 410, { lang: rec.lang });
    if (t.record.status !== rec.status || t.record.deviceHash !== rec.deviceHash) await saveRecord(env, t.record);
    return json(request, { ok: true, ...(given ? {} : { deviceKey }), view: phoneView(t.record, now) });
  }
  if (!given) return fail(request, 'used_elsewhere', 409, { lang: rec.lang });
  const dh = await deviceHash(key, id, given);
  if (rec.deviceHash !== dh) return fail(request, 'used_elsewhere', 409, { lang: rec.lang });
  const t = transitionHandoff(rec, op === 'done' ? { type: 'phone_done', deviceHash: dh } : { type: 'cancel', by: 'phone' }, now);
  if (!t.ok) return fail(request, t.error, t.error === 'used_elsewhere' ? 409 : 410, { lang: rec.lang });
  await saveRecord(env, t.record);
  await answerNavd(env, t.record);
  return json(request, { ok: true, view: phoneView(t.record, now) });
}

function b64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function phoneUpload(request: Request, env: KycEnv, rec: KycHandoffRecord): Promise<Response> {
  const key = encKey(env)!;
  const device = request.headers.get('X-Kyc-Device') ?? '';
  if (!DEVICE_RE.test(device)) return fail(request, 'used_elsewhere', 409);
  if (!uploadLimiter.take(rec.id)) return fail(request, 'rate_limited', 429);
  const slot = Number(request.headers.get('X-Kyc-Slot'));
  const side = request.headers.get('X-Kyc-Side');
  const dh = await deviceHash(key, rec.id, device);
  const now = Date.now();
  const gate = transitionHandoff(rec, { type: 'upload', deviceHash: dh, slot: Number.isInteger(slot) ? slot : -1 }, now);
  if (!gate.ok) return fail(request, gate.error, gate.error === 'used_elsewhere' ? 409 : 400);
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (declared > KYC_LIMITS.maxFileBytes) return fail(request, 'too_large', 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  let rawName = '';
  try {
    rawName = decodeURIComponent(request.headers.get('X-Kyc-Name') ?? '');
  } catch {
    rawName = '';
  }
  const check = validateKycFile({ name: rawName, mime: request.headers.get('Content-Type'), bytes });
  if (!check.ok) return fail(request, check.error, check.error === 'too_large' ? 413 : 415);
  // Campo que só aceita foto (ex.: X): PDF não vai — o celular converte a 1ª página em JPEG ou a pessoa manda uma foto.
  const slotInfo = rec.uploadSlots.find((s) => s.slot === slot);
  if (check.mime === 'application/pdf' && slotInfo && wantsPhotoOnly(slotInfo.accept)) return fail(request, 'needs_photo', 415);

  const target = await sessionTarget(env, rec.userId, rec.sessionId);
  if (!target) return fail(request, 'session_ended', 410);
  // Em pedaços, abaixo do limite de corpo do navd; o arquivo só passa pela memória do Worker.
  const begin = await navd<{ ok?: boolean; uploadId?: string; error?: string }>(env, target, 'POST', '/kyc/file', {
    op: 'begin', requestId: rec.requestId, mime: check.mime, size: bytes.length, slot, name: check.name,
  }, 10_000);
  if (!begin.data.ok || !begin.data.uploadId) return fail(request, begin.data.error === 'live_camera_only' ? 'live_camera_only' : 'no_file_input', 409);
  const all = b64(bytes);
  for (let i = 0; i < all.length; i += KYC_LIMITS.navdChunkChars) {
    const r = await navd<{ ok?: boolean }>(env, target, 'POST', '/kyc/file', { op: 'chunk', uploadId: begin.data.uploadId, data: all.slice(i, i + KYC_LIMITS.navdChunkChars) }, 20_000);
    if (!r.data.ok) return fail(request, 'generic', 502);
  }
  const commit = await navd<{ ok?: boolean; error?: string }>(env, target, 'POST', '/kyc/file', { op: 'commit', uploadId: begin.data.uploadId }, 20_000);
  if (!commit.data.ok && commit.data.error === 'needs_photo') return fail(request, 'needs_photo', 415);
  if (!commit.data.ok && commit.data.error === 'no_file_input') {
    // A página mudou depois do link: o mesmo link passa a valer para o campo da página nova (nada de link morto).
    const re = await rearmFromPage(env, target, rec);
    if (re) return fail(request, 'page_changed', 409, { view: phoneView(re, Date.now()), lang: re.lang, mimeFits: re.uploadSlots.filter((s) => acceptsMime(s.accept, check.mime)).map((s) => s.slot) });
    return fail(request, 'no_file_input', 409);
  }
  if (!commit.data.ok) return fail(request, 'generic', 409);

  const applied = transitionHandoff(rec, { type: 'applied', file: { name: check.name, mime: check.mime, size: bytes.length, slot, side: isKycSide(side) ? side : 'any' } }, Date.now());
  if (!applied.ok) return fail(request, applied.error, 409);
  let next = applied.record;
  // Todos os campos da etapa preenchidos: o agente continua sozinho (o envio do formulário ainda passa pela aprovação).
  if (allSlotsFilled(next)) next = { ...next, status: 'done', reason: 'files_applied', updatedAt: Date.now() };
  await saveRecord(env, next);
  if (next.status === 'done') await answerNavd(env, next);
  return json(request, { ok: true, view: phoneView(next, Date.now()) });
}

/** Lê a página atual no navd e, se ela tem campo de arquivo novo, re-arma a passagem (mesmo link). */
async function rearmFromPage(env: KycEnv, target: NavdTarget, rec: KycHandoffRecord): Promise<KycHandoffRecord | null> {
  const res = await navd<{ ok?: boolean; probe?: KycProbe }>(env, target, 'GET', '/kyc/probe', undefined, 8_000).catch(() => null);
  if (!res?.data.ok || !res.data.probe) return null;
  const next = rearmHandoff(rec, res.data.probe, Date.now());
  if (!next) return null;
  await saveRecord(env, next);
  return next;
}

const rearmChecked = new Map<string, number>();
/** Enquanto o cartão está aberto, confere a página a cada ~10 s: se o site mudou de página, o mesmo link segue valendo. */
export async function maybeRearm(env: KycEnv, target: NavdTarget, rec: KycHandoffRecord, now = Date.now()): Promise<KycHandoffRecord> {
  if (isEnded(rec.status) || now - (rearmChecked.get(rec.id) ?? 0) < 10_000) return rec;
  rearmChecked.set(rec.id, now);
  if (rearmChecked.size > 2_000) rearmChecked.delete(rearmChecked.keys().next().value as string);
  return (await rearmFromPage(env, target, rec)) ?? rec;
}

export const __test = { detectionForPending, accessCache, armed, rearmFromPage, rearmChecked };
