// Vertal Trade AI · Fase 7 (front). Cada painel só aparece com o flag do servidor (status.phase7). Os dois só LEEM:
// a conferência na rede é feita pelo servidor (RPC/Horizon públicos) e o painel admin só soma e exporta.
import { useEffect, useState } from 'react'
import { callTrade } from '@/lib/vertalTrade/client'
import { downloadCsv } from '@/lib/vertalTrade/csv'
import type { TradeLang } from '@/lib/vertalTrade/i18n'
import { formatBaseUnits, TRADE_P7_UI } from '@/lib/vertalTrade/i18nPhase7'
import { CHAIN_NAMES, type TradeChainKey } from '@/lib/vertalTrade/phase2'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any

const card = 'rounded-2xl border border-border bg-card p-5'
const label = 'text-xs font-medium uppercase tracking-wide text-muted-foreground'
const btn = 'inline-flex min-h-11 items-center justify-center rounded-full px-5 text-sm font-medium transition-colors disabled:opacity-50'
const btnPrimary = `${btn} bg-foreground text-background hover:opacity-90`
const btnGhost = `${btn} border border-border hover:bg-muted`
const short = (a: string) => (a && a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-5)}` : a)
const chainName = (k: string) => CHAIN_NAMES[k as TradeChainKey] ?? k

const EXPLORER_TX: Record<string, (h: string) => string> = {
  'base-sepolia': (h) => `https://sepolia.basescan.org/tx/${h}`,
  'stellar-testnet': (h) => `https://stellar.expert/explorer/testnet/tx/${h}`,
  'solana-devnet': (h) => `https://explorer.solana.com/tx/${h}?cluster=devnet`,
  'kaia-kairos': (h) => `https://kairos.kaiascan.io/tx/${h}`,
}

