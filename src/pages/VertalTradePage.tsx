// Vertal Trade AI — módulo dentro do Vertal Chat (/trade). Desligado por padrão (VITE_VERTAL_TRADE) e, ligado,
// só abre para quem o servidor libera. Carteira não custodial; agentes analisam; o usuário aprova e assina tudo.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, ShieldCheck } from 'lucide-react'
import { preferredUiLang } from '@/lib/vertalUiLang'
import { isVertalTradeEnabled, newIdempotencyKey, p4TabOn, p5TabOn, p6TabOn, p7TabOn, p8TabOn, parseTradePrompt, TRADE_P3_TABS, TRADE_P4_TABS, TRADE_P5_TABS, TRADE_P6_TABS, TRADE_P7_TABS, TRADE_P8_TABS, TRADE_TABS, tabFromSearch, type TradeTab } from '@/lib/vertalTrade/config'
import { callTrade, ensureBaseSepolia, fmtPct, fmtUsd, useVertalTradeAccess } from '@/lib/vertalTrade/client'
import { feeLegText, TRADE_UI, tradeError, tradeLang, type TradeLang } from '@/lib/vertalTrade/i18n'
import { connectWallet, discoverSolanaWallets, kindOf, signAndSend, signLinkMessage, type StdWallet } from '@/lib/vertalTrade/solanaWallets'
import { connectWithSiwe } from '@/lib/vertalWallet/client'
import { findMetaMask } from '@/lib/vertalWallet/eip6963'
import { CHAIN_ASSETS, CHAIN_NAMES, ensureEvmTestnet, isCkbTestnetAddress, PHASE7_EVM_CHAINS, type TradeChainKey } from '@/lib/vertalTrade/phase2'
import { freighterAddress, freighterNetworkPassphrase, freighterSign, submitToHorizon } from '@/lib/vertalTrade/freighter'
import { CandleChart, OrderBookView } from '@/components/vertal-trade/TradeCharts'
import { AlertsTab, LabTab, MonitorTab, PaperTab, PortfolioTab } from '@/components/vertal-trade/Phase3Panels'
import { TRADE_P3_UI } from '@/lib/vertalTrade/i18nPhase3'
import { IntelTab, RobustnessTab, TrackRecordTab, TradeChatAi } from '@/components/vertal-trade/Phase4Panels'
import { TRADE_P4_UI } from '@/lib/vertalTrade/i18nPhase4'
import { AdminBetaConsole, MetricsTabSection, NotifySettings, PaperScheduleCard, TradeOnboarding } from '@/components/vertal-trade/Phase5Panels'
import { useBrowserNotices } from '@/lib/vertalTrade/notices'
import { TRADE_P5_UI } from '@/lib/vertalTrade/i18nPhase5'
import { TRADE_P6_UI } from '@/lib/vertalTrade/i18nPhase6'
import { DevnetSwapTab, LeaderboardTab, ResearchTab, RiskTab, SourceHealthSection } from '@/components/vertal-trade/Phase6Panels'
import { AdminFeesTab, FeeReceiptsTab } from '@/components/vertal-trade/Phase7Panels'
import { TRADE_P7_UI } from '@/lib/vertalTrade/i18nPhase7'
import { HumanRejectionNote, PermissionsTab, UnifiedHistoryTab, WalletGuideCard } from '@/components/vertal-trade/Phase8Panels'
import { TRADE_P8_UI } from '@/lib/vertalTrade/i18nPhase8'
import { TRADE_MOBILE_CSS } from '@/lib/vertalTrade/mobile'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any

const card = 'rounded-2xl border border-border bg-card p-5'
const label = 'text-xs font-medium uppercase tracking-wide text-muted-foreground'
const btn = 'inline-flex items-center justify-center rounded-full px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50'
const btnPrimary = `${btn} bg-foreground text-background hover:opacity-90`
const btnGhost = `${btn} border border-border hover:bg-muted`

