// Vertal Chain Studio · aba "Rede" do Vibe Code: status da rede (RPC), explorer, adicionar à MetaMask e deploy dos
// contratos padrão com a carteira do próprio usuário (deploy.ts; mainnet impossível). Só aparece em projeto do Chain Studio
// e com a conta liberada no servidor.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Copy, ExternalLink, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { focusRing, primaryButton, secondaryButton, surface } from '@/components/site'
import { getSchedulerLangSetting, useSchedulerUiLang } from '@/lib/chatScheduler/client'
import { CS_UI, chainUiLang } from '@/lib/chainStudio/ui'
import type { ChainProject } from '@/lib/chainStudio/project'
import { changedContracts, deployAllowed, planDeploy, runDeploy, type DeployResult, type Eip1193Like } from '@/lib/chainStudio/deploy'
import { addNetworkParams } from '../../../supabase/functions/_shared/chainStudio/blueprints'
import { STACK_INFO } from '../../../supabase/functions/_shared/chainStudio/spec'

const wallet = (): Eip1193Like | null => (typeof window !== 'undefined' ? ((window as unknown as { ethereum?: Eip1193Like }).ethereum ?? null) : null)

/** eth_blockNumber direto no RPC da rede (normalmente a máquina do dono: http://127.0.0.1). */
async function probeRpc(rpc: string): Promise<number | null> {
  if (!/^https?:\/\//.test(rpc) || rpc.includes('<')) return null
  try {
    const ctl = new AbortController()
    const h = setTimeout(() => ctl.abort(), 4000)
    const r = await fetch(rpc, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }), signal: ctl.signal })
    clearTimeout(h)
    const j = (await r.json()) as { result?: string }
    return j.result ? Number.parseInt(j.result, 16) : null
  } catch {
    return null
  }
}

function Row({ k, v, copyLabel, copiedLabel }: { k: string; v: string; copyLabel: string; copiedLabel: string }) {
  const [done, setDone] = useState(false)
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <span className="text-[13px] text-muted-foreground">{k}</span>
      <span className="flex min-w-0 items-center gap-2">
        <code className="truncate font-mono text-[12px] text-foreground">{v}</code>
        <button type="button" aria-label={done ? copiedLabel : copyLabel} className={cn('rounded p-1 text-muted-foreground hover:text-foreground', focusRing)}
          onClick={() => { void navigator.clipboard?.writeText(v).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }) }}>
          {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
        </button>
      </span>
    </div>
  )
}

