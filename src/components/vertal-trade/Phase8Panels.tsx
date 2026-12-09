// Vertal Trade AI · Fase 8 (front). Cada painel só aparece com o flag do servidor (status.phase8). Só testnet.
// Nada aqui pede chave privada ou semente: o vínculo é assinatura de mensagem na carteira e a revogação de permissão é uma
// transação montada pelo servidor SEM assinatura, que o usuário assina na MetaMask.
import { useEffect, useState } from 'react'
import { callTrade } from '@/lib/vertalTrade/client'
import { downloadCsv } from '@/lib/vertalTrade/csv'
import type { TradeLang } from '@/lib/vertalTrade/i18n'
import { TRADE_P8_UI } from '@/lib/vertalTrade/i18nPhase8'
import { humanRejection } from '@/lib/vertalTrade/humanReasons'
import { buildGuide, GUIDE_UI, type GuideChain, WALLET_SITES } from '@/lib/vertalTrade/walletGuide'
import { CHAIN_NAMES, ensureEvmTestnet, type TradeChainKey } from '@/lib/vertalTrade/phase2'
import { findMetaMask } from '@/lib/vertalWallet/eip6963'
import { discoverSolanaWallets } from '@/lib/vertalTrade/solanaWallets'
import { formatBaseUnits } from '@/lib/vertalTrade/i18nPhase7'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any

