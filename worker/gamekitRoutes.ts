// Game Agents · API do agente de jogos para agentes de fora do vertaldev (MABUX, Picucho…) — docs/GAME-AGENTS.md.
//
//   POST /api/gamekit/<op>   op = capabilities | create | status | fix | check | qa | export | job | online_check
//   Authorization: Bearer <JWT da sessão Supabase do usuário do Vertal>   (o agente age COMO o usuário: créditos,
//   cotas e projetos são dele; nenhuma chave de serviço nova)
//   corpo JSON = os campos da op (ex.: {"brief":"…","lang":"pt","size":"tiny"}); "agent" = mabux | picucho | api (padrão api)
//
// O Worker só repassa para o creative-router ({tool:"gamekit"}) com o mesmo JWT; flag, allowlist, interruptor
// (VERTAL_VGK_KILL agent / agent_<id>), cotas e créditos ficam no servidor. Sem JWT → 401 aqui mesmo.
import { isAllowedOrigin } from './spotifyRoutes';

export const GAMEKIT_API_PREFIX = '/api/gamekit';
const OPS = new Set(['capabilities', 'create', 'status', 'fix', 'check', 'qa', 'export', 'job', 'online_check']);
const EXTERNAL_AGENTS = new Set(['api', 'mabux', 'picucho']);
const MAX_BODY = 2_000_000; // qa leva quadros (data URLs) do self-test

export interface GamekitEnv { SUPABASE_URL?: string; SUPABASE_PUBLISHABLE_KEY?: string }

function cors(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin');
  const h: Record<string, string> = { 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Max-Age': '600', Vary: 'Origin' };
  if (isAllowedOrigin(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}
const json = (request: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...cors(request) } });

export async function handleGamekit(request: Request, env: GamekitEnv, url: URL, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request) });
  if (request.method !== 'POST') return json(request, 405, { error: 'method_not_allowed' });
  const op = url.pathname.slice(GAMEKIT_API_PREFIX.length).replace(/^\/+|\/+$/g, '');
  if (!OPS.has(op)) return json(request, 404, { error: 'unknown_op' });
  const auth = request.headers.get('Authorization') ?? '';
  if (!/^Bearer\s+\S{20,}$/i.test(auth)) return json(request, 401, { error: 'unauthorized' });
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return json(request, 503, { error: 'not_configured' });
  const len = Number(request.headers.get('Content-Length') ?? 0);
  if (len > MAX_BODY) return json(request, 413, { error: 'too_large' });
  const text = await request.text();
  if (text.length > MAX_BODY) return json(request, 413, { error: 'too_large' });
  let body: Record<string, unknown> = {};
  if (text.trim()) {
    try { const b = JSON.parse(text); if (b && typeof b === 'object' && !Array.isArray(b)) body = b as Record<string, unknown>; else return json(request, 400, { error: 'invalid_json' }); } catch { return json(request, 400, { error: 'invalid_json' }); }
  }
  // agentes de dentro (chat/louca/squad) chamam o creative-router direto; por aqui só os de fora
  const agent = EXTERNAL_AGENTS.has(String(body.agent ?? '')) ? String(body.agent) : 'api';
  const r = await fetchImpl(`${env.SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/creative-router`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: auth, apikey: env.SUPABASE_PUBLISHABLE_KEY },
    body: JSON.stringify({ tool: 'gamekit', gamekit: { ...body, op, agent } }),
  });
  const out = await r.text();
  return new Response(out, { status: r.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...cors(request) } });
}
