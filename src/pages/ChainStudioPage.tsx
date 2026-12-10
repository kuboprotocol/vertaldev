// Vertal Chain Studio · tela guiada /chain-studio. Monta a ficha da rede (CHAIN SPEC) e entrega ao Vibe Code num projeto novo.
// Liberação só pelo servidor (VERTAL_CHAIN_STUDIO_* no VERTAL_GPU_CONFIG; padrão: só a conta do Laércio). Fora dela → página 404.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Check, Loader2 } from 'lucide-react'
import { AppShell, AppTopBar, PanelHeader, focusRing, primaryButton, surface } from '@/components/site'
import { cn } from '@/lib/utils'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/integrations/supabase/client'
import { useWorkspaceProject } from '@/hooks/useWorkspaceProject'
import { useSchedulerUiLang } from '@/lib/chatScheduler/client'
import { callChainStudio, type CsPlan, type CsStatus } from '@/lib/chainStudio/client'
import { saveChainHandoff } from '@/lib/chainStudio/handoff'
import { CS_SPEC_LANG, CS_UI, csLang } from '@/lib/chainStudio/ui'
import NotFound from './NotFound'
import { buildChainProject } from '../../supabase/functions/_shared/chainStudio/blueprints'
import { CHAIN_CONTRACTS, CHAIN_STACKS, type ChainContract, type ChainStack, normalizeSpec, SETTLEMENTS, specToText, STACK_INFO, validateSpec } from '../../supabase/functions/_shared/chainStudio/spec'

const field = cn('w-full rounded-md border border-foreground/15 bg-background px-3 py-2 text-[15px] text-foreground placeholder:text-muted-foreground/60 tabular-nums', focusRing)
const label = 'mb-1.5 block text-[13px] font-medium text-muted-foreground'
const CONTRACT_LABEL: Record<ChainContract, string> = { erc20: 'ERC-20', erc721: 'ERC-721', erc1155: 'ERC-1155', erc4626: 'ERC-4626', governor: 'Governor + Timelock' }
const ORDER: ChainStack[] = ['op-stack', 'arbitrum-orbit', 'avalanche-l1', 'cosmos-sdk', 'polkadot-sdk', 'evm-devnet']

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-4 border-t border-white/[0.06] py-7 md:grid-cols-[180px_1fr]">
      <h2 className="flex items-baseline gap-3 text-[15px] font-medium text-foreground">
        <span className="font-mono text-[12px] text-muted-foreground">{String(n).padStart(2, '0')}</span>
        {title}
      </h2>
      <div className="min-w-0">{children}</div>
    </section>
  )
}

