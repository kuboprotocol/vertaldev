import { useEffect, useMemo, useState } from 'react'
import { CHAIN } from './chain'
import { formatUnits, hexToNumber, injectedWallet, rpc } from './rpc'

type Live = { block: number | null; gasGwei: string | null; ok: boolean }
const EMPTY: Live = { block: null, gasGwei: null, ok: false }

function useLive(url: string | null, evm: boolean, everyMs = 6000): Live {
  const [live, setLive] = useState<Live>(EMPTY)
  useEffect(() => {
    if (!url || !evm || !/^https?:\/\//.test(url)) { setLive(EMPTY); return }
    let stop = false
    const tick = async () => {
      try {
        const [b, g] = await Promise.all([rpc<string>(url, 'eth_blockNumber'), rpc<string>(url, 'eth_gasPrice')])
        if (!stop) setLive({ block: hexToNumber(b), gasGwei: (hexToNumber(g) / 1e9).toFixed(3), ok: true })
      } catch {
        if (!stop) setLive((l) => ({ ...l, ok: false }))
      }
    }
    void tick()
    const id = setInterval(tick, everyMs)
    return () => { stop = true; clearInterval(id) }
  }, [url, evm, everyMs])
  return live
}

function Copy({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      className="ghost"
      onClick={() => { void navigator.clipboard?.writeText(text); setDone(true); setTimeout(() => setDone(false), 1400) }}
    >
      {done ? CHAIN.text.copied : label}
    </button>
  )
}

export default function App() {
  const t = CHAIN.text
  const [rpcUrl, setRpcUrl] = useState<string>(CHAIN.network.rpc)
  const [note, setNote] = useState('')
  const settlementLive = useLive(CHAIN.settlement.rpc, CHAIN.settlement.evm)
  const chainLive = useLive(rpcUrl, CHAIN.evm, 4000)

  const addParams = useMemo(() => ({ ...(CHAIN.wallet.addNetwork ?? {}), rpcUrls: [rpcUrl] }), [rpcUrl])

  async function addToMetaMask() {
    const w = injectedWallet()
    if (!w) { setNote(t.noWallet); return }
    try {
      await w.request({ method: 'wallet_addEthereumChain', params: [addParams] })
      setNote(t.added)
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e))
    }
  }

  async function addToKeplr() {
    const k = (window as unknown as { keplr?: { experimentalSuggestChain(info: unknown): Promise<void> } }).keplr
    if (!k || !CHAIN.wallet.keplr) { setNote('Keplr?'); return }
    try { await k.experimentalSuggestChain(CHAIN.wallet.keplr); setNote(t.added) } catch (e) { setNote(String(e)) }
  }

  return (
    <main>
      <header>
        <p className="eyebrow">{t.consoleTitle} · {CHAIN.stackLabel}</p>
        <h1>{CHAIN.name}</h1>
        <p className="sub">
          {CHAIN.layer} · {CHAIN.settlement.name} · ID <code>{String(CHAIN.chainId)}</code>
        </p>
      </header>

      <section className="grid two">
        <article className="card">
          <div className="row"><h2>{t.settlement}</h2><span className={settlementLive.ok ? 'dot on' : 'dot'} /></div>
          <p className="muted">{CHAIN.settlement.name}</p>
          {CHAIN.settlement.evm ? (
            <dl>
              <div><dt>{t.block}</dt><dd>{settlementLive.block?.toLocaleString() ?? '—'}</dd></div>
              <div><dt>{t.gas}</dt><dd>{settlementLive.gasGwei ? `${settlementLive.gasGwei} gwei` : '—'}</dd></div>
            </dl>
          ) : <p className="muted small">{CHAIN.settlement.rpc}</p>}
        </article>

        <article className="card">
          <div className="row"><h2>{t.yourChain}</h2><span className={chainLive.ok ? 'dot on' : 'dot'} /></div>
          <p className="muted">{chainLive.ok ? t.online : t.offline}</p>
          {CHAIN.evm && (
            <dl>
              <div><dt>{t.block}</dt><dd>{chainLive.block?.toLocaleString() ?? '—'}</dd></div>
              <div><dt>{t.gas}</dt><dd>{chainLive.gasGwei ? `${chainLive.gasGwei} gwei` : '—'}</dd></div>
            </dl>
          )}
          {!chainLive.ok && (
            <div className="hint">
              <span>{t.startHint}</span>
              <code>{CHAIN.startCommand}</code>
              <Copy text={CHAIN.startCommand} label={t.copy} />
            </div>
          )}
        </article>
      </section>

      <section className="card">
        <label htmlFor="rpc">{t.rpcLabel}</label>
        <div className="row gap">
          <input id="rpc" value={rpcUrl} onChange={(e) => setRpcUrl(e.target.value.trim())} spellCheck={false} />
          {CHAIN.wallet.kind === 'metamask' && <button onClick={addToMetaMask}>{t.addWallet}</button>}
          {CHAIN.wallet.kind === 'keplr' && <button onClick={addToKeplr}>{t.addKeplr}</button>}
          {CHAIN.wallet.kind === 'polkadot-js' && (
            <a className="button" href={`https://polkadot.js.org/apps/?rpc=${encodeURIComponent(CHAIN.network.ws)}`} target="_blank" rel="noreferrer">{t.openPolkadot}</a>
          )}
        </div>
        {note && <p className="muted small">{note}</p>}
      </section>

      <section className="grid two">
        <article className="card">
          <h2>{t.tokenomics}</h2>
          <dl>
            <div><dt>Token</dt><dd>{CHAIN.token.name} ({CHAIN.token.symbol})</dd></div>
            <div><dt>{t.supply}</dt><dd>{formatUnits(CHAIN.token.supplyWei, 18, 0)}</dd></div>
            <div><dt>{t.cap}</dt><dd>{formatUnits(CHAIN.token.capWei, 18, 0)}</dd></div>
          </dl>
          <p className="muted small">{t.holder}</p>
        </article>
        <article className="card">
          <h2>{t.contracts}</h2>
          <ul className="list">
            {CHAIN.contracts.map((c) => (<li key={c.id}><span>{c.label}</span><code>{c.file}</code></li>))}
            {!CHAIN.contracts.length && <li className="muted">—</li>}
          </ul>
        </article>
      </section>

      <section className="card">
        <h2>{t.runbook}</h2>
        <ol className="steps">
          {CHAIN.runbook.map((s, i) => (
            <li key={i}><p>{s.title}</p>{s.cmd && <code>{s.cmd}</code>}</li>
          ))}
        </ol>
      </section>

      <footer className="muted small">
        {t.versions}: {CHAIN.versions.join(' · ')}
      </footer>
    </main>
  )
}
