// Vertal Linux · preços, segurança, protocolo do agente, flags e o fluxo de créditos do servidor (com dependências falsas).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  actionCommand, agentCharge, checkCommand, cloudStartCost, DEFAULT_PRICES, judge, linuxAllowed, linuxConfig, LINUX_OWNER_IDS, parseAgent,
  RECHARGE_URL, retailFromWholesale, safePath, wholesaleFromUsd,
} from '../../../supabase/functions/_shared/vertalLinux/core'
import { handleLinux, type LinuxDeps, type LinuxStore, type Project, type Run, type Sess } from '../../../supabase/functions/_shared/vertalLinux/server'

const ME = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const TEST = '2bb58736-8346-4589-8885-9c2ffac668d6'
const OTHER = '00000000-0000-4000-8000-000000000001'

describe('preço do agente (igual ao LOUCA)', () => {
  it('atacado (×1,20) → varejo (×1,69), arredondando para cima', () => {
    expect(retailFromWholesale(0)).toBe(0)
    expect(retailFromWholesale(0.12)).toBe(1)
    expect(retailFromWholesale(1.2)).toBe(2)
    expect(retailFromWholesale(2.4)).toBe(4)
  })
  it('custo em US$ → custo × 1,69 ÷ US$0,03', () => {
    // US$0,05 → 0,05×1,69/0,03 = 2,8167 → 3
    expect(retailFromWholesale(wholesaleFromUsd(0.05))).toBe(3)
    expect(retailFromWholesale(wholesaleFromUsd(0))).toBe(0)
  })
  it('mínimo 1, máximo a reserva (5), zero se falhou', () => {
    expect(agentCharge(0, true)).toBe(1)
    expect(agentCharge(0.01, true)).toBe(1)
    expect(agentCharge(99, true)).toBe(5)
    expect(agentCharge(1, false)).toBe(0)
  })
  it('nuvem: 2 para ligar (inclui 5 min) e 1 a cada 5 min', () => {
    expect(cloudStartCost()).toBe(2)
    expect(DEFAULT_PRICES.cloudBlock).toBe(1)
    expect(DEFAULT_PRICES.cloudBlockMin).toBe(5)
    expect(DEFAULT_PRICES.agentHold).toBe(5)
  })
})

