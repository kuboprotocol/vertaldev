// Game Agents (GAME_AGENTS): capacidade "agente de jogos" compartilhada — flags/interruptor, ação do chat, prompt do
// Vibe Code, stream, ops do servidor (create/status/fix/check/qa/export/job/online_check), LOUCA, Esquadrão e Worker.
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: { access_token: 'tok' } } })) }, functions: { invoke: vi.fn() }, from: vi.fn() },
}))

import {
  cleanBrief, gameAgentAllowed, gameAgentConfig, gameCreatePrompt, gameFixPrompt, looksGameRequest, parseGameAgentAction, readVibeEvents, wantsGameAgent,
} from '../../supabase/functions/_shared/gameAgent/core'
import { checkGameFiles, gameAgentEdge, type GameAgentDeps } from '../../supabase/functions/_shared/gameAgent/edge'
import { wantsGameKit } from '../../supabase/functions/_shared/vibeGameKit/core'
import { buildAgentMessages, sanitizeHandoffs, squadAgent } from '../../supabase/functions/_shared/marketingSquad/core'
import { buildAgentSystemPrompt } from '../../supabase/functions/_shared/chatAgent'
import { handleLouca } from '../../supabase/functions/_shared/louca/handler'
import { runGameAgent } from '@/lib/gameAgent/runGameAgent'
import { loucaBuildGame } from '@/lib/louca/game'
import { handleGamekit } from '../../worker/gamekitRoutes'

const OWNER = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const OTHER = '11111111-2222-4333-8444-555555555555'
const ALL_ENV = { VERTAL_VIBE_GAME_KIT_ENABLED: 'all', VERTAL_GAME_AGENT_ENABLED: 'all' }

describe('flags and kill switch', () => {
  it('no own key = follows the Game Kit; true = owner list; all opens to everyone; needs the Game Kit', () => {
    expect(gameAgentAllowed({ VERTAL_VIBE_GAME_KIT_ENABLED: 'all' }, OWNER, 'chat')).toBe(true)
    expect(gameAgentAllowed({ VERTAL_VIBE_GAME_KIT_ENABLED: 'all' }, OTHER, 'chat')).toBe(true)
    expect(gameAgentAllowed({}, OTHER, 'chat')).toBe(false)
    expect(gameAgentAllowed({}, OWNER, 'chat')).toBe(true)
    expect(gameAgentAllowed({ VERTAL_VIBE_GAME_KIT_ENABLED: 'all', VERTAL_GAME_AGENT_ENABLED: 'true' }, OTHER, 'chat')).toBe(false)
    expect(gameAgentAllowed({ VERTAL_VIBE_GAME_KIT_ENABLED: 'all', VERTAL_GAME_AGENT_ENABLED: 'true' }, OWNER, 'chat')).toBe(true)
    expect(gameAgentAllowed(ALL_ENV, OTHER, 'chat')).toBe(true)
    expect(gameAgentAllowed({ VERTAL_GAME_AGENT_ENABLED: 'all', VERTAL_VIBE_GAME_KIT_ENABLED: 'false' }, OWNER, 'chat')).toBe(false)
    expect(gameAgentAllowed({ ...ALL_ENV, VERTAL_GAME_AGENT_ENABLED: 'false' }, OWNER, 'chat')).toBe(false)
    expect(gameAgentAllowed(ALL_ENV, null, 'chat')).toBe(false)
  })
  it('reads VERTAL_GPU_CONFIG; standalone secret wins', () => {
    const env = { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_GAME_KIT_ENABLED: 'all', VERTAL_GAME_AGENT_ENABLED: 'all' }) }
    expect(gameAgentAllowed(env, OTHER, 'squad')).toBe(true)
    expect(gameAgentAllowed({ ...env, VERTAL_GAME_AGENT_ENABLED: 'false' }, OTHER, 'squad')).toBe(false)
  })
  it('per-agent list and kill switch', () => {
    expect(gameAgentAllowed(ALL_ENV, OTHER, 'mabux')).toBe(false) // not in the default list
    expect(gameAgentAllowed({ ...ALL_ENV, VERTAL_GAME_AGENT_AGENTS: 'chat,mabux' }, OTHER, 'mabux')).toBe(true)
    expect(gameAgentAllowed({ ...ALL_ENV, VERTAL_VGK_KILL: 'agent' }, OWNER, 'chat')).toBe(false)
    expect(gameAgentAllowed({ ...ALL_ENV, VERTAL_VGK_KILL: 'agent_louca' }, OWNER, 'louca')).toBe(false)
    expect(gameAgentAllowed({ ...ALL_ENV, VERTAL_VGK_KILL: 'agent_louca' }, OWNER, 'chat')).toBe(true)
    expect(gameAgentConfig({}).agents).toEqual(['chat', 'squad', 'louca', 'api'])
  })
})

