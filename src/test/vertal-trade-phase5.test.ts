// @vitest-environment node
// Vertal Trade AI · Fase 5: limites por op, métricas, console de beta (admin), tutorial, avisos (no app + e-mail opcional),
// agentes do paper agendados (pg_cron) e a correção do Trade Chat (quantidade ambígua). Tudo com fetch falso, sem rede.
import { describe, expect, it } from 'vitest'
import { handleTradeAi, type TradeDeps } from '../../supabase/functions/_shared/vertalTrade/handler'
import { memoryTradeStore } from '../../supabase/functions/_shared/vertalTrade/store'
import { memoryPhase3Store } from '../../supabase/functions/_shared/vertalTrade/phase3Store'
import { memoryPhase5Store } from '../../supabase/functions/_shared/vertalTrade/phase5Store'
import { phase5Flags, tradeLimits } from '../../supabase/functions/_shared/vertalTrade/config'
import {
  alertEmail, checkRateLimit, cronAuthorized, dispatchAlertEmails, EMAIL_PER_RUN, instrumentFetch, OFFICIAL_FAUCETS, PHASE5_OPS,
  rateLimitFor, requestEnv, runScheduledTick, sanitizeOverrides, summarizeMetrics,
} from '../../supabase/functions/_shared/vertalTrade/phase5'
import { amountUnitMismatch, chatToIntent } from '../../supabase/functions/_shared/vertalTrade/tradeChat'
import type { AlertNotification } from '../../supabase/functions/_shared/vertalTrade/alerts'

const UID = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const OTHER = '11111111-2222-3333-4444-555555555555'
const T0 = 1_796_800_020_000 // não cai na virada do minuto
const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } })
const BASE = { VERTAL_TRADE_ENABLED: 'true', VERTAL_TRADE_USER_IDS: UID }
const ALL5 = {
  ...BASE, VERTAL_TRADE_PAPER: 'true', VERTAL_TRADE_ALERTS: 'true', VERTAL_TRADE_SECURITY_MONITOR: 'true',
  VERTAL_TRADE_RATE_LIMITS: 'true', VERTAL_TRADE_METRICS: 'true', VERTAL_TRADE_ADMIN_CONSOLE: 'true', VERTAL_TRADE_ONBOARDING: 'true',
  VERTAL_TRADE_ALERT_NOTIFY: 'true', VERTAL_TRADE_ALERT_EMAIL: 'true', VERTAL_TRADE_SCHEDULED_PAPER: 'true', VERTAL_TRADE_MOBILE_UI: 'true',
}

function deps(env: Record<string, string> = ALL5, over: Partial<TradeDeps> = {}) {
  const store = memoryTradeStore()
  const p3 = memoryPhase3Store()
  const p5 = memoryPhase5Store()
  let clock = T0
  const d: TradeDeps = {
    env, userId: UID, store, phase3Store: p3, phase5Store: p5,
    evmWallet: { get: async () => null }, fetch: (async () => j({}, 404)) as never,
    hmac: async (s) => `h_${s.length}`, verifyEd25519: async () => false, origin: 'https://vertal.dev',
    now: () => clock, random: () => Math.random().toString(36).slice(2).padEnd(32, 'x'),
    isAdmin: async () => true, ...over,
  }
  return { d, store, p3, p5, tick: (ms: number) => { clock += ms } }
}