describe('segurança dos comandos (linuxSafety portado)', () => {
  it('bloqueia ferramentas de ataque e varredura fora da rede própria', () => {
    expect(checkCommand('hydra -l admin 1.2.3.4 ssh', 'local').kind).toBe('blocked')
    expect(checkCommand('nmap 8.8.8.8', 'local').kind).toBe('blocked')
    expect(checkCommand('nmap -sn 192.168.0.0/24', 'cloud').kind).toBe('blocked')
    expect(checkCommand('nmap -sn 192.168.0.0/24', 'local').kind).toBe('ok')
    expect(checkCommand('apk add nmap && nmap 45.33.32.156', 'local').kind).toBe('blocked')
  })
  it('pede confirmação para destrutivos', () => {
    for (const c of ['rm -rf build', 'git push --force origin main', 'dd if=x.img of=/dev/sdb', 'git reset --hard', 'find . -name x -delete', 'reboot'])
      expect(checkCommand(c, 'cloud').kind).toBe('danger')
    expect(checkCommand('ls -la && python3 app.py', 'cloud').kind).toBe('ok')
  })
  it('não deixa segredo em comando nem em arquivo', () => {
    expect(checkCommand('export K=ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'cloud').kind).toBe('blocked')
    expect(checkCommand('curl -H "Authorization: Bearer sbp_0123456789abcdef0123456789abcdef01234567" x', 'cloud').kind).toBe('blocked')
    expect(judge({ id: '1', tool: 'write', path: '.env', content: 'KEY=sk-abcdefghijklmnopqrstuvwxyz123' }, 'cloud').kind).toBe('blocked')
  })
  it('caminhos ficam dentro do projeto', () => {
    expect(safePath('src/app.py')).toBe('src/app.py')
    expect(safePath('../etc/passwd')).toBeNull()
    expect(safePath('/etc/passwd')).toBeNull()
    expect(safePath('~/.ssh/id_rsa')).toBeNull()
    expect(judge({ id: '1', tool: 'read', path: 'a/../../x' }, 'cloud').kind).toBe('blocked')
  })
})

describe('protocolo do agente', () => {
  it('lê JSON com cerca de código e formatos alternativos', () => {
    const r = parseAgent('```json\n{"say":"vou criar","actions":[{"tool":"write","path":"a.py","content":"print(1)"},{"type":"bash","command":"python3 a.py"}],"done":false}\n```')
    expect(r?.actions.map((a) => a.tool)).toEqual(['write', 'run'])
    expect(r?.done).toBe(false)
  })
  it('sem ações = pronto; conserta quebras de linha cruas', () => {
    expect(parseAgent('{"say":"feito","actions":[]}')?.done).toBe(true)
    expect(parseAgent('{"say":"linha1\nlinha2","actions":[],"done":true}')?.say).toBe('linha1\nlinha2')
  })
  it('write vira stdin base64; ids únicos', () => {
    const c = actionCommand({ id: '1', tool: 'write', path: 'x/y.txt', content: 'olá' })
    expect(c.cmd).toContain("cat > 'x/y.txt'")
    expect(atob(c.stdin!)).toBe(String.fromCharCode(...new TextEncoder().encode('olá')))
    const r = parseAgent('{"actions":[{"tool":"run","cmd":"ls"},{"tool":"run","cmd":"pwd"}]}')
    expect(new Set(r?.actions.map((a) => a.id)).size).toBe(2)
  })
})

describe('flags (VERTAL_GPU_CONFIG)', () => {
  const cfg = (o: Record<string, unknown>) => linuxConfig({ VERTAL_GPU_CONFIG: JSON.stringify(o) })
  it('desligado por padrão', () => {
    expect(linuxConfig({}).enabled).toBe(false)
    expect(linuxAllowed(linuxConfig({}), ME)).toBe(false)
  })
  it('lista vazia = só o Laércio; "*" é ignorado (nunca abre para todos)', () => {
    expect(cfg({ VERTAL_LINUX_AGENT_ENABLED: 'true' }).userIds).toEqual([...LINUX_OWNER_IDS])
    const star = cfg({ VERTAL_LINUX_AGENT_ENABLED: 'true', VERTAL_LINUX_AGENT_USER_IDS: '*' })
    expect(linuxAllowed(star, OTHER)).toBe(false)
    expect(linuxAllowed(star, ME)).toBe(true)
  })
  it('allowlist explícita e preços sobrescritos sem deploy', () => {
    const c = cfg({ VERTAL_LINUX_AGENT_ENABLED: 'true', VERTAL_LINUX_AGENT_USER_IDS: `${ME},${TEST}`, VERTAL_LINUX_AGENT_PRICES: { agentHold: 6 }, VERTAL_LINUX_URL: 'https://x/', VERTAL_LINUX_TOKEN: 't' })
    expect(linuxAllowed(c, TEST)).toBe(true)
    expect(linuxAllowed(c, OTHER)).toBe(false)
    expect(c.prices.agentHold).toBe(6)
    expect(c.url).toBe('https://x')
  })
})

// ── servidor com dependências falsas ─────────────────────────────────────────────────────────────────────
function fake(opts: { balance?: number; admin?: boolean; startFails?: boolean; brain?: string[]; cost?: number; execCode?: number } = {}) {
  const projects = new Map<string, Project>(), sessions = new Map<string, Sess>(), runs = new Map<string, Run>()
  const ledger: Array<{ kind: 'debit' | 'refund'; amount: number; key: string }> = []
  let bal = opts.balance ?? 100, n = 0, clock = 1_000_000
  const brainQueue = [...(opts.brain ?? [])]
  const store: LinuxStore = {
    listProjects: async (u) => [...projects.values()].filter((p) => p.user_id === u),
    countProjects: async (u) => [...projects.values()].filter((p) => p.user_id === u).length,
    insertProject: async (p) => { projects.set(p.id, p) },
    getProject: async (u, id) => { const p = projects.get(id); return p && p.user_id === u ? p : null },
    deleteProject: async (id) => { projects.delete(id) },
    touchProject: async () => {},
    liveSession: async (pid) => [...sessions.values()].find((s) => s.project_id === pid && s.status === 'on') ?? null,
    getSession: async (id) => sessions.get(id) ?? null,
    insertSession: async (s) => { sessions.set(s.id, { ...s }) },
    updateSession: async (id, p) => { const s = sessions.get(id); if (s) sessions.set(id, { ...s, ...p }) },
    closeProjectSessions: async () => {},
    expiredSessions: async () => [],
    insertRun: async (r) => { runs.set(r.id, { ...r }) },
    getRun: async (u, id) => { const r = runs.get(id); return r && r.user_id === u ? { ...r, history: r.history.slice() } : null },
    updateRun: async (id, p) => { const r = runs.get(id); if (r) runs.set(id, { ...r, ...p }) },
    countActiveRuns: async () => 0,
    staleRuns: async () => [],
    recentRuns: async () => [],
  }
  const d: LinuxDeps = {
    cfg: linuxConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_LINUX_AGENT_ENABLED: 'true', VERTAL_LINUX_AGENT_USER_IDS: `${ME},${TEST}`, VERTAL_LINUX_URL: 'https://sb', VERTAL_LINUX_TOKEN: 't' }) }),
    store,
    now: () => (clock += 10),
    uuid: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    isAdmin: async () => !!opts.admin,
    balance: async () => bal,
    debit: async (_u, amount, _r, key) => {
      if (ledger.some((l) => l.key === key)) return { ok: true, balance: bal }
      if (bal < amount) return { ok: false, insufficient: true, balance: bal }
      bal -= amount; ledger.push({ kind: 'debit', amount, key }); return { ok: true, balance: bal }
    },
    refund: async (_u, amount, _r, key) => { if (!ledger.some((l) => l.key === key)) { bal += amount; ledger.push({ kind: 'refund', amount, key }) } return true },
    sandbox: async <T,>(path: string) => {
      if (path === '/start') return { status: opts.startFails ? 500 : 200, data: (opts.startFails ? null : { ok: true, sandbox: 'sb-1' }) as T | null }
      if (path === '/exec') return { status: 200, data: { code: opts.execCode ?? 0, out: 'ok', err: '' } as T }
      return { status: 200, data: { ok: true, alive: false } as T }
    },
    brain: async () => { const c = brainQueue.shift(); return c === undefined ? { error: 'ai_empty' } : { content: c, costUsd: opts.cost ?? 0.0004 } },
  }
  return { d, ledger, balance: () => bal }
}
const call = (d: LinuxDeps, user: string, body: Record<string, unknown>) => handleLinux(d, { id: user }, body)