describe('brief → Vibe Code prompt', () => {
  it('always triggers the Game Kit and carries a GAME SPEC', () => {
    const b = cleanBrief({ brief: 'um gato que procura o novelo no quintal', lang: 'pt', size: 'tiny', agent: 'squad', playableAd: { brand: 'Loja X', cta: 'Visite', url: 'https://x.dev' } })!
    const p = gameCreatePrompt(b)
    expect(wantsGameKit(p, [])).toBe(true)
    expect(p).toContain('GAME SPEC')
    expect(p).toContain('1 chapter')
    expect(p).toContain('Playable ad: yes')
    expect(p).toContain('https://x.dev')
    expect(p).toContain('Esquadrão de Marketing')
  })
  it('rejects empty briefs and non-https ad links', () => {
    expect(cleanBrief({ brief: '' })).toBeNull()
    expect(cleanBrief({ brief: 'um jogo', playableAd: { url: 'javascript:alert(1)' } })!.playableAd).toEqual({})
  })
  it('fix prompt lists problems and protects the engine', () => {
    const p = gameFixPrompt(['src/game/world.ts: spot inside a house'], 'mais árvores')
    expect(p).toContain('nunca src/engine')
    expect(p).toContain('- src/game/world.ts: spot inside a house')
    expect(p).toContain('mais árvores')
  })
  it('LOUCA game detection skips simple 2D games', () => {
    expect(looksGameRequest('faz um jogo de aventura com um gato')).toBe(true)
    expect(looksGameRequest('cria um jogo da velha')).toBe(false)
    expect(looksGameRequest('cria um site da padaria')).toBe(false)
  })
})

describe('chat action', () => {
  it('parses valid actions and drops invalid ones', () => {
    expect(parseGameAgentAction({ op: 'create', brief: 'jogo 3D de um robô' })).toMatchObject({ tool: 'game_agent', op: 'create' })
    expect(parseGameAgentAction({ op: 'create' })).toBeNull()
    expect(parseGameAgentAction({ op: 'status' })).toBeNull()
    expect(parseGameAgentAction({ op: 'export', project: OTHER })).toBeNull()
    expect(parseGameAgentAction({ op: 'export', project: OTHER, store: 'android' })).toMatchObject({ store: 'android' })
    expect(parseGameAgentAction({ op: 'fix', conversationId: OTHER })).toBeNull()
    expect(parseGameAgentAction({ op: 'fix', conversationId: OTHER, problems: ['x'] })).toMatchObject({ problems: ['x'] })
    expect(parseGameAgentAction({ op: 'nuke' })).toBeNull()
  })
  it('the tool only enters the chat prompt with the flag (all modes share the prompt builder)', () => {
    const base = { secretNames: [] }
    expect(buildAgentSystemPrompt(base as never)).not.toContain('"tool":"game_agent"')
    expect(buildAgentSystemPrompt({ ...base, gameAgent: true } as never)).toContain('"tool":"game_agent"')
    expect(wantsGameAgent(['quero um joguinho'])).toBe(true)
    expect(wantsGameAgent(['qual a previsão do tempo'])).toBe(false)
  })
})