export default function ChainStudioPage() {
  const { user } = useAuth()
  const lang = csLang(useSchedulerUiLang())
  const t = CS_UI[lang]
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { setProjectId } = useWorkspaceProject()

  const [access, setAccess] = useState<'loading' | 'ok' | 'denied' | 'error'>('loading')
  const [stack, setStack] = useState<ChainStack>(() => ((CHAIN_STACKS as readonly string[]).includes(String(params.get('stack'))) ? (params.get('stack') as ChainStack) : 'op-stack'))
  const [name, setName] = useState(() => (params.get('name') ?? '').slice(0, 40))
  const [chainId, setChainId] = useState('')
  const [settlement, setSettlement] = useState<string>('')
  const [symbol, setSymbol] = useState(() => (params.get('symbol') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11))
  const [tokenName, setTokenName] = useState('')
  const [supply, setSupply] = useState('100000000')
  const [cap, setCap] = useState('')
  const [contracts, setContracts] = useState<Set<ChainContract>>(() => new Set<ChainContract>(['erc20']))
  const [idCheck, setIdCheck] = useState<'idle' | 'checking' | CsPlan['chainIdCheck']>('idle')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    void callChainStudio<CsStatus>('status').then((r) => {
      if (!alive) return
      setAccess(r.ok ? 'ok' : r.error === 'not_found' ? 'denied' : 'error')
    })
    return () => { alive = false }
  }, [user?.id])

  const info = STACK_INFO[stack]
  const spec = useMemo(() => normalizeSpec({
    stack,
    name,
    chainId: stack === 'cosmos-sdk' ? chainId.trim() : chainId.trim() ? Number(chainId) : undefined,
    settlement: settlement || info.defaultSettlement,
    token: { symbol, name: tokenName, supply, cap },
    contracts: [...contracts],
    lang: CS_SPEC_LANG[lang],
  }), [stack, name, chainId, settlement, info.defaultSettlement, symbol, tokenName, supply, cap, contracts, lang])
  const problems = useMemo(() => (name.trim() ? validateSpec(spec) : [{ field: 'name', message: '' }]), [spec, name])
  const fileCount = useMemo(() => (problems.length ? 0 : Object.keys(buildChainProject(spec).files).length), [spec, problems])
  const bad = (f: string) => problems.some((p) => p.field === f && p.message)

  // Chain ID: conferido ao vivo (chainid.network) com espera curta depois de digitar.
  const seq = useRef(0)
  useEffect(() => {
    if (access !== 'ok' || !info.evm || bad('chainId')) { setIdCheck('idle'); return }
    const my = ++seq.current
    setIdCheck('checking')
    const h = setTimeout(() => {
      void callChainStudio<CsPlan>('check_chain_id', { spec: { stack, chainId: Number(spec.chainId), name: spec.name } }).then((r) => {
        if (my !== seq.current) return
        setIdCheck(r.ok ? (r as unknown as CsPlan).chainIdCheck : 'unverified')
      })
    }, 600)
    return () => clearTimeout(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access, stack, spec.chainId])

  if (access === 'denied') return <NotFound />

  const pickStack = (s: ChainStack) => { setStack(s); setSettlement(''); setChainId(''); setError(null) }
  const toggle = (c: ChainContract) => setContracts((prev) => {
    if (c === 'erc20') return prev
    const n = new Set(prev)
    if (n.has(c)) n.delete(c); else n.add(c)
    return n
  })

  const create = async () => {
    if (problems.length || idCheck === 'taken' || !user) { setError(t.fixFirst); return }
    setBusy(true); setError(null)
    try {
      const plan = await callChainStudio<CsPlan>('plan', { spec })
      if (!plan.ok) throw new Error(plan.error === 'not_found' ? 'denied' : 'generic')
      const p = plan as unknown as CsPlan
      if (p.problems.length) { setIdCheck(p.chainIdCheck); setError(p.problems.map((x) => x.message).join(' ')); return }
      const text = p.specText ?? specToText(p.spec)
      const intro = lang === 'en' ? `Create the ${p.spec.name} network with Vertal Chain Studio.` : lang === 'es' ? `Crea la red ${p.spec.name} con Vertal Chain Studio.` : `Crie a rede ${p.spec.name} com o Vertal Chain Studio.`
      const { data, error: err } = await supabase.from('projects').insert({ user_id: user.id, title: p.spec.name, description: `Vertal Chain Studio · ${STACK_INFO[p.spec.stack].label}` }).select('id').single()
      if (err || !data?.id) throw new Error('project')
      saveChainHandoff(String(data.id), `${intro}\n\n${text}`)
      setProjectId(String(data.id))
      navigate('/vibe-code')
    } catch (e) {
      const m = e instanceof Error ? e.message : ''
      setError(m === 'project' ? t.errors.project : t.errors.generic)
    } finally {
      setBusy(false)
    }
  }

  const layerOptions = stack === 'arbitrum-orbit'
    ? [{ id: 'arbitrum-sepolia', layer: 'L3' }, { id: 'base-sepolia', layer: 'L3' }, { id: 'sepolia', layer: 'L2' }]
    : info.settlements.map((id) => ({ id, layer: info.layer }))

  return (
    <AppShell width="wide" topBar={<AppTopBar back={{ to: '/creative/chat', label: t.back }} title={t.title} />}>
      <PanelHeader title={t.title} description={t.lead} />
      {access === 'loading' ? (
        <div className="flex items-center gap-2 py-16 text-[14px] text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{t.checking}</div>
      ) : access === 'error' ? (
        <p className={cn(surface.panel, 'p-4 text-[14px] text-muted-foreground')}>{t.errors.generic}</p>
      ) : (
        <div className="grid gap-10 pb-16 lg:grid-cols-[1fr_340px]">
          <div>
            <Step n={1} title={t.step.stack}>
              <div role="radiogroup" aria-label={t.step.stack} className="grid gap-2 sm:grid-cols-2">
                {ORDER.map((s) => (
                  <button key={s} type="button" role="radio" aria-checked={stack === s} onClick={() => pickStack(s)}
                    className={cn('rounded-lg border px-4 py-3 text-left transition-colors', focusRing, stack === s ? 'border-foreground/50 bg-foreground/[0.05]' : 'border-white/[0.08] hover:border-white/20')}>
                    <span className="flex items-center justify-between text-[15px] font-medium text-foreground">
                      {t.stacks[s].name}
                      <span className="font-mono text-[11px] text-muted-foreground">{STACK_INFO[s].layer}</span>
                    </span>
                    <span className="mt-1 block text-[13px] leading-snug text-muted-foreground">{t.stacks[s].line}</span>
                  </button>
                ))}
              </div>
              {layerOptions.length > 1 && (
                <div className="mt-5">
                  <span className={label}>{t.settlement}</span>
                  <div className="flex flex-wrap gap-2">
                    {layerOptions.map((o) => (
                      <button key={o.id} type="button" onClick={() => setSettlement(o.id)} aria-pressed={spec.settlement === o.id}
                        className={cn('rounded-md border px-3 py-1.5 text-[13px] transition-colors', focusRing, spec.settlement === o.id ? 'border-foreground/50 text-foreground' : 'border-white/[0.08] text-muted-foreground hover:text-foreground')}>
                        <span className="font-mono text-[11px] mr-1.5">{o.layer}</span>{SETTLEMENTS[o.id]?.name ?? o.id}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </Step>

            <Step n={2} title={t.step.identity}>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className={label} htmlFor="cs-name">{t.name}</label>
                  <input id="cs-name" className={cn(field, bad('name') && 'border-[#e0533d]/70')} value={name} maxLength={40} placeholder={t.namePh} onChange={(e) => setName(e.target.value)} />
                </div>
                <div>
                  <label className={label} htmlFor="cs-chainid">{t.chainId}</label>
                  <input id="cs-chainid" inputMode={stack === 'cosmos-sdk' ? 'text' : 'numeric'} className={cn(field, (bad('chainId') || idCheck === 'taken') && 'border-[#e0533d]/70')} value={chainId} placeholder={String(spec.chainId)} onChange={(e) => setChainId(stack === 'cosmos-sdk' ? e.target.value.toLowerCase() : e.target.value.replace(/\D/g, '').slice(0, 10))} />
                  <p className="mt-1.5 flex items-center gap-1.5 text-[12px] text-muted-foreground" aria-live="polite">
                    {info.evm ? (
                      idCheck === 'checking' ? <><Loader2 className="h-3 w-3 animate-spin" aria-hidden />{t.checking}</>
                        : idCheck === 'free' ? <><Check className="h-3 w-3 text-[#4fb286]" aria-hidden />{t.free} · {spec.chainId}</>
                        : idCheck === 'taken' ? <span className="text-[#e0533d]">{t.taken}</span>
                        : idCheck === 'unverified' ? t.unverified
                        : bad('chainId') ? <span className="text-[#e0533d]">{problems.find((p) => p.field === 'chainId')?.message}</span> : t.chainIdHint
                    ) : stack === 'cosmos-sdk' ? t.chainIdTextHint : t.paraIdHint}
                  </p>
                </div>
              </div>
            </Step>

            <Step n={3} title={t.step.token}>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className={label} htmlFor="cs-symbol">{t.tokenSymbol}</label>
                  <input id="cs-symbol" className={cn(field, 'uppercase', bad('token.symbol') && 'border-[#e0533d]/70')} value={symbol} placeholder={spec.token.symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11))} />
                </div>
                <div>
                  <label className={label} htmlFor="cs-tname">{t.tokenName}</label>
                  <input id="cs-tname" className={cn(field, bad('token.name') && 'border-[#e0533d]/70')} value={tokenName} maxLength={40} placeholder={spec.token.name} onChange={(e) => setTokenName(e.target.value)} />
                </div>
                <div>
                  <label className={label} htmlFor="cs-supply">{t.supply}</label>
                  <input id="cs-supply" inputMode="numeric" className={cn(field, bad('token.supply') && 'border-[#e0533d]/70')} value={supply} onChange={(e) => setSupply(e.target.value.replace(/\D/g, '').slice(0, 28))} />
                </div>
                <div>
                  <label className={label} htmlFor="cs-cap">{t.cap}</label>
                  <input id="cs-cap" inputMode="numeric" className={cn(field, bad('token.cap') && 'border-[#e0533d]/70')} value={cap} placeholder={spec.token.cap} onChange={(e) => setCap(e.target.value.replace(/\D/g, '').slice(0, 30))} />
                  <p className="mt-1.5 text-[12px] text-muted-foreground">{t.capHint}</p>
                </div>
              </div>
              {(stack === 'op-stack' || stack === 'arbitrum-orbit' || stack === 'evm-devnet') && <p className="mt-4 text-[13px] text-muted-foreground">{t.gasNote}</p>}
            </Step>

            {info.evm && (
              <Step n={4} title={t.step.contracts}>
                <p className="mb-3 text-[13px] text-muted-foreground">{t.contractsLead}</p>
                <div className="flex flex-wrap gap-2">
                  {CHAIN_CONTRACTS.map((c) => (
                    <button key={c} type="button" onClick={() => toggle(c)} aria-pressed={contracts.has(c)} disabled={c === 'erc20'}
                      className={cn('inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[13px] transition-colors disabled:cursor-default', focusRing, contracts.has(c) ? 'border-foreground/50 text-foreground' : 'border-white/[0.08] text-muted-foreground hover:text-foreground')}>
                      {contracts.has(c) && <Check className="h-3 w-3" aria-hidden />}
                      {CONTRACT_LABEL[c]}
                      {c === 'erc20' && <span className="text-[11px] text-muted-foreground">· {t.required}</span>}
                    </button>
                  ))}
                </div>
              </Step>
            )}
          </div>

          <aside className="lg:sticky lg:top-20 lg:self-start">
            <div className={cn(surface.panel, 'p-5')}>
              <h2 className="text-[13px] font-medium text-muted-foreground">{t.summary}</h2>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
                <dt className="text-muted-foreground">{t.step.stack}</dt><dd className="text-right text-foreground">{t.stacks[stack].name}</dd>
                <dt className="text-muted-foreground">{t.layer}</dt><dd className="text-right text-foreground">{spec.layer} · {SETTLEMENTS[spec.settlement]?.name}</dd>
                <dt className="text-muted-foreground">{t.chainId}</dt><dd className="text-right font-mono text-foreground">{String(spec.chainId)}</dd>
                <dt className="text-muted-foreground">Token</dt><dd className="text-right font-mono text-foreground">{spec.token.symbol}</dd>
                <dt className="text-muted-foreground">{t.supply}</dt><dd className="text-right font-mono text-foreground">{Number(spec.token.supply).toLocaleString(CS_SPEC_LANG[lang])}</dd>
              </dl>
              {fileCount > 0 && <p className="mt-3 text-[12px] text-muted-foreground">{t.files(fileCount)}</p>}
              <button type="button" className={cn(primaryButton, 'mt-5 w-full')} disabled={busy || !name.trim()} onClick={() => void create()}>
                {busy ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{t.creating}</> : t.create}
              </button>
              <p className="mt-2 text-[12px] text-muted-foreground">{t.createNote}</p>
              {error && <p role="alert" className="mt-3 text-[13px] text-[#e0533d]">{error}</p>}
            </div>
            <ul className="mt-4 space-y-1.5 px-1 text-[12px] leading-snug text-muted-foreground">
              {t.rules.map((r) => <li key={r}>{r}</li>)}
            </ul>
          </aside>
        </div>
      )}
    </AppShell>
  )
}