describe('servidor: acesso, escolha do modo e créditos', () => {
  it('fora da allowlist → 404', async () => {
    const { d } = fake()
    expect((await call(d, OTHER, { op: 'state' })).status).toBe(404)
  })
  it('a pessoa escolhe o modo: sem modo → 400', async () => {
    const { d } = fake()
    expect((await call(d, TEST, { op: 'project_create', name: 'x' })).body.error).toBe('mode_required')
    expect((await call(d, TEST, { op: 'project_create', name: 'x', mode: 'local' })).body.ok).toBe(true)
  })
  it('ligar a nuvem cobra 2; sem saldo → 402 com link de recarga', async () => {
    const f = fake({ balance: 1 })
    const p = (await call(f.d, TEST, { op: 'project_create', name: 'n', mode: 'cloud' })).body.project as Project
    const r = await call(f.d, TEST, { op: 'cloud_start', project: p.id })
    expect(r.status).toBe(402)
    expect(r.body).toMatchObject({ error: 'insufficient_credits', needed: 2, balance: 1, missing: 1, recharge_url: RECHARGE_URL })
    expect(RECHARGE_URL).toBe('https://vertal.dev/pricing#topup-title')
  })
  it('ligar que falha devolve os créditos', async () => {
    const f = fake({ startFails: true })
    const p = (await call(f.d, TEST, { op: 'project_create', name: 'n', mode: 'cloud' })).body.project as Project
    const r = await call(f.d, TEST, { op: 'cloud_start', project: p.id })
    expect(r.body).toMatchObject({ error: 'linux_start_failed', refunded: 2 })
    expect(f.balance()).toBe(100)
  })
  it('admin não paga nada', async () => {
    const f = fake({ admin: true, brain: ['{"say":"pronto","actions":[],"done":true}'] })
    const p = (await call(f.d, ME, { op: 'project_create', name: 'n', mode: 'cloud' })).body.project as Project
    expect((await call(f.d, ME, { op: 'cloud_start', project: p.id })).body.charged).toBe(0)
    const s = await call(f.d, ME, { op: 'agent_start', project: p.id, prompt: 'oi' })
    expect(s.body.hold).toBe(0)
    expect(f.ledger).toEqual([])
  })
  it('agente: reserva 5, cobra 1 e devolve 4', async () => {
    const f = fake({ brain: ['{"say":"criando","actions":[{"tool":"write","path":"a.py","content":"print(1)"},{"tool":"run","cmd":"python3 a.py"}],"done":false}', '{"say":"feito","actions":[],"done":true}'] })
    const p = (await call(f.d, TEST, { op: 'project_create', name: 'n', mode: 'cloud' })).body.project as Project
    await call(f.d, TEST, { op: 'cloud_start', project: p.id })
    const s = await call(f.d, TEST, { op: 'agent_start', project: p.id, prompt: 'faz um app' })
    expect(s.body.hold).toBe(5)
    const r = await call(f.d, TEST, { op: 'agent_step', run: s.body.run })
    expect(r.body).toMatchObject({ status: 'done', charged: 1, refunded: 4 })
    expect(f.balance()).toBe(100 - 2 - 1)
  })
  it('falha do cérebro devolve a reserva inteira', async () => {
    const f = fake({ brain: [] })
    const p = (await call(f.d, TEST, { op: 'project_create', name: 'n', mode: 'local' })).body.project as Project
    const s = await call(f.d, TEST, { op: 'agent_start', project: p.id, prompt: 'faz' })
    const r = await call(f.d, TEST, { op: 'agent_step', run: s.body.run })
    expect(r.status).toBe(502)
    expect(r.body).toMatchObject({ charged: 0, refunded: 5 })
    expect(f.balance()).toBe(100)
  })
  it('modo local: devolve ações para o celular; destrutivo pede confirmação; terminal local não cobra', async () => {
    const f = fake({ brain: ['{"say":"vou","actions":[{"tool":"run","cmd":"ls"}],"done":false}', '{"say":"limpar","actions":[{"tool":"run","cmd":"rm -rf build"}],"done":false}', '{"say":"ok","actions":[],"done":true}'] })
    const p = (await call(f.d, TEST, { op: 'project_create', name: 'n', mode: 'local' })).body.project as Project
    const s = await call(f.d, TEST, { op: 'agent_start', project: p.id, prompt: 'liste os arquivos' })
    const r1 = await call(f.d, TEST, { op: 'agent_step', run: s.body.run })
    expect(r1.body.status).toBe('local')
    const act = (r1.body.pending as Array<{ id: string }>)[0]
    const r2 = await call(f.d, TEST, { op: 'agent_step', run: s.body.run, results: [{ id: act.id, code: 0, out: 'a.py' }] })
    expect(r2.body.status).toBe('confirm')
    const r3 = await call(f.d, TEST, { op: 'agent_step', run: s.body.run, approve: false })
    expect(r3.body).toMatchObject({ status: 'done', charged: 1, refunded: 4 })
    expect(f.ledger.filter((l) => l.kind === 'debit').map((l) => l.amount)).toEqual([5])
  })
  it('comando bloqueado no terminal da nuvem → 403; destrutivo sem confirmar → 409', async () => {
    const f = fake()
    const p = (await call(f.d, TEST, { op: 'project_create', name: 'n', mode: 'cloud' })).body.project as Project
    await call(f.d, TEST, { op: 'cloud_start', project: p.id })
    expect((await call(f.d, TEST, { op: 'cloud_exec', project: p.id, cmd: 'hydra -l a 1.2.3.4 ssh' })).status).toBe(403)
    expect((await call(f.d, TEST, { op: 'cloud_exec', project: p.id, cmd: 'rm -rf x' })).status).toBe(409)
    expect((await call(f.d, TEST, { op: 'cloud_exec', project: p.id, cmd: 'ls' })).body).toMatchObject({ ok: true, code: 0, charged: 0 })
  })
})