describe('Fase 5 · flags', () => {
  it('tudo desligado por padrão; ops novas 404; status mostra phase5 todo false', async () => {
    expect(Object.values(phase5Flags({})).every((v) => v === false)).toBe(true)
    const { d } = deps(BASE)
    for (const op of PHASE5_OPS) {
      const r = await handleTradeAi({ op }, d)
      expect(r.status, op).toBe(404)
    }
    const s = await handleTradeAi({ op: 'status' }, d)
    expect(s.status).toBe(200)
    expect(Object.values(s.body.phase5 as Record<string, boolean>).every((v) => v === false)).toBe(true)
    expect(s.body.isAdmin).toBe(false)
    expect(s.body.mainnet).toBe(false)
  })
  it('e-mail é sub-flag dos avisos', () => {
    expect(phase5Flags({ VERTAL_TRADE_ALERT_EMAIL: 'true' }).alertEmail).toBe(false)
    expect(phase5Flags({ VERTAL_TRADE_ALERT_EMAIL: 'true', VERTAL_TRADE_ALERT_NOTIFY: 'true' }).alertEmail).toBe(true)
  })
  it('outra conta continua 404 em tudo, mesmo com todos os flags', async () => {
    const { d } = deps(ALL5, { userId: OTHER })
    for (const op of ['status', ...PHASE5_OPS]) expect((await handleTradeAi({ op }, d)).status).toBe(404)
  })
})

describe('Fase 5 · limite por op', () => {
  it('propose: 6 por minuto; a 7ª é 429; outra op não é afetada; janela nova libera', async () => {
    const { d, tick } = deps()
    const st: number[] = []
    for (let i = 0; i < 7; i++) st.push((await handleTradeAi({ op: 'propose', chain: 'solana-devnet', side: 'buy', asset: 'USDC', amount: '1' }, d)).status)
    expect(st.slice(0, 6).every((s) => s !== 429)).toBe(true)
    expect(st[6]).toBe(429)
    expect((await handleTradeAi({ op: 'status' }, d)).status).toBe(200)
    tick(60_000)
    expect((await handleTradeAi({ op: 'propose', chain: 'solana-devnet', side: 'buy', asset: 'USDC', amount: '1' }, d)).status).not.toBe(429)
  })
  it('sem tabela falha aberto (os tetos de valor continuam) e sem flag não conta nada', async () => {
    const p5 = memoryPhase5Store()
    p5.rateHit = async () => 'missing_table'
    expect(await checkRateLimit(p5, UID, 'propose', T0)).toEqual({ ok: true, degraded: 'missing_table' })
    const { d, p5: store } = deps({ ...BASE })
    await handleTradeAi({ op: 'status' }, d)
    expect((store._.hits as Map<string, number>).size).toBe(0)
  })
  it('ops caras têm limite menor', () => {
    expect(rateLimitFor('robustness_lab')).toBeLessThan(rateLimitFor('status'))
    expect(rateLimitFor('approve')).toBeLessThanOrEqual(6)
  })
})

describe('Fase 5 · métricas e erros', () => {
  it('grava latência, status, erro e fontes que falharam; resumo p50/p95 e aprovações', async () => {
    const f = async (u: string) => (u.includes('reddit') ? j({}, 403) : j({ ok: 1 }))
    const { d, p5 } = deps(ALL5, { fetch: f as never })
    const inst = instrumentFetch(f as never)
    await inst.fetch('https://www.reddit.com/r/x.json')
    await inst.fetch('https://api.kraken.com/0/public/Ticker')
    expect(inst.failures.list).toEqual(['www.reddit.com:403'])
    await handleTradeAi({ op: 'status' }, d)
    await handleTradeAi({ op: 'nope_op' }, d)
    const rows = p5._.metrics as Array<{ op: string; status: number }>
    expect(rows.map((r) => r.op)).toEqual(['status', 'nope_op'])
    const sum = summarizeMetrics([
      { user_id: UID, op: 'a', status: 200, ms: 10, error: null, sources_failed: ['x:403'], scheduled: false, created_at: '' },
      { user_id: UID, op: 'a', status: 500, ms: 90, error: 'exception:TypeError', sources_failed: ['x:403'], scheduled: false, created_at: '' },
      { user_id: UID, op: 'a', status: 429, ms: 1, error: 'rate_limited', sources_failed: [], scheduled: false, created_at: '' },
    ], [{ proposal_id: 'p', user_id: UID, step: 'approved', data: {}, created_at: new Date(T0 - 3600_000).toISOString() }], T0)
    expect(sum.byOp.a).toMatchObject({ count: 3, errors: 1, rateLimited: 1, p95: 90 })
    expect(sum.sourceFailures[0]).toEqual({ source: 'x:403', count: 2 })
    expect(sum.approvals).toEqual({ last24h: 1, last7d: 1 })
    expect(sum.recentErrors.length).toBe(1)
  })
  it('security_overview ganha "metrics" só com o flag', async () => {
    const on = deps()
    await handleTradeAi({ op: 'status' }, on.d)
    const r = await handleTradeAi({ op: 'security_overview' }, on.d)
    expect(r.status).toBe(200)
    expect(r.body.metrics).toBeTruthy()
    const off = deps({ ...BASE, VERTAL_TRADE_SECURITY_MONITOR: 'true' })
    expect((await handleTradeAi({ op: 'security_overview' }, off.d)).body.metrics).toBeUndefined()
  })
  it('exceção vira métrica "exception:*" e continua subindo (a função responde 500)', async () => {
    const { d, p5 } = deps(ALL5, { store: { ...memoryTradeStore(), listProposals: async () => { throw new TypeError('boom') } } as never })
    await expect(handleTradeAi({ op: 'history' }, d)).rejects.toThrow()
    const rows = p5._.metrics as Array<{ error: string | null; status: number }>
    expect(rows.at(-1)).toMatchObject({ status: 500, error: 'exception:TypeError' })
  })
})

