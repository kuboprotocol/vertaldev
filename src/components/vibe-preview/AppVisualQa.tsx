// Vertal Dev · Fase 7 (absorção do Game Kit) · QA visual de qualquer app no Preview instantâneo do Vibe Code.
// Irmão do GameSelfTest dos jogos: abre o app escondido em 390 px e 1440 px, mede o layout, tira até 4 telas e manda
// para a visão própria do Vertal (creative-router "app_qa"; cota diária app_qa_vision, sem preço novo). Só o que é grave
// e com confiança alta vai sozinho para "Corrigir erros um a um"; o resto aparece como nota no painel.
import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, Eye, Loader2, ScanEye, TriangleAlert, X } from 'lucide-react'
import { previewErrorStore } from '@/lib/vibeReview/previewErrors'
import { renderer, runAppVisionQa } from '@/lib/appQa/client'
import { APP_QA_VIEWPORTS, buildCaptureHtml, factsToFindings, visualQaLabel, type AppQaCaptureResult, type AppQaFinding, type AppQaShot } from '@/lib/appQa/capture'

const SANDBOX = 'allow-scripts allow-forms allow-popups allow-modals allow-downloads'

type Phase = 'idle' | 'capturing' | 'vision' | 'done' | 'error'

export function AppVisualQa({ html, stamp, auto }: { html: string; stamp: string; auto: boolean }) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [frame, setFrame] = useState<{ vp: (typeof APP_QA_VIEWPORTS)[number]; doc: string } | null>(null)
  const [findings, setFindings] = useState<AppQaFinding[]>([])
  const [checked, setChecked] = useState(0)
  const [err, setErr] = useState<string | undefined>()
  const [open, setOpen] = useState(false)
  const [model, setModel] = useState<string | undefined>()
  const ref = useRef<HTMLIFrameElement | null>(null)
  const waiter = useRef<((r: AppQaCaptureResult | null) => void) | null>(null)
  const runId = useRef(0)

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!ref.current || e.source !== ref.current.contentWindow) return
      const d = e.data as AppQaCaptureResult | null
      if (d && d.type === 'vibe-visualqa' && waiter.current) { const w = waiter.current; waiter.current = null; w(d) }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  const run = useCallback(async () => {
    const id = ++runId.current
    setPhase('capturing'); setFindings([]); setChecked(0); setErr(undefined); setModel(undefined)
    let lib = ''
    try { lib = await renderer() } catch { /* sem o desenhista: só a medição */ }
    const shots: AppQaShot[] = []; const dom: AppQaFinding[] = []
    for (const vp of APP_QA_VIEWPORTS) {
      if (id !== runId.current) return
      const res = await new Promise<AppQaCaptureResult | null>((resolve) => {
        const t = setTimeout(() => { waiter.current = null; resolve(null) }, 45_000)
        waiter.current = (r) => { clearTimeout(t); resolve(r) }
        setFrame({ vp, doc: buildCaptureHtml(html, lib, { id: vp.id, ratio: vp.ratio }) })
      })
      setFrame(null)
      if (res?.facts) dom.push(...factsToFindings(res.facts))
      if (res?.shots?.length) shots.push(...res.shots)
    }
    if (id !== runId.current) return
    for (const f of dom) if (f.auto) previewErrorStore.add(f.text, 'preview')
    setFindings(dom)
    if (!shots.length) { setPhase(dom.length ? 'done' : 'error'); if (!dom.length) setErr('capture'); return }
    setPhase('vision')
    const v = await runAppVisionQa(shots)
    if (id !== runId.current) return
    if (v.ok === false) { const e = (v as { error: string }).error; setErr(e); setPhase(dom.length ? 'done' : 'error'); return }
    const vis: AppQaFinding[] = (v as Extract<typeof v, { ok: true }>).problems.filter((p) => p?.text).map((p) => ({ text: p.text, auto: p.auto !== false, confidence: p.confidence, severity: p.severity === 'low' ? 'low' : 'high', source: 'vision', category: p.category, shots: p.shots }))
    for (const f of vis) if (f.auto) previewErrorStore.add(f.text, 'preview')
    setFindings([...dom, ...vis]); setChecked((v as Extract<typeof v, { ok: true }>).checked); setModel((v as Extract<typeof v, { ok: true }>).model); setPhase('done')
  }, [html])

  // Novo commit do agente (preview mudou depois de aberto) → roda sozinho uma vez por versão.
  useEffect(() => {
    setPhase('idle'); setFindings([]); setOpen(false)
    if (!auto) return
    const t = setTimeout(() => void run(), 3000)
    const ids = runId
    return () => { clearTimeout(t); ids.current++ }
  }, [stamp, auto, run])

  const autoN = findings.filter((f) => f.auto).length
  const notes = findings.length - autoN
  const label = visualQaLabel({ phase, auto: autoN, notes, checked, error: err })
  const busy = phase === 'capturing' || phase === 'vision'
  const bad = autoN > 0
  return (
    <>
      {frame && (
        <iframe key={`${stamp}-${frame.vp.id}`} ref={ref} srcDoc={frame.doc} title="QA visual" aria-hidden tabIndex={-1} sandbox={SANDBOX}
          style={{ position: 'absolute', left: -20000, top: 0, width: frame.vp.width, height: frame.vp.height, opacity: 0, pointerEvents: 'none', border: 0 }} />
      )}
      <div className="absolute bottom-2 left-2 z-10 flex max-w-[calc(100%-1rem)] flex-col items-start gap-1.5" data-testid="vibe-visual-qa">
        {open && findings.length > 0 && (
          <div className="w-[min(30rem,calc(100vw-2rem))] max-h-72 overflow-y-auto rounded-lg border border-white/10 bg-black/85 p-3 text-[11px] leading-snug text-foreground/90 shadow-xl backdrop-blur" role="dialog" aria-label="Resultado do QA visual">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-semibold">QA visual{model ? ` · ${model}` : ''}</span>
              <button type="button" className="rounded p-0.5 text-muted-foreground hover:text-foreground" onClick={() => setOpen(false)} aria-label="Fechar"><X className="h-3.5 w-3.5" /></button>
            </div>
            <ul className="space-y-2">
              {findings.map((f, i) => (
                <li key={i} className="flex gap-2">
                  <span className={`mt-0.5 shrink-0 rounded px-1 py-px text-[9px] font-semibold uppercase ${f.auto ? 'bg-amber-500/20 text-amber-200' : 'bg-white/10 text-muted-foreground'}`}>{f.auto ? 'corrigir' : 'nota'}</span>
                  <span>
                    {f.text.replace(/^\[visual-qa\]\s*/, '')}
                    <span className="ml-1 text-muted-foreground">({f.source === 'dom' ? 'medido no layout' : 'visão'}{typeof f.confidence === 'number' ? ` · ${Math.round(f.confidence * 100)}%` : ''})</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex items-center gap-1.5">
          {label && (
            <button type="button" onClick={() => findings.length && setOpen((o) => !o)} data-testid="vibe-visual-qa-label"
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] backdrop-blur ${bad || phase === 'error' ? 'border-amber-400/40 bg-amber-950/70 text-amber-200' : 'border-sky-400/30 bg-black/70 text-sky-200'}`}>
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : bad || phase === 'error' ? <TriangleAlert className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />} {label}
              {findings.length > 0 && !busy && <Eye className="h-3 w-3 opacity-70" />}
            </button>
          )}
          {!busy && (
            <button type="button" onClick={() => void run()} data-testid="vibe-visual-qa-run" title="Abre o app no celular e no computador e procura layout quebrado, texto ilegível e cara de feito por IA"
              className="flex items-center gap-1.5 rounded-full border border-white/15 bg-black/70 px-2.5 py-1 text-[10px] text-foreground/85 backdrop-blur hover:border-white/30">
              <ScanEye className="h-3 w-3" /> {phase === 'idle' ? 'Checar visual' : 'Checar de novo'}
            </button>
          )}
        </div>
      </div>
    </>
  )
}