/** Selo do status na rede: cor só para o que importa (conferida / não confere). */
export function ReceiptBadge({ status, lang }: { status: string; lang: TradeLang }) {
  const t = TRADE_P7_UI[lang]
  const tone = status === 'verified' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
    : status === 'mismatch' ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'bg-muted text-muted-foreground'
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs ${tone}`} data-testid={`vt-p7-badge-${status}`}>{(t.status as Record<string, string>)[status] ?? status}</span>
}

function ReceiptsTable({ rows, lang }: { rows: Any[]; lang: TradeLang }) {
  const t = TRADE_P7_UI[lang]
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead><tr className="text-xs text-muted-foreground">
          <th className="py-2 pr-3 font-normal">{t.receipts.when}</th><th className="pr-3 font-normal">{t.receipts.chain}</th><th className="pr-3 font-normal">{t.receipts.fee}</th>
          <th className="pr-3 font-normal">{t.receipts.to}</th><th className="pr-3 font-normal">{t.receipts.tx}</th><th className="pr-3 font-normal">{t.receipts.status}</th><th className="font-normal">{t.receipts.how}</th>
        </tr></thead>
        <tbody>{rows.map((r) => {
          const link = EXPLORER_TX[r.chain]?.(r.tx_hash)
          return (
            <tr key={r.proposal_id} className="border-t border-border align-top">
              <td className="py-2 pr-3 tabular-nums text-muted-foreground">{new Date(r.created_at).toLocaleString(lang === 'en' ? 'en-US' : lang === 'es' ? 'es' : 'pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
              <td className="pr-3">{chainName(r.chain)}</td>
              <td className="pr-3 tabular-nums">{formatBaseUnits(r.fee_base, r.decimals, lang)} {r.asset}</td>
              <td className="pr-3 font-mono text-xs" title={r.recipient}>{short(r.recipient)}</td>
              <td className="pr-3 font-mono text-xs">{link ? <a className="underline underline-offset-2" href={link} target="_blank" rel="noreferrer">{short(r.tx_hash)}</a> : short(r.tx_hash)}</td>
              <td className="pr-3"><ReceiptBadge status={r.status} lang={lang} /></td>
              <td className="text-xs text-muted-foreground">{(t.method as Record<string, string>)[r.method] ?? r.method}</td>
            </tr>)
        })}</tbody>
      </table>
    </div>
  )
}

// ─────────── Recibos da taxa (conta do usuário) ───────────
export function FeeReceiptsTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_P7_UI[lang]
  const [rows, setRows] = useState<Any[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const load = async () => {
    const r = await callTrade<Any>('fee_receipts')
    if (!r.ok) { setErr(r.error === 'migration_pending' ? t.errors.migration : t.errors.generic); setRows([]); return }
    setRows(r.data.receipts ?? [])
  }
  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const run = async () => {
    setBusy(true); setErr(null)
    const r = await callTrade<Any>('fee_reconcile')
    setBusy(false)
    if (!r.ok) { setErr(r.error === 'migration_pending' ? t.errors.migration : t.errors.generic); return }
    await load()
  }
  return (
    <div className="space-y-4" data-testid="vt-p7-receipts">
      <div className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl"><h2 className="text-base font-medium">{t.receipts.title}</h2><p className="mt-1 text-sm text-muted-foreground">{t.receipts.lead}</p></div>
          <button className={btnPrimary} disabled={busy} onClick={() => void run()}>{busy ? t.receipts.running : t.receipts.run}</button>
        </div>
      </div>
      {err && <p className="text-sm text-destructive">{err}</p>}
      {rows && (rows.length ? <div className={card}><ReceiptsTable rows={rows} lang={lang} /></div> : <p className="text-sm text-muted-foreground">{t.receipts.empty}</p>)}
    </div>
  )
}

// ─────────── Painel de taxas (só admin) ───────────
export function AdminFeesTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_P7_UI[lang]
  const [data, setData] = useState<Any>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = async () => {
    setBusy('load'); setErr(null)
    const r = await callTrade<Any>('admin_fees')
    setBusy(null)
    if (!r.ok) { setErr(r.error === 'migration_pending' ? t.errors.migration : t.errors.generic); return }
    setData(r.data)
  }
  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const csv = async () => {
    setBusy('csv')
    const r = await callTrade<Any>('admin_fees_csv')
    setBusy(null)
    if (r.ok && typeof r.data.csv === 'string') downloadCsv(String(r.data.filename ?? 'vertal-trade-fees.csv'), r.data.csv)
    else setErr(t.errors.generic)
  }
  const reconcile = async () => {
    setBusy('rec')
    await callTrade<Any>('fee_reconcile')
    await load()
  }
  const rows: Any[] = data?.byChain ?? []
  return (
    <div className="space-y-4" data-testid="vt-p7-admin">
      <div className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl"><h2 className="text-base font-medium">{t.admin.title}</h2><p className="mt-1 text-sm text-muted-foreground">{t.admin.lead}</p></div>
          <div className="flex flex-wrap gap-2">
            <button className={btnGhost} disabled={!!busy} onClick={() => void reconcile()}>{t.admin.reconcile}</button>
            <button className={btnGhost} disabled={!!busy} onClick={() => void load()}>{t.admin.refresh}</button>
            <button className={btnPrimary} disabled={!!busy || !rows.length} onClick={() => void csv()} data-testid="vt-p7-csv">{t.admin.csv}</button>
          </div>
        </div>
      </div>
      {err && <p className="text-sm text-destructive">{err}</p>}
      {data && !rows.length && <p className="text-sm text-muted-foreground">{t.admin.empty}</p>}
      {rows.length > 0 && (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full text-left text-sm" data-testid="vt-p7-bychain">
            <thead><tr className="text-xs text-muted-foreground">
              <th className="py-2 pr-4 font-normal">{t.receipts.chain}</th><th className="pr-4 font-normal">{t.admin.asset}</th>
              <th className="pr-4 text-right font-normal">{t.admin.verified}</th><th className="pr-4 text-right font-normal">{t.admin.pending}</th><th className="text-right font-normal">{t.admin.problems}</th>
            </tr></thead>
            <tbody>{rows.map((a) => (
              <tr key={`${a.chain}-${a.asset}`} className="border-t border-border">
                <td className="py-2 pr-4">{chainName(a.chain)}</td><td className="pr-4">{a.asset}</td>
                <td className="pr-4 text-right tabular-nums">{formatBaseUnits(a.verified.base, a.decimals, lang)} <span className="text-xs text-muted-foreground">· {a.verified.count} {t.admin.ops}</span></td>
                <td className="pr-4 text-right tabular-nums">{formatBaseUnits(a.pending.base, a.decimals, lang)} <span className="text-xs text-muted-foreground">· {a.pending.count}</span></td>
                <td className={`text-right tabular-nums ${a.problems.count ? 'text-rose-600 dark:text-rose-300' : 'text-muted-foreground'}`}>{a.problems.count}</td>
              </tr>))}</tbody>
          </table>
        </div>)}
      {data?.recent?.length > 0 && (
        <div className={card}><div className={`${label} mb-3`}>{t.admin.recent}</div><ReceiptsTable rows={data.recent} lang={lang} /></div>)}
    </div>
  )
}