describe('Fase 5 · console de beta (admin)', () => {
  it('não-admin recebe 404 mesmo com o flag; admin lista e ninguém vem liberado', async () => {
    const no = deps(ALL5, { isAdmin: async () => false })
    expect((await handleTradeAi({ op: 'admin_beta_list' }, no.d)).status).toBe(404)
    const { d } = deps()
    const r = await handleTradeAi({ op: 'admin_beta_list' }, d)
    expect(r.status).toBe(200)
    expect(r.body.rows).toEqual([])
    expect(r.body.rootAllowlist).toEqual([{ user_id: UID, source: 'config' }])
  })
  it('liberar → a conta entra; bloquear → sai; tudo auditado; raiz é da configuração', async () => {
    const { d, p5 } = deps()
    const other = { ...d, userId: OTHER }
    expect((await handleTradeAi({ op: 'status' }, other)).status).toBe(404)
    const created = await handleTradeAi({ op: 'admin_beta_save', userId: OTHER }, d)
    expect((created.body.row as { status: string }).status).toBe('revoked') // criar sem status = desligado
    expect((await handleTradeAi({ op: 'status' }, other)).status).toBe(404)
    expect((await handleTradeAi({ op: 'admin_beta_save', userId: OTHER, status: 'allowed', limits: { maxTradeUsd: 10 } }, d)).status).toBe(200)
    expect((await handleTradeAi({ op: 'status' }, other)).status).toBe(200)
    expect((await handleTradeAi({ op: 'admin_beta_save', userId: OTHER, status: 'revoked' }, d)).status).toBe(200)
    expect((await handleTradeAi({ op: 'status' }, other)).status).toBe(404)
    expect((await handleTradeAi({ op: 'admin_beta_save', userId: UID, status: 'revoked' }, d)).status).toBe(409)
    expect((await handleTradeAi({ op: 'admin_beta_save', userId: 'not-a-uuid', status: 'allowed' }, d)).status).toBe(400)
    const audit = p5._.audit as Array<{ action: string; admin_id: string }>
    expect(audit.map((a) => a.action)).toEqual(['beta_note', 'beta_allow', 'beta_revoke'])
    expect(audit.every((a) => a.admin_id === UID)).toBe(true)
  })
  it('sem o flag do console, linhas da tabela não liberam ninguém', async () => {
    const { d, p5 } = deps({ ...BASE })
    await p5.upsertBeta({ user_id: OTHER, status: 'allowed', limits: {}, note: null, updated_by: UID, created_at: '', updated_at: '' })
    expect((await handleTradeAi({ op: 'status' }, { ...d, userId: OTHER })).status).toBe(404)
  })
  it('limites por usuário só apertam; acima do global = 400', () => {
    const env = { ...BASE }
    const g = tradeLimits(env)
    expect(sanitizeOverrides({ maxTradeUsd: g.maxTradeUsd + 1 }, env)).toMatchObject({ error: 'limit_above_global' })
    expect(sanitizeOverrides({ dailyCount: 2.5 }, env)).toMatchObject({ error: 'invalid_limits' })
    expect(sanitizeOverrides({ maxTradeUsd: 5, dailyCount: 3 }, env)).toEqual({ maxTradeUsd: 5, dailyCount: 3 })
    const e2 = requestEnv(env, OTHER, { allowed: true, root: false, overrides: { maxTradeUsd: 5, dailyUsd: 99999 } })
    expect(tradeLimits(e2).maxTradeUsd).toBe(5)
    expect(tradeLimits(e2).dailyUsd).toBe(g.dailyUsd) // acima do global é ignorado
    expect(e2.VERTAL_TRADE_USER_IDS).toContain(OTHER)
    expect(env.VERTAL_TRADE_USER_IDS).toBe(UID) // não muda o ambiente real
  })
})