const card = 'rounded-2xl border border-border bg-card p-5'
const label = 'text-xs font-medium uppercase tracking-wide text-muted-foreground'
const btn = 'inline-flex min-h-11 items-center justify-center rounded-full px-5 text-sm font-medium transition-colors disabled:opacity-50'
const btnPrimary = `${btn} bg-foreground text-background hover:opacity-90`
const btnGhost = `${btn} border border-border hover:bg-muted`
const short = (a: string) => (a && a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-5)}` : a)
const chainName = (k: string) => CHAIN_NAMES[k as TradeChainKey] ?? k
const locale = (lang: TradeLang) => (lang === 'en' ? 'en-US' : lang === 'es' ? 'es' : 'pt-BR')

// ───────────────────────────── motivo da recusa (ProposalCard) ─────────────────────────────

export function HumanRejectionNote({ p, lang, onGuide }: { p: Any; lang: TradeLang; onGuide?: () => void }) {
  const r = humanRejection(p, lang)
  if (!r) return null
  return (
    <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/5 p-3 text-sm" data-testid="vt-p8-rejection" data-code={r.codes.join(',')}>
      <p className="font-medium text-rose-700 dark:text-rose-300">{r.title}</p>
      <ul className="mt-1 list-disc pl-5 text-rose-700/90 dark:text-rose-300/90">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
      {r.needsFaucet && r.faucetHint ? (
        <p className="mt-2 text-xs text-muted-foreground">{onGuide ? <button className="underline underline-offset-2" onClick={onGuide}>{r.faucetHint}</button> : r.faucetHint}</p>
      ) : null}
    </div>
  )
}

// ───────────────────────────── guia das carteiras de teste ─────────────────────────────

export function WalletGuideCard({ lang, status, balances, onRefresh }: { lang: TradeLang; status: Any; balances: Any; onRefresh?: () => void }) {
  const g = GUIDE_UI[lang]
  const [installed, setInstalled] = useState<Record<GuideChain, boolean | null>>({ 'solana-devnet': null, 'base-sepolia': null, 'stellar-testnet': null })
  useEffect(() => {
    let alive = true
    void (async () => {
      const sol = await discoverSolanaWallets().then((w) => w.length > 0).catch(() => null)
      const mm = await findMetaMask().then((m) => !!m).catch(() => null)
      const fr = typeof window !== 'undefined' ? (('freighterApi' in window) || ('freighter' in window) ? true : null) : null
      if (alive) setInstalled({ 'solana-devnet': sol, 'base-sepolia': mm, 'stellar-testnet': fr })
    })()
    return () => { alive = false }
  }, [])
  const stellarOn = !!(status?.chains as Any[] | undefined)?.find((c) => c.key === 'stellar-testnet')?.enabled
  const rows: Array<{ chain: GuideChain; addr: string | null }> = [
    { chain: 'solana-devnet', addr: status?.wallets?.solana?.address ?? null },
    { chain: 'base-sepolia', addr: status?.wallets?.evm?.address ?? null },
    ...(stellarOn ? [{ chain: 'stellar-testnet' as GuideChain, addr: status?.wallets?.stellar?.address ?? null }] : []),
  ]
  return (
    <section className={`${card} mb-6`} data-testid="vt-p8-wallet-guide">
      <h2 className={label}>{g.title}</h2>
      <p className="mt-2 text-sm text-muted-foreground">{g.lead}</p>
      <p className="mt-1 text-xs text-muted-foreground">{g.never}</p>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        {rows.map(({ chain, addr }) => {
          const r = buildGuide({ chain, installed: installed[chain], linkedAddress: addr, balances: balances?.[chain] })
          const tx = g.chains[chain]
          return (
            <div key={chain} className="rounded-xl border border-border p-4" data-testid={`vt-p8-guide-${chain}`}>
              <h3 className="text-sm font-medium">{tx.title}</h3>
              <ol className="mt-2 space-y-1 text-sm">
                {r.steps.map((s) => (
                  <li key={s.key} className="flex items-start gap-2">
                    <span className={`mt-0.5 inline-flex shrink-0 rounded-full px-2 text-[11px] ${s.state === 'done' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : s.state === 'todo' ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'bg-muted text-muted-foreground'}`}>{g.state[s.state]}</span>
                    <span>{tx[s.key]}</span>
                  </li>
                ))}
              </ol>
              {r.ready ? <p className="mt-3 text-xs text-emerald-700 dark:text-emerald-300">{g.ready}</p> : null}
              {r.needsFunds ? <p className="mt-3 text-xs font-medium text-amber-700 dark:text-amber-300" data-testid="vt-p8-needs-funds">{g.needsFunds}</p> : null}
              <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                {(r.steps[0].state !== 'done' ? WALLET_SITES[chain] : []).map((l) => <a key={l.url} className="underline underline-offset-2" href={l.url} target="_blank" rel="noreferrer">{l.label}</a>)}
                {r.faucets.map((l) => <a key={l.url} className="underline underline-offset-2" href={l.url} target="_blank" rel="noreferrer">{l.label}</a>)}
              </div>
            </div>
          )
        })}
      </div>
      {onRefresh ? <button className={`${btnGhost} mt-4`} onClick={onRefresh}>{g.refresh}</button> : null}
    </section>
  )
}

// ───────────────────────────── histórico unificado ─────────────────────────────

export function UnifiedHistoryTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_P8_UI[lang]
  const [chain, setChain] = useState('')
  const [rows, setRows] = useState<Any[] | null>(null)
  const [verdicts, setVerdicts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const load = async (c = chain) => {
    setErr(null)
    const r = await callTrade<Any>('history_unified', c ? { chain: c } : {})
    if (!r.ok) { setErr(t.errors.generic); setRows([]); return }
    setRows(r.data.rows ?? [])
  }
  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const csv = async () => {
    const r = await callTrade<Any>('history_unified_csv', chain ? { chain } : {})
    if (r.ok) downloadCsv(`vertal-trade-historico-${new Date().toISOString().slice(0, 10)}.csv`, String(r.data.csv ?? '')); else setErr(t.errors.generic)
  }
  const check = async () => {
    setBusy(true); setErr(null)
    const r = await callTrade<Any>('history_integrity', chain ? { chain } : {})
    setBusy(false)
    if (!r.ok) { setErr(t.errors.generic); return }
    const v: Record<string, string> = {}
    for (const x of r.data.results ?? []) v[x.id] = x.verdict
    setVerdicts(v)
  }
  const chains = [...new Set((rows ?? []).map((r) => r.chain))]
  return (
    <section className={card} data-testid="vt-p8-unified">
      <h2 className={label}>{t.unified.title}</h2>
      <p className="mt-2 text-sm text-muted-foreground">{t.unified.lead}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <select className="min-h-11 rounded-full border border-border bg-background px-4 text-sm" value={chain} onChange={(e) => { setChain(e.target.value); void load(e.target.value) }} aria-label={t.unified.chain}>
          <option value="">{t.unified.all}</option>
          {chains.map((c) => <option key={c} value={c}>{chainName(c)}</option>)}
        </select>
        <button className={btnGhost} onClick={csv}>{t.unified.csv}</button>
        <button className={btnPrimary} disabled={busy} onClick={check}>{busy ? t.unified.checking : t.unified.check}</button>
      </div>
      {err ? <p className="mt-3 text-sm text-rose-600">{err}</p> : null}
      {rows && !rows.length ? <p className="mt-4 text-sm text-muted-foreground">{t.unified.empty}</p> : null}
      {rows && rows.length ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="text-xs text-muted-foreground">
              <th className="py-2 pr-3 font-normal">{t.unified.when}</th><th className="pr-3 font-normal">{t.unified.chain}</th><th className="pr-3 font-normal">{t.unified.op}</th>
              <th className="pr-3 font-normal">{t.unified.state}</th><th className="pr-3 font-normal">{t.unified.fee}</th><th className="pr-3 font-normal">{t.unified.receipt}</th>
              <th className="pr-3 font-normal">{t.unified.tx}</th><th className="font-normal">{t.unified.integrity}</th>
            </tr></thead>
            <tbody>{rows.map((r) => {
              const v = verdicts[r.id]
              return (
                <tr key={r.id} className="border-t border-border align-top" data-testid="vt-p8-row">
                  <td className="py-2 pr-3 tabular-nums text-muted-foreground">{new Date(r.createdAt).toLocaleString(locale(lang), { dateStyle: 'short', timeStyle: 'short' })}</td>
                  <td className="pr-3">{chainName(r.chain)}</td>
                  <td className="pr-3">{[r.side, r.amount, r.asset].filter(Boolean).join(' ')}</td>
                  <td className="pr-3">{t.states[r.state] ?? r.state}</td>
                  <td className="pr-3">{r.fee ? (t.feeStatus[r.fee.status] ?? r.fee.status) : t.unified.feeNone}</td>
                  <td className="pr-3 text-xs">{r.fee?.status === 'collected' ? (r.receipt?.status ?? t.unified.receiptPending) : '—'}</td>
                  <td className="pr-3 font-mono text-xs">{r.explorerTx ? <a className="underline underline-offset-2" href={r.explorerTx} target="_blank" rel="noreferrer">{short(r.txHash)}</a> : '—'}</td>
                  <td className={`text-xs ${v === 'mismatch' ? 'font-medium text-rose-600' : v === 'ok' ? 'text-emerald-700 dark:text-emerald-300' : 'text-muted-foreground'}`}>{v ? (t.verdict[v] ?? v) : ''}</td>
                </tr>)
            })}</tbody>
          </table>
        </div>
      ) : null}
    </section>
  )
}

// ───────────────────────────── permissões de tokens ─────────────────────────────

export function PermissionsTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_P8_UI[lang]
  const [data, setData] = useState<Any | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [extra, setExtra] = useState<string[]>([])
  const [input, setInput] = useState('')
  const scan = async (spenders = extra) => {
    setBusy('scan'); setMsg(null)
    const r = await callTrade<Any>('allowances', { spenders })
    setBusy(null)
    if (!r.ok) { setMsg(r.error === 'wallet_not_connected' ? t.perms.noWallet : t.errors.generic); setData(null); return }
    setData(r.data)
  }
  const revoke = async (it: Any) => {
    const key = `${it.chain}|${it.tokenAddress}|${it.spender}`
    setBusy(key); setMsg(null)
    try {
      const r = await callTrade<Any>('revoke_propose', { chain: it.chain, token: it.tokenAddress, spender: it.spender })
      if (!r.ok) { setMsg(r.error === 'nothing_to_revoke' ? t.errors.nothing : t.errors.generic); return }
      if (r.data.simulation && r.data.simulation.ok === false) setMsg(t.perms.simFail)
      const tx = r.data.unsignedTx
      const mm = await findMetaMask()
      if (!mm) { setMsg(t.errors.wallet); return }
      await ensureEvmTestnet(mm, Number(tx.chainId))
      await mm.request({ method: 'eth_sendTransaction', params: [{ from: tx.from, to: tx.to, data: tx.data, value: tx.value }] })
      setMsg(t.perms.revoked)
    } catch {
      setMsg(t.errors.generic)
    } finally {
      setBusy(null)
    }
  }
  const add = () => {
    const a = input.trim()
    if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return
    const next = [...new Set([...extra, a])].slice(0, 5)
    setExtra(next); setInput(''); void scan(next)
  }
  return (
    <section className={card} data-testid="vt-p8-permissions">
      <h2 className={label}>{t.perms.title}</h2>
      <p className="mt-2 text-sm text-muted-foreground">{t.perms.lead}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className={btnPrimary} disabled={!!busy} onClick={() => scan()}>{busy === 'scan' ? t.perms.scanning : t.perms.scan}</button>
        <input className="min-h-11 flex-1 rounded-full border border-border bg-background px-4 font-mono text-xs" placeholder={t.perms.custom} value={input} onChange={(e) => setInput(e.target.value)} />
        <button className={btnGhost} onClick={add}>{t.perms.add}</button>
      </div>
      {msg ? <p className="mt-3 text-sm text-muted-foreground" data-testid="vt-p8-perm-msg">{msg}</p> : null}
      {data?.suspiciousList === 'unavailable' ? <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">{t.perms.listOff}</p> : null}
      {data && !data.items?.length ? <p className="mt-4 text-sm text-muted-foreground">{t.perms.none}</p> : null}
      {data?.items?.length ? (
        <ul className="mt-4 space-y-3">
          {data.items.map((it: Any) => {
            const key = `${it.chain}|${it.tokenAddress}|${it.spender}`
            return (
              <li key={key} className={`rounded-xl border p-4 ${it.suspicious ? 'border-rose-500/50' : 'border-border'}`} data-testid="vt-p8-allowance">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-sm font-medium">{it.token} · {chainName(it.chain)}</span>
                  <span className="text-sm tabular-nums">{it.unlimited ? t.perms.unlimited : `${formatBaseUnits(it.amountBase, it.decimals, lang)} ${it.token}`}</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{t.perms.spender}: <span className="font-mono" title={it.spender}>{short(it.spender)}</span> · {t.perms.labels[it.spenderLabel] ?? it.spenderLabel}</p>
                {it.suspicious ? <p className="mt-2 text-xs font-medium text-rose-600">{t.perms.suspicious}</p> : null}
                <button className={`${btnGhost} mt-3`} disabled={!!busy} onClick={() => revoke(it)}>{busy === key ? t.perms.revoking : t.perms.revoke}</button>
              </li>
            )
          })}
        </ul>
      ) : null}
    </section>
  )
}