export function ChainStudioPanel({ project }: { project: ChainProject }) {
  const appLang = useSchedulerUiLang()
  const t = CS_UI[chainUiLang(getSchedulerLangSetting(), project.marker.spec.lang, appLang)] // Ajustes → idioma do pedido → app
  const { marker, config, sources, startCommand } = project
  const spec = marker.spec
  const evm = STACK_INFO[spec.stack]?.evm ?? false
  const rpc = String(marker.network?.rpc ?? '')
  const [block, setBlock] = useState<number | null | 'checking'>('checking')
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [changed, setChanged] = useState<string[]>([])
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<Array<DeployResult | { id: string; label: string; status: 'signing' | 'pending' }>>([])
  const [addresses, setAddresses] = useState<Record<string, string>>({})

  const check = useCallback(async () => { setBlock('checking'); setBlock(await probeRpc(rpc)) }, [rpc])
  useEffect(() => { void check() }, [check])
  useEffect(() => { void changedContracts(sources).then(setChanged).catch(() => setChanged([])) }, [sources])

  const steps = useMemo(() => (evm && config ? planDeploy(config) : []), [evm, config])
  const ownChainId = evm ? Number(spec.chainId) : null

  const addToMetaMask = async () => {
    setError(null); setNote(null)
    const w = wallet()
    if (!w) return setError(t.noWallet)
    const params = addNetworkParams(spec, rpc)
    if (!params) return setError(t.nonEvm)
    try {
      await w.request({ method: 'wallet_addEthereumChain', params: [params] })
      setNote(t.addedMetaMask)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const deploy = async () => {
    setError(null); setNote(null); setProgress([])
    const w = wallet()
    if (!w) return setError(t.noWallet)
    try {
      const cid = Number.parseInt(String(await w.request({ method: 'eth_chainId' })), 16)
      if (!deployAllowed(cid, ownChainId)) return setError(t.wrongNet)
      setRunning(true)
      const r = await runDeploy(w, steps, {
        ownChainId,
        onStep: (s) => setProgress((prev) => [...prev.filter((x) => x.id !== s.id), s]),
      })
      setAddresses(r.addresses)
      setNote(t.deployed)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setRunning(false)
    }
  }

  const explorer = marker.network?.explorer || ''
  return (
    <div className="h-full overflow-auto p-5">
      <header className="mb-5">
        <h3 className="text-[15px] font-medium text-foreground">{spec.name}</h3>
        <p className="mt-1 text-[13px] text-muted-foreground">{STACK_INFO[spec.stack]?.label} · {spec.layer} · chain ID <span className="font-mono">{String(spec.chainId)}</span></p>
      </header>

      <section className={cn(surface.panel, 'mb-4 p-4')}>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] text-muted-foreground">{t.status}</span>
          <span className="flex items-center gap-2 text-[13px]" aria-live="polite">
            {block === 'checking' ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden />
              : block !== null ? <><span className="h-1.5 w-1.5 rounded-full bg-[#4fb286]" aria-hidden /><span className="text-foreground">{t.online(block.toLocaleString())}</span></>
              : <span className="text-muted-foreground">{t.offline}</span>}
            <button type="button" className={cn('rounded px-2 py-0.5 text-[12px] text-primary hover:underline', focusRing)} onClick={() => void check()}>{t.check}</button>
          </span>
        </div>
        <div className="mt-2 divide-y divide-white/[0.06]">
          {rpc && <Row k={t.rpc} v={rpc} copyLabel={t.copy} copiedLabel={t.copied} />}
          {startCommand && <Row k={t.runLocal} v={startCommand} copyLabel={t.copy} copiedLabel={t.copied} />}
          {explorer && (
            <div className="flex items-center justify-between py-2">
              <span className="text-[13px] text-muted-foreground">{t.explorer}</span>
              <a href={explorer} target="_blank" rel="noreferrer" className={cn('inline-flex items-center gap-1 text-[13px] text-primary hover:underline', focusRing)}>{explorer.replace(/^https?:\/\//, '')}<ExternalLink className="h-3 w-3" aria-hidden /></a>
            </div>
          )}
        </div>
        <div className="mt-3">
          {evm ? <button type="button" className={cn(secondaryButton, 'px-3.5 py-1.5 text-[13px]')} onClick={() => void addToMetaMask()}>{t.addMetaMask}</button>
            : <p className="text-[13px] text-muted-foreground">{t.nonEvm}</p>}
        </div>
      </section>

      {evm && steps.length > 0 && (
        <section className={cn(surface.panel, 'p-4')}>
          <h4 className="text-[14px] font-medium text-foreground">{t.deployTitle}</h4>
          <p className="mt-1 text-[13px] text-muted-foreground">{t.deployLead}</p>
          {changed.length > 0 ? (
            <p className="mt-3 text-[13px] text-muted-foreground">{t.changed(changed.map((p) => p.split('/').pop()).join(', '))}</p>
          ) : (
            <>
              <ol className="mt-3 space-y-1 text-[13px]">
                {steps.map((s) => {
                  const p = progress.find((x) => x.id === s.id)
                  const done = p && 'hash' in p
                  return (
                    <li key={s.id} className="flex items-center justify-between gap-3">
                      <span className={done ? 'text-foreground' : 'text-muted-foreground'}>{s.label}</span>
                      <span className="text-[12px] text-muted-foreground">
                        {done ? <Check className="h-3.5 w-3.5 text-[#4fb286]" aria-hidden /> : p && 'status' in p ? (p.status === 'signing' ? t.stepSigning : t.stepPending) : null}
                      </span>
                    </li>
                  )
                })}
              </ol>
              <button type="button" className={cn(primaryButton, 'mt-4 px-4 py-2 text-[14px]')} disabled={running} onClick={() => void deploy()}>
                {running ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{t.deploying}</> : t.deployBtn}
              </button>
            </>
          )}
          {Object.keys(addresses).length > 0 && (
            <div className="mt-4 divide-y divide-white/[0.06]">
              <p className="pb-1 text-[12px] text-muted-foreground">{t.addresses}</p>
              {Object.entries(addresses).map(([k, v]) => <Row key={k} k={k} v={v} copyLabel={t.copy} copiedLabel={t.copied} />)}
            </div>
          )}
        </section>
      )}

      {(note || error) && <p role="status" aria-live="polite" className={cn('mt-4 text-[13px]', error ? 'text-[#e0533d]' : 'text-muted-foreground')}>{error ?? note}</p>}
    </div>
  )
}