describe('Fase 5 · tutorial', () => {
  it('status com faucets só https e oficiais; concluir grava a versão', async () => {
    const { d } = deps()
    const s = await handleTradeAi({ op: 'onboarding_status' }, d)
    expect(s.body.completed).toBe(false)
    expect(s.body.steps).toEqual(['non_custody', 'approval', 'testnet_paper', 'risk', 'faucets'])
    const hosts = OFFICIAL_FAUCETS.map((f) => new URL(f.url))
    expect(hosts.every((u) => u.protocol === 'https:')).toBe(true)
    expect(hosts.map((u) => u.host)).toEqual(['faucet.solana.com', 'portal.cdp.coinbase.com', 'faucet.circle.com', 'lab.stellar.org', 'faucet.sepolia.boba.network', 'faucet.nervos.org', 'docs.shib.io'])
    expect((await handleTradeAi({ op: 'onboarding_complete', version: 99 }, d)).status).toBe(400)
    expect((await handleTradeAi({ op: 'onboarding_complete', version: 1 }, d)).status).toBe(200)
    expect((await handleTradeAi({ op: 'onboarding_status' }, d)).body.completed).toBe(true)
  })
})

describe('Fase 5 · avisos', () => {
  const note = (id: string, at = new Date(T0).toISOString()): AlertNotification => ({ alert_id: id, user_id: UID, asset: 'SOL', kind: 'price', message: 'SOL passou de US$ 60', value: 61, action: 'notify_only' as never, created_at: at })
  it('prefs: e-mail desligado por padrão; e-mail só com o sub-flag; limite diário 1–5', async () => {
    const { d } = deps()
    const g = await handleTradeAi({ op: 'notify_prefs_get' }, d)
    expect(g.body.prefs).toMatchObject({ in_app: true, browser: false, email: false })
    expect((await handleTradeAi({ op: 'notify_prefs_save', email: true, emailDailyMax: 9 }, d)).status).toBe(400)
    expect((await handleTradeAi({ op: 'notify_prefs_save', email: true, emailDailyMax: 2 }, d)).status).toBe(200)
    const noEmail = deps({ ...ALL5, VERTAL_TRADE_ALERT_EMAIL: 'false' })
    expect((await handleTradeAi({ op: 'notify_prefs_save', email: true }, noEmail.d)).status).toBe(404)
  })
  it('e-mail: opt-in, teto por rodada, por dia e por alerta; texto diz que é só aviso', async () => {
    const sent: Array<{ to: string; text: string; idempotencyKey: string }> = []
    const p5 = memoryPhase5Store()
    const base = { p5, userId: UID, now: T0, random: () => Math.random().toString(36).slice(2).padEnd(30, 'y'), lang: 'pt' as const, sendEmail: async (m: { to: string; text: string; idempotencyKey: string }) => { sent.push(m); return { sent: true } }, userEmail: async () => 'eu@example.com' }
    expect(await dispatchAlertEmails(base, [note('al_a')])).toMatchObject({ sent: 0, reason: 'email_off' })
    await p5.saveNotifyPrefs({ user_id: UID, in_app: true, browser: false, email: true, email_daily_max: 3, updated_at: '' })
    const r1 = await dispatchAlertEmails(base, [note('al_a'), note('al_b'), note('al_c'), note('al_d')])
    expect(r1.sent).toBe(EMAIL_PER_RUN)
    expect(sent[0].text).toMatch(/Só aviso: nenhuma operação foi criada, aprovada ou enviada/)
    expect(sent[0].to).toBe('eu@example.com')
    const r2 = await dispatchAlertEmails({ ...base, now: T0 + 2 * 3600_000 }, [note('al_e')])
    expect(r2).toMatchObject({ sent: 0, skipped: 1 }) // teto diário (3)
    const p6 = memoryPhase5Store()
    await p6.saveNotifyPrefs({ user_id: UID, in_app: true, browser: false, email: true, email_daily_max: 5, updated_at: '' })
    await dispatchAlertEmails({ ...base, p5: p6 }, [note('al_x')])
    expect((await dispatchAlertEmails({ ...base, p5: p6, now: T0 + 10 * 60_000 }, [note('al_x')])).sent).toBe(0) // intervalo por alerta
  })
  it('alerts_check com e-mail ligado devolve o resumo do envio e nunca cria proposta', async () => {
    const { d, store } = deps(ALL5, { sendEmail: async () => ({ sent: true }), userEmail: async () => 'eu@example.com' })
    const r = await handleTradeAi({ op: 'alerts_check' }, d)
    expect(r.status).toBe(200)
    expect(r.body.email).toBeTruthy()
    expect((store._.proposals as unknown[] | undefined)?.length ?? 0).toBe(0)
  })
  it('e-mail em en/es e HTML escapado', () => {
    const m = alertEmail({ ...note('al_z'), message: '<b>x</b>' }, 'en')
    expect(m.text).toMatch(/Notice only/)
    expect(m.html).not.toContain('<b>x</b>')
    expect(alertEmail(note('al_z'), 'es').text).toMatch(/Solo aviso/)
  })
})

