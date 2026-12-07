import { APP_NAME } from '@/config/brand'
import { useEffect, useState } from 'react'
import { useMemo, useRef } from 'react' // VERTAL_APP_ISOLATION
import { useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '@/integrations/supabase/client'
import { Loader2 } from 'lucide-react'
import { wrapPreviewHtml, subscribePreviewLogs, type PreviewLogEntry } from '@/lib/iframePreview'
import PreviewAuditPanel from '@/components/builder/PreviewAuditPanel'
// Isolamento do app publicado (docs/VERTAL-APP-ISOLATION.md): flag VITE_VERTAL_APP_ISOLATION; desligada = igual a antes.
import { applyStorage, isolatePublicAppHtml, parseStorageMessage, PUBLIC_APP_ALLOW_ISOLATED, PUBLIC_APP_SANDBOX_ISOLATED, readPublicAppData, vertalAppIsolationBuildEnabled, vertalAppIsolationFor, writePublicAppData } from '@/lib/vertalApps/isolation'

export default function PublicAppPage() {
  const { projectId } = useParams<{ projectId: string }>()
  const [searchParams] = useSearchParams()
  const debug = searchParams.get('debug') === '1'
  const previewId = `public-app:${projectId ?? 'unknown'}`
  const [html, setHtml] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [logs, setLogs] = useState<PreviewLogEntry[]>([])
  const [isolated, setIsolated] = useState(false) // VERTAL_APP_ISOLATION
  const frameRef = useRef<HTMLIFrameElement | null>(null) // VERTAL_APP_ISOLATION
  const appDataRef = useRef<Record<string, string>>({}) // VERTAL_APP_ISOLATION

  useEffect(() => {
    if (!projectId) { setError('Projeto não encontrado'); setLoading(false); return }

    const load = async () => {
      // VERTAL_APP_ISOLATION: decide antes de montar o iframe (o app nunca roda com a origem do site para quem está na lista).
      if (vertalAppIsolationBuildEnabled()) {
        const { data: s } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }))
        if (vertalAppIsolationFor(s.session?.user?.id ?? null)) {
          appDataRef.current = readPublicAppData(window.localStorage, projectId)
          setIsolated(true)
        }
      }
      const { data, error: err } = await supabase
        .from('published_projects' as never)
        .select('generated_code, is_published, title')
        .eq('id', projectId)
        .maybeSingle() as { data: { generated_code: string | null; is_published: boolean; title: string | null } | null; error: unknown }

      if (err || !data) {
        setError('Projeto não encontrado')
      } else if (!data.is_published) {
        setError('Este projeto não está publicado')
      } else if (!data.generated_code) {
        setError('Projeto sem conteúdo')
      } else {
        setHtml(data.generated_code)
        const appName = (data.title || '').trim()
        document.title = appName ? `${appName} · ${APP_NAME}` : `${APP_NAME} App`
      }
      setLoading(false)
    }
    load()
  }, [projectId])

  // Capture iframe console/error events (always on — used by ?debug=1 overlay
  // and useful for diagnosing black-screen reports).
  useEffect(() => {
    return subscribePreviewLogs((entry) => {
      setLogs((prev) => {
        const next = [...prev, entry]
        return next.length > 500 ? next.slice(-500) : next
      })
    }, { previewId })
  }, [previewId])

  // VERTAL_APP_ISOLATION: o documento do app é montado UMA vez (os dados salvos depois não recarregam o app).
  const isolatedDoc = useMemo(
    () => (isolated && html !== null ? isolatePublicAppHtml(wrapPreviewHtml(html, { previewId }), { appId: projectId ?? '', storage: appDataRef.current }) : ''),
    [isolated, html, previewId, projectId],
  )

  // VERTAL_APP_ISOLATION: o app isolado guarda o localStorage dele aqui (por app, no aparelho), via postMessage.
  useEffect(() => {
    if (!isolated || !projectId) return
    let timer: number | null = null
    const onMessage = (e: MessageEvent) => {
      if (!frameRef.current || e.source !== frameRef.current.contentWindow) return
      const msg = parseStorageMessage(e.data)
      if (!msg) return
      appDataRef.current = applyStorage(appDataRef.current, msg)
      if (timer) window.clearTimeout(timer)
      timer = window.setTimeout(() => writePublicAppData(window.localStorage, projectId, appDataRef.current), 250)
    }
    window.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('message', onMessage)
      if (timer) { window.clearTimeout(timer); writePublicAppData(window.localStorage, projectId, appDataRef.current) }
    }
  }, [isolated, projectId])

  if (loading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-background">
        <div className="text-center space-y-2">
          <p className="text-lg font-semibold text-foreground">{error}</p>
          <a href="/" className="text-sm text-primary hover:underline">Voltar ao início</a>
        </div>
      </div>
    )
  }

  return (
    <div className="relative w-full h-screen">
      {isolated ? (
        // VERTAL_APP_ISOLATION: mesmo srcdoc e mesmo visual, mas origem opaca (sem allow-same-origin).
        <iframe
          ref={frameRef}
          srcDoc={isolatedDoc}
          title="Published App"
          className="w-full h-full border-0"
          sandbox={PUBLIC_APP_SANDBOX_ISOLATED}
          allow={PUBLIC_APP_ALLOW_ISOLATED}
          style={{ backgroundColor: '#ffffff' }}
          data-vertal-app-isolation="on"
        />
      ) : (
      <iframe
        srcDoc={wrapPreviewHtml(html || '', { previewId })}
        title="Published App"
        className="w-full h-full border-0"
        sandbox="allow-scripts allow-forms allow-popups allow-same-origin allow-modals"
        style={{ backgroundColor: '#ffffff' }}
      />
      )}
      {debug && (
        <PreviewAuditPanel
          logs={logs}
          onClear={() => setLogs([])}
          defaultOpen
        />
      )}
      {/* Badge */}
      <a
        href="https://kubovibe.dev"
        target="_blank"
        rel="noopener noreferrer"
        className="fixed bottom-4 right-4 z-50 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-background/90 backdrop-blur-sm border border-border/50 shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 text-xs font-medium text-muted-foreground hover:text-foreground group"
      >
        <span className="inline-block w-2 h-2 rounded-full bg-primary group-hover:animate-pulse" />
        Built with <span className="font-semibold text-foreground">{APP_NAME}</span>
      </a>
    </div>
  )
}