describe('LONG_RUN: tarefa longa no Linux (até 2000 passos)', () => {
  const step = (i: number) => `{"say":"passo ${i}","actions":[{"tool":"run","cmd":"echo ${i}"}],"done":false}`
  it('padrão 2000 passos; config aceita até 2000', () => {
    expect(DEFAULT_PRICES.maxSteps).toBe(2000)
    expect(linuxConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_LINUX_AGENT_PRICES: '{"maxSteps":1500}' }) }).prices.maxSteps).toBe(1500)
  })
  it('passa de 14 passos e renova a reserva de 5 em 5 (mesmo preço)', async () => {
    // cada chamada custa ~US$0,02 → ~2 créditos de varejo; 20 passos ≈ 40 créditos
    const brain = [...Array.from({ length: 20 }, (_, i) => step(i)), '{"say":"feito","actions":[],"done":true}']
    const f = fake({ brain, cost: 0.02 })
    const p = (await call(f.d, TEST, { op: 'project_create', name: 'n', mode: 'cloud' })).body.project as Project
    await call(f.d, TEST, { op: 'cloud_start', project: p.id })
    const s = await call(f.d, TEST, { op: 'agent_start', project: p.id, prompt: 'tarefa longa' })
    let r = await call(f.d, TEST, { op: 'agent_step', run: s.body.run })
    for (let i = 0; i < 30 && r.body.status === 'running'; i++) r = await call(f.d, TEST, { op: 'agent_step', run: s.body.run })
    expect(r.body.status).toBe('done')
    expect(Number(r.body.steps)).toBeGreaterThan(14)
    const holds = f.ledger.filter((l) => l.kind === 'debit' && l.key.startsWith('vertal-linux-run-hold-')).map((l) => l.amount)
    expect(holds.length).toBeGreaterThan(1)
    expect(holds.every((a) => a === 5)).toBe(true)
    expect(Number(r.body.charged) + Number(r.body.refunded)).toBe(holds.reduce((a, b) => a + b, 0))
  })
  it('sem saldo para renovar: para, avisa e cobra só a reserva já feita', async () => {
    const brain = Array.from({ length: 30 }, (_, i) => step(i))
    const f = fake({ brain, cost: 0.02, balance: 12 })
    const p = (await call(f.d, TEST, { op: 'project_create', name: 'n', mode: 'cloud' })).body.project as Project
    await call(f.d, TEST, { op: 'cloud_start', project: p.id })
    const s = await call(f.d, TEST, { op: 'agent_start', project: p.id, prompt: 'tarefa longa' })
    let r = await call(f.d, TEST, { op: 'agent_step', run: s.body.run })
    for (let i = 0; i < 30 && r.body.status === 'running'; i++) r = await call(f.d, TEST, { op: 'agent_step', run: s.body.run })
    expect(r.body.status).toBe('done')
    expect(JSON.stringify(r.body.events)).toMatch(/créditos acabaram/)
    expect(f.balance()).toBeGreaterThanOrEqual(0)
  })
  it('mesma ação falhando 5 vezes: para sozinho', async () => {
    const same = '{"say":"de novo","actions":[{"tool":"run","cmd":"npm run build"}],"done":false}'
    const f = fake({ brain: Array.from({ length: 12 }, () => same), execCode: 1 })
    const p = (await call(f.d, TEST, { op: 'project_create', name: 'n', mode: 'cloud' })).body.project as Project
    await call(f.d, TEST, { op: 'cloud_start', project: p.id })
    const s = await call(f.d, TEST, { op: 'agent_start', project: p.id, prompt: 'build' })
    let r = await call(f.d, TEST, { op: 'agent_step', run: s.body.run })
    for (let i = 0; i < 10 && r.body.status === 'running'; i++) r = await call(f.d, TEST, { op: 'agent_step', run: s.body.run })
    expect(r.body.status).toBe('done')
    expect(Number(r.body.steps)).toBe(5)
    expect(JSON.stringify(r.body.events)).toMatch(/mesma ação falhou/)
  })
})

describe('engine guard: o motor existente não muda', () => {
  it('a função vertal-linux é própria e o App.tsx só ganha linhas marcadas', () => {
    const idx = readFileSync('supabase/functions/vertal-linux/index.ts', 'utf8')
    expect(idx).toContain('handleLinux')
    expect(idx.split('\n').filter((l) => l.startsWith('import')).join('\n')).not.toMatch(/vibe-code-agent|creative-router|vibeAgent/)
    const app = readFileSync('src/App.tsx', 'utf8').split('\n').filter((l) => /VertalLinuxPage/.test(l))
    expect(app.length).toBe(2)
    for (const l of app) expect(l).toMatch(/VERTAL Code AI/)
  })
  it('nenhum nome de fornecedor na tela', () => {
    const page = readFileSync('src/pages/VertalLinuxPage.tsx', 'utf8') + readFileSync('src/lib/vertalLinux/ui.ts', 'utf8')
    expect(page).not.toMatch(/\bModal\b|SniperPay|Cloudflare|Supabase|OpenRouter|Termux/)
  })
})