describe('Fase 5 · agentes do paper agendados', () => {
  it('salvar valida intervalo e ativos; só conta simulada', async () => {
    const { d } = deps()
    expect((await handleTradeAi({ op: 'paper_schedule_save', enabled: true, intervalMin: 5 }, d)).status).toBe(400)
    expect((await handleTradeAi({ op: 'paper_schedule_save', enabled: true, intervalMin: 60, assets: ['XYZ'] }, d)).status).toBe(400)
    const ok = await handleTradeAi({ op: 'paper_schedule_save', enabled: true, intervalMin: 60, assets: ['sol', 'eth', 'jup', 'bonk'] }, d)
    expect(ok.status).toBe(200)
    expect((ok.body.schedule as { assets: string[] }).assets).toEqual(['SOL', 'ETH', 'JUP'])
    expect(ok.body.executesRealFunds).toBe(false)
    const noPaper = deps({ ...ALL5, VERTAL_TRADE_PAPER: 'false' })
    expect((await handleTradeAi({ op: 'paper_schedule_get' }, noPaper.d)).status).toBe(404)
  })
  it('tick do cron: roda só o que venceu, uma vez (compare-and-set), via paper_tick; kill switch e flag desligado param tudo', async () => {
    const p5 = memoryPhase5Store()
    await p5.saveSchedule({ user_id: UID, enabled: true, interval_min: 60, assets: ['SOL'], next_run_at: new Date(T0 - 1000).toISOString(), last_run_at: null, last_status: null, updated_at: '' })
    await p5.saveSchedule({ user_id: OTHER, enabled: true, interval_min: 60, assets: ['ETH'], next_run_at: new Date(T0 + 3600_000).toISOString(), last_run_at: null, last_status: null, updated_at: '' })
    const calls: Array<{ u: string; b: Record<string, unknown> }> = []
    const runFor = async (u: string, b: Record<string, unknown>) => { calls.push({ u, b }); return { status: 200, body: {} } }
    const out = await runScheduledTick({ env: ALL5, p5, now: () => T0, runFor })
    expect(calls).toEqual([{ u: UID, b: { op: 'paper_tick', assets: ['SOL'], scheduled: true } }])
    expect((out.paper as { due: number }).due).toBe(1)
    await runScheduledTick({ env: ALL5, p5, now: () => T0, runFor })
    expect(calls.filter((c) => c.b.op === 'paper_tick').length).toBe(1) // já reprogramado
    expect(await runScheduledTick({ env: { ...ALL5, VERTAL_TRADE_KILL_SWITCH: 'true' }, p5, now: () => T0 + 7200_000, runFor })).toEqual({ skipped: 'kill_switch' })
    const off = await runScheduledTick({ env: { ...ALL5, VERTAL_TRADE_SCHEDULED_PAPER: 'false', VERTAL_TRADE_ALERT_EMAIL: 'false' }, p5, now: () => T0 + 7200_000, runFor })
    expect(off).toEqual({ paper: null, alerts: null })
  })
  it('cron: chave curta ou errada = recusado', () => {
    const key = 'k'.repeat(40)
    expect(cronAuthorized({}, key)).toBe(false)
    expect(cronAuthorized({ VERTAL_TRADE_CRON_KEY: 'curta' }, 'curta')).toBe(false)
    expect(cronAuthorized({ VERTAL_TRADE_CRON_KEY: key }, 'k'.repeat(39) + 'j')).toBe(false)
    expect(cronAuthorized({ VERTAL_TRADE_CRON_KEY: key }, null)).toBe(false)
    expect(cronAuthorized({ VERTAL_TRADE_CRON_KEY: key }, key)).toBe(true)
  })
})