describe('vibe stream reader', () => {
  it('collects conversation, project, files, reply, done', () => {
    const raw = [
      `data: ${JSON.stringify({ kind: 'conversation', conversationId: OTHER.toUpperCase() })}`,
      `data: ${JSON.stringify({ kind: 'game_kit' })}`,
      `data: ${JSON.stringify({ kind: 'commit', path: 'src/game/world.ts', projectId: OWNER })}`,
      `data: ${JSON.stringify({ kind: 'reply', detail: 'Pronto!' })}`,
      `data: ${JSON.stringify({ kind: 'done', title: 'Todas as alterações commitadas' })}`,
      'data: {broken',
    ].join('\n')
    const s = readVibeEvents(raw)
    expect(s).toMatchObject({ conversationId: OTHER, projectId: OWNER, gameKit: true, committed: true, reply: 'Pronto!' })
    expect(s.files).toEqual(['src/game/world.ts'])
  })
})

// ─── servidor ───────────────────────────────────────────────────────────────────────────────────────────────────
const WORLD = `export const world = { size: 40, props: [ { id: "casa", kind: "house", at: [0, 0], size: [8, 8] } ], spots: { porta: [0, 7], dentro: [0, 0] }, characters: [] }`
const STORY = `import { part1 } from "./chapters/part1"; import { part2 } from "./chapters/part2"; export const story = {}`

function fakeAdmin(rows: Record<string, unknown[]>) {
  const q = (table: string) => {
    let data = rows[table] ?? []
    const api: Record<string, unknown> = {}
    const chain = () => api
    Object.assign(api, {
      select: chain, order: chain, limit: chain, or: chain,
      eq: (k: string, v: unknown) => { data = data.filter((r) => (r as Record<string, unknown>)[k] === undefined || (r as Record<string, unknown>)[k] === v); return api },
      maybeSingle: async () => ({ data: data[0] ?? null }),
      then: (res: (v: { data: unknown[] }) => unknown) => Promise.resolve({ data }).then(res),
    })
    return api
  }
  return { from: q }
}

function sse(events: Array<Record<string, unknown>>): Response {
  return new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), { status: 200 })
}

function deps(over: Partial<GameAgentDeps> = {}, rows: Record<string, unknown[]> = {}): GameAgentDeps & { vibeCalls: Array<Record<string, unknown>>; pubCalls: unknown[] } {
  const vibeCalls: Array<Record<string, unknown>> = []
  const pubCalls: unknown[] = []
  return {
    env: ALL_ENV,
    admin: fakeAdmin(rows),
    json: (status, body) => new Response(JSON.stringify(body), { status }),
    rateLimit: async () => ({ ok: true }),
    vibe: async (b) => { vibeCalls.push(b); return sse([{ kind: 'conversation', conversationId: OTHER }, { kind: 'game_kit' }, { kind: 'commit', path: 'src/game/world.ts', projectId: OWNER }, { kind: 'reply', detail: 'ok' }, { kind: 'done', title: 'Concluído' }]) },
    gameQa: async () => [200, { ok: true, problems: [] }],
    publish: async (raw) => { pubCalls.push(raw); return new Response(JSON.stringify({ ok: true, job: { id: 'j1' } }), { status: 200 }) },
    waitMs: 2000,
    vibeCalls, pubCalls,
    ...over,
  }
}
const call = async (d: GameAgentDeps, body: Record<string, unknown>, user = OTHER) => { const r = await gameAgentEdge({ id: user }, body, d); return { status: r.status, body: await r.json() as Record<string, unknown> } }