export default function VertalTradePage({ enabledOverride }: { enabledOverride?: boolean }) {
  const access = useVertalTradeAccess(enabledOverride ?? (isVertalTradeEnabled() ? undefined : false))
  const lang = tradeLang(preferredUiLang())
  const t = TRADE_UI[lang]
  const loc = useLocation()
  const nav = useNavigate()
  const tab = tabFromSearch(loc.search)
  const [status, setStatus] = useState<Any>(null)
  const [pending, setPending] = useState<Any>(null)

  const loadStatus = useCallback(async () => {
    const r = await callTrade<Any>('status')
    if (r.ok) setStatus(r.data)
  }, [])
  useEffect(() => { if (access === 'allowed') void loadStatus() }, [access, loadStatus])
  // Fase 5: avisos do navegador (opt-in) e acabamento mobile — só com os flags do servidor
  const [notifyPrefs, setNotifyPrefs] = useState<Any>(null)
  const onNotifyPrefs = useCallback((p: Any) => setNotifyPrefs(p), [])
  useBrowserNotices(lang, !!status?.phase5?.alertNotify && !!notifyPrefs?.browser)
  const mobileUi = !!status?.phase5?.mobileUi
  useEffect(() => {
    if (!mobileUi || typeof document === 'undefined') return
    const el = document.querySelector('[data-vt-mobile] [role="tab"][aria-selected="true"]') as HTMLElement | null
    el?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: 'smooth' })
  }, [mobileUi, tab])

  if (access === 'checking') return <div className="p-10 text-sm text-muted-foreground">…</div>
  if (access !== 'allowed') {
    return (
      <div className="mx-auto max-w-xl p-10">
        <p className="text-sm text-muted-foreground">{lang === 'en' ? 'Vertal Trade AI is not enabled for this account.' : lang === 'es' ? 'Vertal Trade AI no está habilitado para esta cuenta.' : 'O Vertal Trade AI não está liberado para esta conta.'}</p>
        <Link to="/creative/chat" className="mt-4 inline-block text-sm underline">Vertal Chat</Link>
      </div>
    )
  }
  const go = (x: TradeTab) => nav(`/trade?tab=${x}`)

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-6 sm:px-6" data-testid="vertal-trade" {...(mobileUi ? { 'data-vt-mobile': 'v2' } : {})}>
      {mobileUi ? <style>{TRADE_MOBILE_CSS}</style> : null}
      {status?.phase5?.onboarding ? <TradeOnboarding lang={lang} /> : null}
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link to="/creative/chat" className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3 w-3" />Vertal Chat</Link>
          <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">{t.subtitle}</p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="rounded-full border border-border px-2.5 py-1 text-muted-foreground">{t.testnet}</span>
          {status?.killSwitch ? <span className="rounded-full bg-rose-500/10 px-2.5 py-1 text-rose-600">{t.security.killOn}</span> : null}
        </div>
      </header>
      <nav className="mb-6 flex gap-1 overflow-x-auto border-b border-border" role="tablist">
        {TRADE_TABS.map((x) => (
          <button key={x} role="tab" aria-selected={tab === x} onClick={() => go(x)}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm ${tab === x ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            {t.tabs[x]}
          </button>
        ))}
        {/* Fase 3: cada aba só aparece se o servidor ligar o recurso (status.phase3) */}
        {TRADE_P3_TABS.filter((x) => status?.phase3?.[x.flag]).map(({ tab: x }) => (
          <button key={x} role="tab" aria-selected={tab === x} onClick={() => go(x)}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm ${tab === x ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            {TRADE_P3_UI[lang].tabs[x]}
          </button>
        ))}
        {/* Fase 4: idem (status.phase4) */}
        {TRADE_P4_TABS.filter((x) => p4TabOn(x.tab, status?.phase4)).map(({ tab: x }) => (
          <button key={x} role="tab" aria-selected={tab === x} onClick={() => go(x)}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm ${tab === x ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            {TRADE_P4_UI[lang].tabs[x]}
          </button>
        ))}
        {/* Fase 5: console de beta, só admin (status.phase5.adminConsole + status.isAdmin) */}
        {TRADE_P5_TABS.filter((x) => p5TabOn(x, status)).map((x) => (
          <button key={x} role="tab" aria-selected={tab === x} onClick={() => go(x)}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm ${tab === x ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            {TRADE_P5_UI[lang].tabs[x]}
          </button>
        ))}
        {/* Fase 6: cada aba com o próprio flag do servidor (status.phase6) */}
        {TRADE_P6_TABS.filter((x) => p6TabOn(x.tab, status?.phase6)).map(({ tab: x }) => (
          <button key={x} role="tab" aria-selected={tab === x} onClick={() => go(x)}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm ${tab === x ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            {TRADE_P6_UI[lang].tabs[x]}
          </button>
        ))}
        {/* Fase 7: recibos (status.phase7.feeReconcile) e painel de taxas (só admin: status.phase7Admin) */}
        {TRADE_P7_TABS.filter((x) => p7TabOn(x, status)).map((x) => (
          <button key={x} role="tab" aria-selected={tab === x} onClick={() => go(x)}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm ${tab === x ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            {TRADE_P7_UI[lang].tabs[x]}
          </button>
        ))}
        {/* Fase 8: histórico unificado (status.phase8.unifiedHistory) e permissões de tokens (status.phase8.approvalsV2) */}
        {TRADE_P8_TABS.filter((x) => p8TabOn(x, status)).map((x) => (
          <button key={x} role="tab" aria-selected={tab === x} onClick={() => go(x)}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm ${tab === x ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            {TRADE_P8_UI[lang].tabs[x]}
          </button>
        ))}
      </nav>
      {tab === 'wallet' && <WalletTab lang={lang} status={status} reload={loadStatus} onProposal={(p) => { setPending(p); go('approvals') }} />}
      {tab === 'dashboard' && <DashboardTab lang={lang} />}
      {tab === 'chat' && status?.phase4?.tradeChat && <div className="mb-4"><TradeChatAi lang={lang} onProposal={(p) => { setPending(p); go('approvals') }} /></div>}
      {tab === 'chat' && <ChatTab lang={lang} onProposal={(p) => { setPending(p); go('approvals') }} />}
      {tab === 'agents' && <AgentsTab lang={lang} />}
      {tab === 'approvals' && <ApprovalsTab lang={lang} initial={pending} human={!!status?.phase8?.humanReasons} onGuide={status?.phase8?.walletGuide ? () => go('wallet') : undefined} />}
      {tab === 'history' && <HistoryTab lang={lang} />}
      {tab === 'fees' && <FeesTab lang={lang} />}
      {tab === 'networks' && <NetworksTab lang={lang} status={status} />}
      {tab === 'security' && <SecurityTab lang={lang} status={status} />}
      {tab === 'paper' && status?.phase3?.paper && <PaperTab lang={lang} />}
      {tab === 'paper' && status?.phase3?.paper && status?.phase5?.scheduledPaper && <div className="mt-4"><PaperScheduleCard lang={lang} /></div>}
      {tab === 'lab' && status?.phase3?.backtestLab && <LabTab lang={lang} />}
      {tab === 'portfolio' && status?.phase3?.portfolio && <PortfolioTab lang={lang} />}
      {tab === 'alerts' && status?.phase3?.alerts && status?.phase5?.alertNotify && <div className="mb-4"><NotifySettings lang={lang} onPrefs={onNotifyPrefs} /></div>}
      {tab === 'alerts' && status?.phase3?.alerts && <AlertsTab lang={lang} />}
      {tab === 'monitor' && status?.phase3?.securityMonitor && <MonitorTab lang={lang} />}
      {tab === 'monitor' && status?.phase3?.securityMonitor && status?.phase5?.metrics && <div className="mt-4"><MetricsTabSection lang={lang} /></div>}
      {tab === 'monitor' && status?.phase3?.securityMonitor && status?.phase6?.dataSourcesV2 && <div className="mt-4"><SourceHealthSection lang={lang} /></div>}
      {tab === 'robust' && p4TabOn('robust', status?.phase4) && <RobustnessTab lang={lang} />}
      {tab === 'intel' && p4TabOn('intel', status?.phase4) && <IntelTab lang={lang} flags={status.phase4} />}
      {tab === 'record' && p4TabOn('record', status?.phase4) && <TrackRecordTab lang={lang} />}
      {tab === 'beta' && p5TabOn('beta', status) && <AdminBetaConsole lang={lang} />}
      {tab === 'research' && p6TabOn('research', status?.phase6) && <ResearchTab lang={lang} flags={status.phase6} />}
      {tab === 'risk' && p6TabOn('risk', status?.phase6) && <RiskTab lang={lang} />}
      {tab === 'leaders' && p6TabOn('leaders', status?.phase6) && <LeaderboardTab lang={lang} />}
      {tab === 'devswap' && p6TabOn('devswap', status?.phase6) && <DevnetSwapTab lang={lang} />}
      {tab === 'receipts' && p7TabOn('receipts', status) && <FeeReceiptsTab lang={lang} />}
      {tab === 'feeadmin' && p7TabOn('feeadmin', status) && <AdminFeesTab lang={lang} />}
      {tab === 'unified' && p8TabOn('unified', status) && <UnifiedHistoryTab lang={lang} />}
      {tab === 'permissions' && p8TabOn('permissions', status) && <PermissionsTab lang={lang} />}
      <p className="mt-10 text-xs text-muted-foreground">{t.disclaimer}</p>
    </div>
  )
}

// ───────────────────────────── Carteira (home) ─────────────────────────────

function WalletTab({ lang, status, reload, onProposal }: { lang: TradeLang; status: Any; reload: () => void; onProposal: (p: Any) => void }) {
  const t = TRADE_UI[lang]
  const [balances, setBalances] = useState<Any>({})
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const sol = status?.wallets?.solana, evm = status?.wallets?.evm, xlm = status?.wallets?.stellar, ckb = status?.wallets?.ckb
  const on = (k: TradeChainKey) => !!(status?.chains as Any[] | undefined)?.find((c) => c.key === k)?.enabled
  const [ckbInput, setCkbInput] = useState('')
  const loadBalances = () => { void callTrade<Any>('balances').then((r) => r.ok && setBalances(r.data.balances ?? {})) }
  useEffect(loadBalances, [sol?.address, evm?.address, xlm?.address, ckb?.address]) // eslint-disable-line react-hooks/exhaustive-deps

  const linkSolana = async () => {
    setBusy(true); setMsg(null)
    try {
      const ws = await discoverSolanaWallets()
      if (!ws.length) { setMsg(t.wallet.noWallet); return }
      const w = ws[0]
      const acc = await connectWallet(w)
      const n = await callTrade<{ message: string }>('solana_nonce', { address: acc.address, wallet: kindOf(w.name) })
      if (!n.ok) { setMsg(tradeError(lang, n.error)); return }
      const signature = await signLinkMessage(w, acc, n.data.message)
      const v = await callTrade('solana_verify', { message: n.data.message, signature, address: acc.address, wallet: kindOf(w.name) })
      if (!v.ok) setMsg(tradeError(lang, v.error)); else reload()
    } catch { setMsg(t.errors.generic) } finally { setBusy(false) }
  }
  const linkMetaMask = async () => {
    setBusy(true); setMsg(null)
    try {
      const mm = await findMetaMask()
      if (!mm) { setMsg(t.wallet.noMetaMask); return }
      // reaproveita o conector MetaMask existente (SIWE na Sepolia; o mesmo endereço vale na Base Sepolia)
      const r = await connectWithSiwe(mm, 11155111)
      if (!r.ok) setMsg(tradeError(lang, r.error)); else reload()
    } catch { setMsg(t.errors.generic) } finally { setBusy(false) }
  }
  const unlinkSolana = async () => { await callTrade('solana_disconnect'); reload() }
  // Fase 2 · Stellar: a Freighter só informa o endereço; a posse é provada na rede em cada operação (hash aprovado).
  const linkFreighter = async () => {
    setBusy(true); setMsg(null)
    try {
      const address = await freighterAddress()
      const r = await callTrade('wallet_link', { family: 'stellar', address, wallet: 'freighter' })
      if (!r.ok) setMsg(tradeError(lang, r.error)); else reload()
    } catch { setMsg(t.p2.noFreighter) } finally { setBusy(false) }
  }
  // Fase 2 · Nervos: endereço da JoyID testnet colado pelo usuário (sem SDK no build); a posse é provada na rede.
  const linkCkb = async () => {
    setBusy(true); setMsg(null)
    try {
      const r = await callTrade('wallet_link', { family: 'ckb', address: ckbInput.trim(), wallet: 'joyid' })
      if (!r.ok) setMsg(tradeError(lang, r.error)); else { setCkbInput(''); reload() }
    } finally { setBusy(false) }
  }
  const unlink = async (family: 'stellar' | 'ckb') => { await callTrade('wallet_unlink', { family }); reload() }

  const fmtBal = (b: Any) => `${(Number(b.baseUnits) / 10 ** b.decimals).toLocaleString(lang === 'en' ? 'en-US' : lang, { maximumFractionDigits: 6 })} ${b.symbol}`

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {status?.phase8?.walletGuide ? <div className="lg:col-span-3"><WalletGuideCard lang={lang} status={status} balances={balances} onRefresh={() => { reload(); loadBalances() }} /></div> : null}
      <section className={`${card} lg:col-span-2`}>
        <h2 className={label}>{t.wallet.balances}</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <ChainWallet title="Solana Devnet" sub={sol ? `${short(sol.address)} · ${sol.wallet}` : t.wallet.none} items={(balances['solana-devnet'] ?? []).map(fmtBal)}
            action={sol ? <button className={btnGhost} onClick={unlinkSolana}>{t.wallet.disconnect}</button> : <button className={btnPrimary} disabled={busy} onClick={linkSolana}>{t.wallet.connect} · Phantom / Solflare</button>} />
          <ChainWallet title="Base Sepolia" sub={evm ? short(evm.address) : t.wallet.none} items={(balances['base-sepolia'] ?? []).map(fmtBal)}
            action={evm ? <span className="text-xs text-muted-foreground">{t.wallet.connected} · MetaMask</span> : <button className={btnPrimary} disabled={busy} onClick={linkMetaMask}>{t.wallet.connect} · MetaMask</button>} />
          {(['boba-sepolia', 'shibarium-puppynet'] as TradeChainKey[]).filter(on).map((k) => (
            <ChainWallet key={k} title={CHAIN_NAMES[k]} sub={evm ? `${short(evm.address)} · MetaMask` : t.wallet.none} items={(balances[k] ?? []).map(fmtBal)}
              action={evm ? <span className="text-xs text-muted-foreground">{t.p2.execution.test_tx}</span> : <button className={btnPrimary} disabled={busy} onClick={linkMetaMask}>{t.wallet.connect} · MetaMask</button>} />
          ))}
          {/* Fase 7: cada rede só com o flag dela ligado no servidor; o modo (troca real ou teste) vem do servidor */}
          {PHASE7_EVM_CHAINS.filter(on).map((k) => {
            const mode = (status?.chains as Any[] | undefined)?.find((c) => c.key === k)?.execution as 'dex_swap' | 'test_tx' | undefined
            return (
              <ChainWallet key={k} title={CHAIN_NAMES[k]} sub={evm ? `${short(evm.address)} · MetaMask` : t.wallet.none} items={(balances[k] ?? []).map(fmtBal)}
                action={evm ? <span className="text-xs text-muted-foreground">{mode === 'dex_swap' ? TRADE_P7_UI[lang].realSwap : t.p2.execution.test_tx}</span> : <button className={btnPrimary} disabled={busy} onClick={linkMetaMask}>{t.wallet.connect} · MetaMask</button>} />
            )
          })}
          {on('stellar-testnet') ? (
            <ChainWallet title={CHAIN_NAMES['stellar-testnet']} sub={xlm ? `${short(xlm.address)} · Freighter` : t.wallet.none} items={(balances['stellar-testnet'] ?? []).map(fmtBal)}
              action={xlm ? <button className={btnGhost} onClick={() => unlink('stellar')}>{t.wallet.disconnect}</button> : <button className={btnPrimary} disabled={busy} onClick={linkFreighter}>{t.wallet.connect} · {t.p2.freighter}</button>} />
          ) : null}
          {on('nervos-testnet') ? (
            <ChainWallet title={CHAIN_NAMES['nervos-testnet']} sub={ckb ? `${short(ckb.address)} · JoyID` : t.wallet.none} items={(balances['nervos-testnet'] ?? []).map(fmtBal)}
              action={ckb ? <button className={btnGhost} onClick={() => unlink('ckb')}>{t.wallet.disconnect}</button> : (
                <div className="space-y-2">
                  <input value={ckbInput} onChange={(e) => setCkbInput(e.target.value)} placeholder={t.p2.ckbAddress} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs" />
                  <div className="flex gap-2">
                    <button className={btnPrimary} disabled={busy || !isCkbTestnetAddress(ckbInput)} onClick={linkCkb}>{t.p2.ckbLink}</button>
                    <a className={btnGhost} href="https://testnet.joyid.dev" target="_blank" rel="noreferrer">{t.p2.ckbOpenJoyid}</a>
                  </div>
                </div>
              )} />
          ) : null}
        </div>
        {msg ? <p className="mt-3 text-sm text-rose-600">{msg}</p> : null}
        <p className="mt-4 flex items-start gap-2 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t.wallet.custody}</p>
      </section>
      <TradeForm lang={lang} onProposal={onProposal} chains={((status?.chains as Any[] | undefined) ?? []).filter((c) => c.enabled).map((c) => c.key as TradeChainKey)} />
    </div>
  )
}

function ChainWallet({ title, sub, items, action }: { title: string; sub: string; items: string[]; action: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border p-4">
      <div className="text-sm font-medium">{title}</div>
      <div className="mt-0.5 truncate text-xs text-muted-foreground">{sub}</div>
      <ul className="mt-3 space-y-1 text-sm tabular-nums">{items.map((x) => <li key={x}>{x}</li>)}</ul>
      <div className="mt-3">{action}</div>
    </div>
  )
}

function TradeForm({ lang, onProposal, preset, chains: chainsProp }: { lang: TradeLang; onProposal: (p: Any) => void; preset?: Any; chains?: TradeChainKey[] }) {
  const chains: TradeChainKey[] = chainsProp && chainsProp.length ? chainsProp : ['solana-devnet', 'base-sepolia']
  const t = TRADE_UI[lang]
  const [side, setSide] = useState<'buy' | 'sell'>(preset?.side ?? 'buy')
  const [chain, setChain] = useState<string>(preset?.chain ?? 'solana-devnet')
  const [asset, setAsset] = useState<string>(preset?.asset ?? 'USDC')
  const [amount, setAmount] = useState<string>(preset?.amount ?? '')
  const [slip, setSlip] = useState(50)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const spec = CHAIN_ASSETS[chain as TradeChainKey] ?? CHAIN_ASSETS['solana-devnet']
  const assets = spec.assets
  const submit = async () => {
    setBusy(true); setErr(null)
    const r = await callTrade<Any>('propose', { chain, side, asset, amount, slippageBps: slip, idempotencyKey: newIdempotencyKey() })
    setBusy(false)
    if (!r.ok) return setErr(tradeError(lang, r.error))
    onProposal(r.data.proposal)
  }
  const unit = side === 'buy' ? spec.payWith : asset
  return (
    <section className={card}>
      <div className="flex gap-1 rounded-full bg-muted p-1 text-sm">
        {spec.sides.map((s) => <button key={s} onClick={() => setSide(s)} className={`flex-1 rounded-full py-1.5 ${side === s ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`}>{t.trade[s]}</button>)}
      </div>
      <label className="mt-4 block"><span className={label}>{t.trade.network}</span>
        <select value={chain} onChange={(e) => { const k = e.target.value as TradeChainKey; setChain(k); setAsset(CHAIN_ASSETS[k].assets[0]); if (!CHAIN_ASSETS[k].sides.includes(side)) setSide('buy') }} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm">
          {chains.map((k) => <option key={k} value={k}>{CHAIN_NAMES[k]}</option>)}
        </select></label>
      <label className="mt-3 block"><span className={label}>{t.trade.asset}</span>
        <select value={asset} onChange={(e) => setAsset(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm">
          {assets.map((a) => <option key={a}>{a}</option>)}
        </select></label>
      <label className="mt-3 block"><span className={label}>{t.trade.amount} ({unit})</span>
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(',', '.'))} placeholder="0.00" className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums" /></label>
      <label className="mt-3 block"><span className={label}>{t.trade.slippage}: {(slip / 100).toFixed(2)}%</span>
        <input type="range" min={10} max={100} step={10} value={slip} onChange={(e) => setSlip(Number(e.target.value))} className="mt-2 w-full" /></label>
      <button className={`${btnPrimary} mt-4 w-full`} disabled={busy || !/^\d+(\.\d+)?$/.test(amount)} onClick={submit}>{t.trade.quote}</button>
      {err ? <p className="mt-2 text-sm text-rose-600">{err}</p> : null}
    </section>
  )
}

// ───────────────────────────── Aprovações ─────────────────────────────

function fmtLeg(l: Any): string {
  try {
    const d = Number(l.decimals) || 0
    const v = BigInt(String(l.amountBase))
    const base = 10n ** BigInt(d)
    const frac = (v % base).toString().padStart(d, '0').replace(/0+$/, '')
    return `${(v / base).toString()}${frac ? '.' + frac : ''} ${l.asset}`
  } catch { return '' }
}

function CostTable({ lang, c }: { lang: TradeLang; c: Any }) {
  const t = TRADE_UI[lang].costs
  const rows: Array<[string, string]> = [
    [t.value, fmtUsd(c.tradeValueUsd)],
    [`${t.fee} · ${feeLegText(lang, c)}`, c.vertalFeeCollected && c.feeLeg ? `${fmtLeg(c.feeLeg)} · ${fmtUsd(c.vertalFeeUsd)}` : fmtUsd(c.vertalFeeUsd)],
    [t.gas, fmtUsd(c.gasUsd)],
    [`${t.slippage} (${(c.slippageBps / 100).toFixed(2)}%)`, fmtUsd(c.slippageUsd)],
    [t.external, fmtUsd(c.externalCostsUsd)],
    [t.total, fmtUsd(c.totalCostUsd)],
    [t.received, `${c.estimatedReceived} · ${fmtUsd(c.estimatedReceivedUsd)}`],
  ]
  return (
    <dl className="divide-y divide-border text-sm">
      {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-muted-foreground">{k}</dt><dd className="tabular-nums">{v}</dd></div>)}
    </dl>
  )
}

function ApprovalsTab({ lang, initial, human = false, onGuide }: { lang: TradeLang; initial: Any; human?: boolean; onGuide?: () => void }) {
  const t = TRADE_UI[lang]
  const [list, setList] = useState<Any[]>(initial ? [initial] : [])
  useEffect(() => {
    void callTrade<Any>('history').then((r) => {
      if (!r.ok) return
      const open = (r.data.proposals as Any[]).filter((p) => p.state === 'awaiting_approval' || p.state === 'approved' || p.state === 'submitted')
      setList((cur) => [...cur.filter((c) => !open.some((o) => o.id === c.id)), ...open])
    })
  }, [])
  if (!list.length) return <p className="text-sm text-muted-foreground">{t.approve.pendingNone}</p>
  return <div className="grid gap-4 md:grid-cols-2">{list.map((p) => <ProposalCard key={p.id} lang={lang} p={p} human={human} onGuide={onGuide} />)}</div>
}

function ProposalCard({ lang, p: initial, human = false, onGuide }: { lang: TradeLang; p: Any; human?: boolean; onGuide?: () => void }) {
  const t = TRADE_UI[lang]
  const [p, setP] = useState<Any>(initial)
  const [ack, setAck] = useState(false)
  const [phase, setPhase] = useState<string>(initial.state)
  const [err, setErr] = useState<string | null>(null)
  // Nervos (Fase 2): transferência de teste feita pelo usuário na JoyID; aqui ele cola o hash.
  const [manual, setManual] = useState<{ nonce: string; tx: Any } | null>(null)
  const [hashInput, setHashInput] = useState('')

  const poll = async (id: string) => {
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 3000))
      const c = await callTrade<Any>('confirm', { proposalId: id })
      if (c.ok && c.data.proposal.state !== 'submitted') { setPhase(c.data.proposal.state); setP(c.data.proposal); return }
    }
  }
  const reportAndPoll = async (nonce: string, hashes: string[]) => {
    setPhase('submitted')
    for (let i = 0; i < 20; i++) {
      const r = await callTrade<Any>('report', { proposalId: p.id, approvalNonce: nonce, txHashes: hashes })
      if (r.ok && r.status === 200) break
      if (!r.ok) { setErr(tradeError(lang, r.error)); setPhase('failed'); return }
      await new Promise((res) => setTimeout(res, 3000)) // 202: a rede ainda não mostrou a transação
    }
    await poll(p.id)
  }
  const approveAndSign = async () => {
    setErr(null)
    const a = await callTrade<Any>('approve', { proposalId: p.id, confirm: true, ackTotalCostUsd: p.costs.totalCostUsd, ackTradeValueUsd: p.costs.tradeValueUsd })
    if (!a.ok) { setErr(tradeError(lang, a.error)); if (a.error === 'quote_expired_requote') setPhase('expired'); return }
    setPhase('signing')
    if (p.chain === 'nervos-testnet') { setManual({ nonce: a.data.approvalNonce, tx: a.data.unsignedTxs[0] }); return }
    try {
      const hashes: string[] = []
      if (p.chain === 'stellar-testnet') {
        // Freighter assina o envelope montado pelo servidor; o navegador envia ao Horizon. O hash tem de ser o aprovado.
        const tx = a.data.unsignedTxs[0]
        if ((await freighterNetworkPassphrase()) !== tx.networkPassphrase) throw new Error('wrong_network')
        const signed = await freighterSign(tx.xdr, tx.networkPassphrase, p.owner)
        hashes.push(await submitToHorizon(tx.horizon, signed))
      } else if (p.chain === 'solana-devnet') {
        const ws: StdWallet[] = await discoverSolanaWallets()
        const w = ws.find((x) => x.accounts?.some((acc) => acc.address === p.owner)) ?? ws[0]
        if (!w) throw new Error('no_wallet')
        const acc = await connectWallet(w)
        if (acc.address !== p.owner) throw new Error('account_mismatch')
        for (const tx of a.data.unsignedTxs) hashes.push(await signAndSend(w, acc, tx.transactionBase64, 'solana:devnet'))
      } else {
        const mm = await findMetaMask()
        if (!mm) throw new Error('no_wallet')
        const cid = Number(a.data.unsignedTxs[0]?.chainId ?? 84532)
        if (cid === 84532) await ensureBaseSepolia(mm); else await ensureEvmTestnet(mm, cid)
        for (const tx of a.data.unsignedTxs) hashes.push(String(await mm.request({ method: 'eth_sendTransaction', params: [{ from: tx.from, to: tx.to, data: tx.data, value: tx.value }] })))
      }
      await reportAndPoll(a.data.approvalNonce, hashes)
    } catch {
      await callTrade('cancel', { proposalId: p.id })
      setPhase('cancelled')
    }
  }
  const cancel = async () => { const r = await callTrade<Any>('cancel', { proposalId: p.id }); if (r.ok) setPhase('cancelled') }
  const rejected = p.state === 'rejected'
  const stateText: Record<string, string> = { signing: t.approve.signing, submitted: t.approve.submitted, confirmed: t.approve.confirmed, failed: t.approve.failed, rejected: t.approve.rejected, expired: t.approve.expired, cancelled: t.approve.cancel }
  return (
    <article className={card} data-testid="trade-proposal">
      <div className="flex items-baseline justify-between">
        <h3 className="text-base font-medium">{t.trade[p.side as 'buy' | 'sell']} {p.asset} · {CHAIN_NAMES[p.chain as TradeChainKey] ?? p.chain}</h3>
        <span className="text-xs text-muted-foreground">{p.venue}</span>
      </div>
      <h4 className={`${label} mt-4`}>{t.costs.title}</h4>
      <CostTable lang={lang} c={p.costs} />
      {p.chain === 'stellar-testnet' ? <p className="mt-2 text-xs text-muted-foreground">{t.p2.stellarNote}</p> : null}
      {p.chain === 'nervos-testnet' ? <p className="mt-2 text-xs text-muted-foreground">{t.p2.ckbNote}</p> : null}
      {['boba-sepolia', 'shibarium-puppynet', 'polygon-amoy', 'linea-sepolia', 'celo-sepolia', 'gnosis-chiado'].includes(p.chain) ? <p className="mt-2 text-xs text-muted-foreground">{t.p2.testTxNote}</p> : null}
      {p.risk?.referenceOnly && p.chain === 'solana-devnet' ? <p className="mt-2 text-xs text-muted-foreground">{lang === 'en' ? 'Reference price from Jupiter (mainnet). On devnet the signed transaction is a zero-value test memo — no swap happens.' : lang === 'es' ? 'Precio de referencia de Jupiter (mainnet). En devnet la transacción firmada es un memo de prueba sin valor — no hay swap.' : 'Preço de referência da Jupiter (mainnet). Na devnet a transação assinada é um memo de teste sem valor — nenhuma troca acontece.'}</p> : null}
      {/* Fase 8 (VERTAL_TRADE_HUMAN_REASONS): motivo em palavras simples; sem o flag, o comportamento antigo */}
      {rejected && human ? <HumanRejectionNote p={p} lang={lang} onGuide={onGuide} /> : null}
      {rejected && !human ? <p className="mt-3 text-sm text-rose-600">{t.approve.rejected}: {(p.risk?.vetoes ?? []).join(', ') || p.simulation?.error}</p> : null}
      {phase === 'awaiting_approval' && !rejected ? (
        <>
          <label className="mt-4 flex items-start gap-2 text-sm"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1" />{t.approve.confirmText}</label>
          <div className="mt-4 flex gap-2">
            <button className={btnPrimary} disabled={!ack} onClick={approveAndSign}>{t.approve.cta}</button>
            <button className={btnGhost} onClick={cancel}>{t.approve.cancel}</button>
          </div>
        </>
      ) : stateText[phase] ? <p className="mt-4 text-sm">{stateText[phase]}</p> : null}
      {manual ? (
        <div className="mt-4 rounded-xl border border-border p-3 text-sm" data-testid="ckb-manual">
          <div className="font-medium">{t.p2.ckbManualTitle}</div>
          <p className="mt-1 text-xs text-muted-foreground">{t.p2.ckbManualSteps.replace('{amount}', String(manual.tx.amountCkb))}</p>
          <p className="mt-2 break-all font-mono text-xs">{manual.tx.to}</p>
          <div className="mt-2 flex gap-2">
            <input value={hashInput} onChange={(e) => setHashInput(e.target.value.trim())} placeholder={t.p2.pasteHash} className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs" />
            <button className={btnPrimary} disabled={!/^0x[0-9a-fA-F]{64}$/.test(hashInput)} onClick={() => { const m = manual; setManual(null); void reportAndPoll(m.nonce, [hashInput]) }}>{t.p2.sendHash}</button>
          </div>
          <a className="mt-2 inline-block text-xs underline" href={String(manual.tx.joyidApp ?? 'https://testnet.joyid.dev')} target="_blank" rel="noreferrer">{t.p2.ckbOpenJoyid}</a>
        </div>
      ) : null}
      {p.tx_hash ? <p className="mt-2 truncate text-xs text-muted-foreground">tx {p.tx_hash}</p> : null}
      {err ? <p className="mt-2 text-sm text-rose-600">{err}</p> : null}
    </article>
  )
}

// ───────────────────────────── Painel ─────────────────────────────

function DashboardTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_UI[lang]
  const [asset, setAsset] = useState('SOL')
  const [interval, setIntervalV] = useState(60)
  const [quotes, setQuotes] = useState<Any[]>([])
  const [chart, setChart] = useState<Any>(null)
  const [agents, setAgents] = useState<Any>(null)
  useEffect(() => { void callTrade<Any>('market').then((r) => r.ok && setQuotes(r.data.quotes)) }, [])
  useEffect(() => { setChart(null); void callTrade<Any>('chart', { asset, interval }).then((r) => r.ok && setChart(r.data)) }, [asset, interval])
  useEffect(() => { setAgents(null); void callTrade<Any>('agents', { asset, interval: 1440 }).then((r) => r.ok && setAgents(r.data.result)) }, [asset])
  const q = quotes.find((x) => x.symbol === asset)
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <section className={`${card} lg:col-span-2`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <div className={label}>{t.dashboard.chart} · {asset}/USD</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{fmtUsd(q?.priceUsd)}</div>
            <div className={`text-sm tabular-nums ${(q?.change24hPct ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{q?.change24hPct == null ? '—' : `${q.change24hPct.toFixed(2)}% 24h`}</div>
          </div>
          <div className="flex gap-1 text-xs">
            {[15, 60, 240, 1440].map((m) => <button key={m} onClick={() => setIntervalV(m)} className={`rounded-full px-2.5 py-1 ${interval === m ? 'bg-foreground text-background' : 'border border-border'}`}>{m < 60 ? `${m}m` : m < 1440 ? `${m / 60}h` : '1D'}</button>)}
          </div>
        </div>
        <div className="mt-4"><CandleChart candles={chart?.candles ?? []} /></div>
        <p className="mt-2 text-xs text-muted-foreground">{t.dashboard.sources}: Kraken (OHLC, book) · CoinGecko{q?.sources?.some((s: Any) => s.source === 'coinmarketcap') ? ' × CoinMarketCap' : ''}</p>
      </section>
      <section className={card}>
        <div className={label}>{t.dashboard.book}</div>
        {chart?.book ? <div className="mt-3"><OrderBookView bids={chart.book.bids} asks={chart.book.asks} /></div> : <p className="mt-3 text-sm text-muted-foreground">—</p>}
        {chart?.bookStats ? (
          <dl className="mt-3 grid grid-cols-2 gap-2 text-xs tabular-nums">
            <div><dt className="text-muted-foreground">{t.dashboard.spread}</dt><dd>{chart.bookStats.spreadBps.toFixed(2)} bps</dd></div>
            <div><dt className="text-muted-foreground">{t.dashboard.depth}</dt><dd>{fmtUsd(chart.bookStats.depthUsd1pct)}</dd></div>
          </dl>
        ) : null}
      </section>
      <section className={`${card} lg:col-span-2`}>
        <div className={label}>{t.dashboard.screener}</div>
        <table className="mt-3 w-full text-sm tabular-nums">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 font-normal">Asset</th><th className="font-normal">USD</th><th className="font-normal">24h</th><th className="font-normal">Vol 24h</th><th className="font-normal">{t.dashboard.divergence}</th></tr></thead>
          <tbody>
            {quotes.map((x) => (
              <tr key={x.symbol} className={`cursor-pointer border-t border-border ${x.symbol === asset ? 'bg-muted/50' : ''}`} onClick={() => setAsset(x.symbol)}>
                <td className="py-2 font-medium">{x.symbol}</td><td>{fmtUsd(x.priceUsd)}</td>
                <td className={(x.change24hPct ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'}>{x.change24hPct == null ? '—' : `${x.change24hPct.toFixed(2)}%`}</td>
                <td>{x.volume24hUsd ? fmtUsd(x.volume24hUsd).replace(/\.\d+$/, '') : '—'}</td>
                <td className={x.diverged ? 'text-rose-600' : 'text-muted-foreground'}>{x.divergenceBps == null ? '1 src' : `${x.divergenceBps.toFixed(1)} bps`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className={card}>
        <div className={label}>{t.dashboard.regime}</div>
        <div className="mt-2 text-lg font-medium">{agents ? agents.regime.regime : '…'}</div>
        <div className="text-xs text-muted-foreground tabular-nums">Hurst {agents?.regime.hurst?.toFixed(2) ?? '—'} · HMM p(trend) {agents?.regime.pTrend?.toFixed(2) ?? '—'}</div>
        <div className={`${label} mt-5`}>{t.dashboard.estimate}</div>
        <div className="mt-1 text-sm">{agents ? `${agents.estimate.direction} · ${t.dashboard.hitRate} ${agents.estimate.backtestedHitRate == null ? '—' : fmtPct(agents.estimate.backtestedHitRate, 1)} (n=${agents.estimate.samples})` : '…'}</div>
        <div className={`${label} mt-5`}>{t.dashboard.sentiment}</div>
        <div className="mt-1 text-sm text-muted-foreground">{agents?.sentiment.status === 'ok' ? agents.sentiment.sources.join(', ') : t.dashboard.unavailable}</div>
        {agents?.sentiment.fearGreed ? <div className="mt-1 text-sm tabular-nums">{t.p2.fearGreed}: {agents.sentiment.fearGreed.value} ({agents.sentiment.fearGreed.classification}) · alternative.me</div> : null}
        {agents?.onchain?.dexVolume ? <div className="mt-1 text-sm tabular-nums">{t.p2.dexVolume}: {fmtUsd(agents.onchain.dexVolume.total24hUsd)} ({agents.onchain.dexVolume.chain}) · DefiLlama</div> : null}
        {(agents?.onchain?.metrics ?? []).map((m: Any) => <div key={m.name} className="mt-1 text-xs text-muted-foreground tabular-nums">{m.name} = {m.value} · {m.source}</div>)}
        <div className={`${label} mt-5`}>{t.dashboard.liquidations}</div>
        <div className="mt-1 text-sm text-muted-foreground">{t.dashboard.unavailable}</div>
      </section>
      <section className={`${card} lg:col-span-3`}>
        <div className={label}>{t.dashboard.ladder}</div>
        <Ladder lang={lang} agents={agents} />
        <div className={`${label} mt-6`}>{t.dashboard.tape}</div>
        <ul className="mt-2 max-h-56 space-y-1 overflow-auto font-mono text-[11px] text-muted-foreground">
          {(agents?.log ?? []).map((l: Any, i: number) => <li key={i}><span className={l.level === 'veto' ? 'text-rose-600' : l.level === 'warn' ? 'text-amber-600' : ''}>[{l.agent}]</span> {l.message}</li>)}
        </ul>
      </section>
    </div>
  )
}

function Ladder({ lang, agents }: { lang: TradeLang; agents: Any }) {
  const t = TRADE_UI[lang].agents
  if (!agents) return <p className="mt-2 text-sm text-muted-foreground">…</p>
  const byId = Object.fromEntries((agents.backtests as Any[]).map((b) => [b.strategy, b]))
  return (
    <table className="mt-3 w-full text-sm tabular-nums">
      <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 font-normal">#</th><th className="font-normal">Strategy</th><th className="font-normal">{t.oos}</th><th className="font-normal">{t.bh}</th><th className="font-normal">{t.edge}</th><th className="font-normal">{t.dd}</th><th className="font-normal">{t.win}</th><th className="font-normal">{t.sharpe}</th><th className="font-normal">{t.trades}</th><th /></tr></thead>
      <tbody>
        {(agents.ladder as Any[]).map((r) => {
          const b = byId[r.strategy]
          return (
            <tr key={r.strategy} className="border-t border-border">
              <td className="py-2">{r.rank}</td><td>{r.strategy}</td><td>{fmtPct(b.outOfSample.totalReturn)}</td><td>{fmtPct(b.buyHoldOutOfSample.totalReturn)}</td>
              <td className={r.edgeVsBuyHold > 0 ? 'text-emerald-600' : 'text-rose-600'}>{fmtPct(r.edgeVsBuyHold)}</td><td>{fmtPct(b.outOfSample.maxDrawdown, 1)}</td>
              <td>{fmtPct(b.outOfSample.winRate, 0)}</td><td>{b.outOfSample.sharpe.toFixed(2)}</td><td>{b.outOfSample.trades}</td>
              <td className="text-xs">{r.passed ? '✓' : <span className="text-muted-foreground">{b.rejectReasons[0]}</span>}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

// ───────────────────────────── Agentes / Análise da IA ─────────────────────────────

function AgentsTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_UI[lang]
  const [asset, setAsset] = useState('SOL')
  const [res, setRes] = useState<Any>(null)
  const [busy, setBusy] = useState(false)
  const [analyst, setAnalyst] = useState<{ text: string; source: string } | null>(null)
  // op "analyst": agentes + texto (IA pela Vertal AI Gateway quando ligada; senão o texto automático). Nunca promete retorno.
  const run = async () => {
    setBusy(true); setAnalyst(null)
    const r = await callTrade<Any>('analyst', { asset, interval: 1440, lang })
    setBusy(false)
    if (r.ok) { setRes(r.data.result); setAnalyst({ text: r.data.text, source: r.data.source }) }
  }
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <select value={asset} onChange={(e) => setAsset(e.target.value)} className="rounded-lg border border-border bg-background px-3 py-2 text-sm">
          {['BTC', 'ETH', 'SOL', 'JUP', 'BONK', 'LINK', 'DOGE'].map((a) => <option key={a}>{a}</option>)}
        </select>
        <button className={btnPrimary} onClick={run} disabled={busy}>{busy ? t.agents.running : t.agents.run}</button>
      </div>
      {res ? (
        <>
          {analyst ? (
            <section className={card} data-testid="trade-analyst">
              <div className={label}>{t.p2.analyst} · <span className="normal-case">{analyst.source === 'ai' ? 'Vertal AI' : t.p2.analystDet}</span></div>
              <p className="mt-2 whitespace-pre-line text-sm">{analyst.text}</p>
            </section>
          ) : null}
          <section className={card}>
            <div className={label}>{t.agents.signals}</div>
            {res.signals.length ? res.signals.map((s: Any) => (
              <div key={s.id} className="mt-3 rounded-xl border border-border p-4 text-sm">
                <div className="font-medium">{s.strategy} · {s.side}</div>
                <p className="mt-1 text-muted-foreground">{t.agents.thesis}: {s.thesis}</p>
                <p className="mt-1 tabular-nums">{t.agents.oos} {fmtPct(s.backtest.outOfSample.totalReturn)} · {t.agents.bh} {fmtPct(s.backtest.buyHoldOutOfSample.totalReturn)} · {t.agents.dd} {fmtPct(s.backtest.outOfSample.maxDrawdown, 1)} · {t.agents.sharpe} {s.backtest.outOfSample.sharpe.toFixed(2)}</p>
                <p className="mt-1 text-xs text-muted-foreground">{t.agents.size}: {fmtPct(s.sizeFraction)} · stop {fmtPct(s.stopPct, 1)}</p>
              </div>
            )) : <p className="mt-2 text-sm text-muted-foreground">{t.agents.noSignal}</p>}
          </section>
          <section className={card}><div className={label}>{t.dashboard.ladder}</div><Ladder lang={lang} agents={res} /></section>
        </>
      ) : null}
    </div>
  )
}

// ───────────────────────────── Chat Trader ─────────────────────────────

function ChatTab({ lang, onProposal }: { lang: TradeLang; onProposal: (p: Any) => void }) {
  const t = TRADE_UI[lang]
  const loc = useLocation()
  const [text, setText] = useState(() => new URLSearchParams(loc.search).get('prompt') ?? '')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setErr(null)
    const intent = parseTradePrompt(text)
    if (!intent) return setErr(t.chat.notUnderstood)
    setBusy(true)
    const r = await callTrade<Any>('propose', { ...intent, idempotencyKey: newIdempotencyKey(), slippageBps: 50 })
    setBusy(false)
    if (!r.ok) return setErr(tradeError(lang, r.error))
    onProposal(r.data.proposal)
  }
  return (
    <section className={`${card} max-w-2xl`}>
      <p className="text-sm text-muted-foreground">{t.chat.hint}</p>
      <div className="mt-4 flex gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder={t.chat.placeholder} className="flex-1 rounded-full border border-border bg-background px-4 py-2 text-sm" />
        <button className={btnPrimary} onClick={send} disabled={busy || !text.trim()}>{t.chat.send}</button>
      </div>
      {err ? <p className="mt-2 text-sm text-rose-600">{err}</p> : null}
    </section>
  )
}

// ───────────────────────────── Histórico, Taxas, Redes, Segurança ─────────────────────────────

function useHistory() {
  const [h, setH] = useState<Any>(null)
  useEffect(() => { void callTrade<Any>('history').then((r) => r.ok && setH(r.data)) }, [])
  return h
}

function HistoryTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_UI[lang]
  const h = useHistory()
  if (!h) return <p className="text-sm text-muted-foreground">…</p>
  if (!h.proposals.length) return <p className="text-sm text-muted-foreground">{t.history.empty}</p>
  return (
    <section className={card}>
      <table className="w-full text-sm tabular-nums">
        <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 font-normal">{t.history.when}</th><th className="font-normal">Op</th><th className="font-normal">USD</th><th className="font-normal">{t.history.state}</th><th className="font-normal">{t.history.tx}</th></tr></thead>
        <tbody>{h.proposals.map((p: Any) => (
          <tr key={p.id} className="border-t border-border"><td className="py-2">{new Date(p.created_at).toLocaleString(lang === 'en' ? 'en-US' : lang)}</td><td>{p.side} {p.asset} · {p.chain}</td><td>{fmtUsd(p.trade_value_usd)}</td><td>{p.state}</td><td className="max-w-[10rem] truncate">{p.tx_hash ?? '—'}</td></tr>
        ))}</tbody>
      </table>
    </section>
  )
}

function FeesTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_UI[lang]
  const h = useHistory()
  const total = useMemo(() => (h?.fees ?? []).reduce((a: number, f: Any) => a + Number(f.fee_usd || 0), 0), [h])
  return (
    <section className={`${card} max-w-2xl`}>
      <div className={label}>{t.fees.title}</div>
      <div className="mt-2 text-2xl font-semibold tabular-nums">{fmtUsd(total)}</div>
      <p className="mt-2 text-sm text-muted-foreground">{t.fees.note}</p>
      <ul className="mt-4 divide-y divide-border text-sm tabular-nums">{(h?.fees ?? []).map((f: Any) => <li key={f.proposal_id} className="flex justify-between py-2"><span>{f.chain} · {f.status}</span><span>{fmtUsd(Number(f.fee_usd))}</span></li>)}</ul>
    </section>
  )
}

function NetworksTab({ lang, status }: { lang: TradeLang; status: Any }) {
  const t = TRADE_UI[lang].networks
  const chains: Any[] = status?.chains ?? []
  const Group = ({ title, list }: { title: string; list: Any[] }) => (
    <section className={card}>
      <div className={label}>{title}</div>
      <ul className="mt-3 divide-y divide-border text-sm">{list.map((c) => <li key={c.key} className="flex justify-between py-2"><span>{c.name}{c.execution ? <span className="ml-2 text-xs text-muted-foreground">{TRADE_UI[lang].p2.execution[c.execution as keyof typeof TRADE_UI.pt.p2.execution] ?? ''}</span> : null}</span><span className={c.enabled ? '' : 'text-muted-foreground'}>{c.enabled ? t.on : t.off}</span></li>)}</ul>
    </section>
  )
  return <div className="grid gap-4 md:grid-cols-2"><Group title={t.phase1} list={chains.filter((c) => c.phase === 1)} /><Group title={t.phase2} list={chains.filter((c) => c.phase !== 1)} /></div>
}

function SecurityTab({ lang, status }: { lang: TradeLang; status: Any }) {
  const t = TRADE_UI[lang].security
  const l = status?.limits
  return (
    <section className={`${card} max-w-2xl`}>
      <div className={label}>{t.title}</div>
      <dl className="mt-3 divide-y divide-border text-sm tabular-nums">
        <div className="flex justify-between py-2"><dt className="text-muted-foreground">{t.perTrade}</dt><dd>{fmtUsd(l?.maxTradeUsd)}</dd></div>
        <div className="flex justify-between py-2"><dt className="text-muted-foreground">{t.daily}</dt><dd>{fmtUsd(l?.dailyUsd)}</dd></div>
        <div className="flex justify-between py-2"><dt className="text-muted-foreground">{t.count}</dt><dd>{l?.dailyCount ?? '—'}</dd></div>
        <div className="flex justify-between py-2"><dt className="text-muted-foreground">{t.kill}</dt><dd>{status?.killSwitch ? t.killOn : t.killOff}</dd></div>
        <div className="flex justify-between py-2"><dt className="text-muted-foreground">{t.mainnet}</dt><dd>{t.mainnetOff}</dd></div>
      </dl>
      <p className="mt-4 text-sm text-muted-foreground">{t.seed}</p>
    </section>
  )
}

const short = (a: string) => (a && a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a)