describe('Fase 5 · Trade Chat: quantidade ambígua (achado no smoke da Fase 4)', () => {
  it('"compra 5 USDC de ETH" não vira "pagar 5 ETH": recusa com ambiguous_amount', async () => {
    const r = await chatToIntent('compra 5 USDC de ETH na Base Sepolia', undefined, 'pt')
    expect(r).toMatchObject({ ok: false, error: 'ambiguous_amount' })
    const ai = await chatToIntent('compra 5 USDC de ETH na Base Sepolia', async () => ({ content: '{"intent":"trade","chain":"base-sepolia","side":"buy","asset":"USDC","amount":"5","slippageBps":50}', label: 'x' }) as never, 'pt')
    expect(ai).toMatchObject({ ok: false, error: 'ambiguous_amount', source: 'ai' })
  })
  it('pedidos claros continuam iguais', async () => {
    expect(await chatToIntent('compra USDC com 0,1 SOL', undefined, 'pt')).toMatchObject({ ok: true, intent: { chain: 'solana-devnet', asset: 'USDC', amount: '0.1' } })
    expect(await chatToIntent('compra USDC com 0,001 ETH na base sepolia', undefined, 'pt')).toMatchObject({ ok: true, intent: { chain: 'base-sepolia', amount: '0.001' } })
    expect(amountUnitMismatch('vende 10 USDC na devnet', { chain: 'solana-devnet', side: 'sell', asset: 'USDC', amount: '10', slippageBps: 50 })).toBe(false)
    expect(amountUnitMismatch('sell 0.1 SOL for USDC on devnet', { chain: 'solana-devnet', side: 'sell', asset: 'USDC', amount: '0.1', slippageBps: 50 })).toBe(true)
  })
  it('Trade Chat no servidor: 422 ambiguous_amount', async () => {
    const { d } = deps({ ...ALL5, VERTAL_TRADE_CHAT: 'true' })
    const r = await handleTradeAi({ op: 'chat_intent', text: 'compra 5 USDC de ETH na Base Sepolia', lang: 'pt' }, d)
    expect(r.status).toBe(422)
    expect(r.body.error).toBe('ambiguous_amount')
  })
})
