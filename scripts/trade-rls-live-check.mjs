#!/usr/bin/env node
// Vertal Trade AI · conferência AO VIVO do RLS das tabelas trade_* (só leitura; não grava nada).
// Uso: SB=https://<ref>.supabase.co ANON=<anon key> TOK2=<jwt de uma conta FORA do beta> node scripts/trade-rls-live-check.mjs
// Para cada tabela: anon não lê nada; a outra conta só vê linhas dela (normalmente zero). Tabela inexistente = "não aplicada".
// O lado do catálogo (privilégios e políticas) está em scripts/trade-rls-live-check.sql (rodar como admin, só SELECT).
const { SB, ANON, TOK2 } = process.env
if (!SB || !ANON || !TOK2) { console.error('faltam SB, ANON ou TOK2'); process.exit(2) }
const TABLES = [
  'trade_users', 'trade_wallet_links', 'trade_proposals', 'trade_approvals', 'trade_transactions', 'trade_events', 'trade_fees',
  'trade_wallet_addresses', 'trade_paper_accounts', 'trade_paper_fills', 'trade_alerts', 'trade_alert_notifications', 'trade_backtest_runs',
  'trade_track_record', 'trade_rate_limits', 'trade_metrics', 'trade_beta_access', 'trade_admin_audit', 'trade_notify_prefs',
  'trade_notify_log', 'trade_onboarding', 'trade_paper_schedules',
]
const sub = JSON.parse(Buffer.from(TOK2.split('.')[1], 'base64url').toString()).sub
const get = async (t, tok) => {
  const r = await fetch(`${SB}/rest/v1/${t}?select=*&limit=50`, { headers: { apikey: ANON, authorization: `Bearer ${tok}` } })
  let body = null; try { body = await r.json() } catch { /* vazio */ }
  return { status: r.status, body }
}
let fail = 0
for (const t of TABLES) {
  const a = await get(t, ANON), o = await get(t, TOK2)
  const missing = [a, o].some((x) => x.status === 404 || x.body?.code === 'PGRST205' || x.body?.code === '42P01')
  if (missing) { console.log(`${t.padEnd(28)} não aplicada`); continue }
  const anonOk = a.status === 401 || a.status === 403 || (a.status === 200 && Array.isArray(a.body) && a.body.length === 0)
  const otherRows = Array.isArray(o.body) ? o.body : []
  const otherOk = (o.status === 200 && otherRows.every((r) => !('user_id' in r) || r.user_id === sub)) || o.status === 401 || o.status === 403
  if (!anonOk || !otherOk) fail++
  console.log(`${t.padEnd(28)} anon=${a.status}${Array.isArray(a.body) ? `/${a.body.length}` : ''} ${anonOk ? 'ok' : 'FALHA'} · outra conta=${o.status}/${otherRows.length} ${otherOk ? 'ok' : 'FALHA'}`)
}
process.exit(fail ? 1 : 0)