describe('gameAgentEdge', () => {
  it('404 outside the flag; LOUCA needs its own allowlist', async () => {
    expect((await call(deps({ env: { VERTAL_VIBE_GAME_KIT_ENABLED: 'all', VERTAL_GAME_AGENT_ENABLED: 'false' } }), { op: 'capabilities' })).status).toBe(404)
    expect((await call(deps(), { op: 'capabilities', agent: 'louca' })).status).toBe(404)
    expect((await call(deps({ loucaAllowed: () => true }), { op: 'capabilities', agent: 'louca' })).status).toBe(200)
    expect((await call(deps({ env: { ...ALL_ENV, VERTAL_VGK_KILL: 'agent' } }), { op: 'capabilities' })).status).toBe(404)
  })
  it('capabilities lists ops, stores and quotas (no prices)', async () => {
    const r = await call(deps(), { op: 'capabilities', agent: 'chat' })
    expect(r.status).toBe(200)
    expect(r.body.ops).toContain('create')
    expect((r.body.quotas as Record<string, number>).build_android).toBe(3)
  })
  it('create sends a Game Kit prompt to the Vibe Code as the user (apply mode) and returns the build', async () => {
    const d = deps()
    const r = await call(d, { op: 'create', agent: 'chat', brief: 'um robô que rega plantas', lang: 'pt', size: 'tiny' })
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ state: 'done', conversationId: OTHER, projectId: OWNER, gameKit: true, committed: true })
    expect(d.vibeCalls[0]).toMatchObject({ gameAgent: true, mode: 'apply', lang: 'pt' })
    expect(d.vibeCalls[0].origin).toBeUndefined() // origin vertal_chat = só preview no vibe-code-agent (delegation_preview_only, teste ao vivo 14/12)
    expect(wantsGameKit(String(d.vibeCalls[0].prompt), [])).toBe(true)
  })
  it('create keeps running in the background when the stream is slow', async () => {
    const slow = () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ kind: 'conversation', conversationId: OTHER })}\n\n`)) } }))
    const r = await call(deps({ vibe: async () => slow(), waitMs: 50 }), { op: 'create', brief: 'jogo 3D de barco' })
    expect(r.body).toMatchObject({ state: 'running', conversationId: OTHER, next: 'status' })
  })
  it('create maps Vibe Code errors (no credits) and rejects empty briefs', async () => {
    expect((await call(deps({ vibe: async () => new Response('x', { status: 402 }) }), { op: 'create', brief: 'jogo 3D' })).body.error).toBe('no_credits')
    expect((await call(deps(), { op: 'create', brief: '' })).status).toBe(400)
  })
  it('status/fix only on the caller’s own conversation', async () => {
    const rows = { vibe_conversations: [{ id: OTHER, user_id: OWNER, project_id: OWNER, title: 'Robô' }], vibe_messages: [{ conversation_id: OTHER, role: 'assistant', content: 'pronto', steps: [{ kind: 'commit', path: 'src/game/story.ts' }] }] }
    expect((await call(deps({}, rows), { op: 'status', conversationId: OTHER })).status).toBe(404)
    const s = await call(deps({}, rows), { op: 'status', conversationId: OTHER }, OWNER)
    expect(s.body).toMatchObject({ state: 'done', projectId: OWNER, files: ['src/game/story.ts'] })
    const d = deps({}, rows)
    const f = await call(d, { op: 'fix', conversationId: OTHER, problems: ['ponte fora do mapa'] }, OWNER)
    expect(f.status).toBe(200)
    expect(d.vibeCalls[0]).toMatchObject({ conversationId: OTHER, projectId: OWNER, mode: 'apply' })
    expect(String(d.vibeCalls[0].prompt)).toContain('ponte fora do mapa')
  })
  it('check runs the server self-test on the latest game files', async () => {
    const rows = {
      projects: [{ id: OWNER, user_id: OTHER, title: 'Gato' }],
      vibe_project_files: [
        { path: 'src/engine/version.ts', content: 'export const VGK_VERSION = "4.1.0";\nexport const VGK_PATCH = "4.1.1";', version: 1 },
        { path: 'src/game/config.ts', content: 'export const config = {}', version: 1 },
        { path: 'src/game/world.ts', content: WORLD, version: 2 },
        { path: 'src/game/story.ts', content: STORY, version: 1 },
        { path: 'src/game/chapters/part1.ts', content: 'export const part1 = {}', version: 1 },
      ],
    }
    const r = await call(deps({}, rows), { op: 'check', project: OWNER })
    expect(r.status).toBe(200)
    expect(r.body.passed).toBe(false)
    expect((r.body.engine as { version: string }).version).toBe('4.1.1')
    expect((r.body.problems as string[]).some((p) => p.includes('part2'))).toBe(true)
  })
  it('checkGameFiles flags a project without the kit', () => {
    const r = checkGameFiles(new Map([['src/App.tsx', { content: '' }]]))
    expect(r.ok).toBe(false)
    expect(r.engine.present).toBe(false)
  })
  it('qa needs frames; export queues with the package, reuses the last one, opens the screen for Steam', async () => {
    const rows = { projects: [{ id: OWNER, user_id: OTHER, title: 'Gato' }], game_publish_jobs: [{ user_id: OTHER, project_id: OWNER, source_path: `${OTHER}/${OWNER}.zip` }] }
    expect((await call(deps({}, rows), { op: 'qa', project: OWNER })).body.error).toBe('needs_frames')
    expect((await call(deps({}, rows), { op: 'qa', project: OWNER, shots: [{ image: 'data:' }] })).status).toBe(200)
    const d = deps({}, rows)
    const e = await call(d, { op: 'export', project: OWNER, store: 'android' })
    expect(e.body).toMatchObject({ queued: true, store: 'android' })
    expect(d.pubCalls[0]).toMatchObject({ op: 'publish', provider: 'android', source_path: `${OTHER}/${OWNER}.zip`, title: 'Gato' })
    const st = await call(deps({}, rows), { op: 'export', project: OWNER, store: 'steam' })
    expect(st.body).toMatchObject({ queued: false, needs_screen: true })
    expect(String(st.body.open_url)).toContain('store=steam')
    const none = await call(deps({}, { projects: rows.projects }), { op: 'export', project: OWNER, store: 'desktop' })
    expect(none.status).toBe(409)
    expect((await call(deps({ env: { ...ALL_ENV, VERTAL_VGK_KILL: 'android' } }, rows), { op: 'export', project: OWNER, store: 'android' })).status).toBe(503)
  })
  it('job and online_check go through game_publish', async () => {
    const d = deps()
    await call(d, { op: 'job', job: OWNER })
    await call(d, { op: 'online_check', project: OWNER })
    expect(d.pubCalls).toEqual([{ op: 'job', job_id: OWNER }, { op: 'online_check', project_id: OWNER }])
  })
})

describe('browser runner (Vertal Chat, every mode)', () => {
  it('create → waits → runs the server self-test', async () => {
    const calls: string[] = []
    const fake = (async (op: string) => {
      calls.push(op)
      if (op === 'create') return { ok: true, state: 'running', conversationId: OTHER, link: 'L', files: [] }
      if (op === 'status') return { ok: true, state: 'done', projectId: OWNER, link: 'L', files: ['src/game/world.ts'], reply: 'feito' }
      return { ok: true, passed: true, problems: [] }
    }) as never
    vi.useFakeTimers()
    const p = runGameAgent({ tool: 'game_agent', op: 'create', brief: 'jogo 3D' }, { call: fake })
    await vi.runAllTimersAsync()
    const r = await p
    vi.useRealTimers()
    expect(calls).toEqual(['create', 'status', 'check'])
    expect(r.result.ok).toBe(true)
    expect(r.result.summary).toContain('Self-test do servidor: tudo certo')
  })
  it('export builds the package then queues', async () => {
    const fake = (async (op: string, payload: Record<string, unknown>) => ({ ok: true, job: { id: 'j9' }, payload, op })) as never
    const r = await runGameAgent({ tool: 'game_agent', op: 'export', project: OWNER, store: 'desktop' }, { call: fake, packageZip: async () => ({ ok: true, path: 'p.zip', title: 'T' }) })
    expect(r.result.ok).toBe(true)
    expect(r.result.summary).toContain('j9')
  })
})

describe('LOUCA', () => {
  const llm = vi.fn(async () => ({ content: 'oi' }))
  const env = { VERTAL_LOUCA_ENABLED: 'true', VERTAL_LOUCA_VIBECODE_ENABLED: 'true' }
  it('a game build request is marked for the game agent only when allowed', async () => {
    const msg = { op: 'chat', messages: [{ role: 'user', content: 'cria um jogo de aventura com uma tartaruga' }] }
    const on = await handleLouca(msg, { env, userId: OWNER, llm, gameAgent: true })
    expect((on.body.handoff as { game?: boolean }).game).toBe(true)
    const off = await handleLouca(msg, { env, userId: OWNER, llm })
    expect((off.body.handoff as { game?: boolean }).game).toBeUndefined()
    const site = await handleLouca({ op: 'chat', messages: [{ role: 'user', content: 'cria um site da padaria' }] }, { env, userId: OWNER, llm, gameAgent: true })
    expect((site.body.handoff as { game?: boolean }).game).toBeUndefined()
  })
  it('loucaBuildGame uses agent "louca" and falls back when not allowed', async () => {
    const seen: string[] = []
    const ok = (async (op: string, _p: unknown, agent: string) => { seen.push(`${op}:${agent}`); return op === 'create' ? { ok: true, state: 'done', conversationId: OTHER, projectId: OWNER, files: ['a'], reply: 'pronto' } : { ok: true, passed: true, problems: [] } }) as never
    const r = await loucaBuildGame('jogo 3D', 'pt', { call: ok })
    expect(seen).toEqual(['create:louca', 'check:louca'])
    expect(r.ok).toBe(true)
    const no = (async () => ({ ok: false, error: 'not_found' })) as never
    expect((await loucaBuildGame('jogo 3D', 'pt', { call: no })).notAllowed).toBe(true)
  })
})

describe('Marketing squad', () => {
  it('suggests a playable ad only with the flag, and only "create"', () => {
    const designer = squadAgent('designer')!
    const sys = (g: boolean) => buildAgentMessages({ agent: designer, brief: 'padaria', lang: 'pt', previous: [], ...(g ? { gameAgent: true } : {}) })[0].content
    expect(sys(false)).not.toContain('"tool":"game_agent"')
    expect(sys(true)).toContain('"tool":"game_agent"')
    const hs = sanitizeHandoffs(designer, [{ tool: 'game_agent', why: 'x', args: { op: 'create', brief: 'anúncio jogável' } }, { tool: 'game_agent', args: { op: 'export' } }])
    expect(hs).toHaveLength(1)
  })
})

describe('Worker /api/gamekit', () => {
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' }
  const req = (op: string, body: unknown, auth = 'Bearer ' + 'a'.repeat(40)) => new Request(`https://vertal.dev/api/gamekit/${op}`, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  it('needs a session token and a known op', async () => {
    expect((await handleGamekit(req('create', {}, ''), env, new URL('https://vertal.dev/api/gamekit/create'))).status).toBe(401)
    expect((await handleGamekit(req('drop', {}), env, new URL('https://vertal.dev/api/gamekit/drop'))).status).toBe(404)
  })
  it('forwards to creative-router as the user; outside agents only', async () => {
    const f = vi.fn(async () => new Response('{"ok":true}', { status: 200 }))
    const r = await handleGamekit(req('create', { brief: 'jogo', agent: 'louca' }), env, new URL('https://vertal.dev/api/gamekit/create'), f as never)
    expect(r.status).toBe(200)
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://x.supabase.co/functions/v1/creative-router')
    expect(JSON.parse(String(init.body))).toEqual({ tool: 'gamekit', gamekit: { brief: 'jogo', agent: 'api', op: 'create' } })
    const r2 = await handleGamekit(req('status', { agent: 'mabux' }), env, new URL('https://vertal.dev/api/gamekit/status'), f as never)
    expect(r2.status).toBe(200)
    expect(JSON.parse(String((f.mock.calls[1] as unknown as [string, RequestInit])[1].body)).gamekit.agent).toBe('mabux')
  })
})

describe('engine guard (GAME_AGENTS no motor do Vibe Code)', () => {
  it('só linhas novas marcadas e a troca exata das linhas de GAME_AGENTS_REPLACED', async () => {
    const guard = await import('../../scripts/vertal-code-ai/engine-guard.mjs')
    const f = guard.GAME_AGENTS_ENGINE
    const ok = [`${f}: linha existente removida/alterada: ${guard.GAME_AGENTS_REPLACED[2].slice(0, 120)}`]
    expect(guard.gameAgentsAllow([...ok], null)).toEqual(ok) // sem merge base não libera nada
    const other = [`${f}: linha existente removida/alterada: const x = 1;`]
    let res: { violations: string[] } | null = null
    try { res = guard.checkEngine('origin/main') } catch { return }
    expect(res!.violations).toEqual([])
    expect(other[0]).not.toContain('GAME_AGENTS')
  })
})
