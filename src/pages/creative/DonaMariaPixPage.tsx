// Dona Maria Pix: subpágina do Painel Criativo (/creative/dona-maria-pix), flag VITE_DONA_MARIA_PIX
// + servidor (DONA_MARIA_PIX_ENABLED/_USER_IDS). Mostra o app de verdade (https://donamariapix.app) num iframe,
// em tela cheia, com "Abrir em nova aba" e o aviso de que, por enquanto, é só para quem mora no Brasil.
// Login: o app pede a sessão por postMessage e a conta Vertal já logada aqui vai só para donamariapix.app.
import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Check, CreditCard, ExternalLink, Globe, QrCode, Rocket } from 'lucide-react'
import { supabase } from '@/integrations/supabase/client'
import { cn } from '@/lib/utils'
import { isTestHint, type DmConnectorState } from '@/hooks/useDonaMariaPix'
import {
  DM_MSG,
  DONA_MARIA_APP_ORIGIN,
  DONA_MARIA_APP_URL,
  DONA_MARIA_DEMO_URL,
  isDonaMariaPixEnabled,
  type DonaMariaPaymentProvider,
} from '@/lib/donaMariaPix/config'
import { DM_UI, dmLang, type DmTexts } from '@/lib/donaMariaPix/i18n'
import { useDonaMariaPixAccess } from '@/lib/donaMariaPix/access'

const PAYMENT_META: Record<DonaMariaPaymentProvider, { name: string; sub: string; icon: typeof QrCode }> = {
  // Maria Pay: principal (só com o servidor liberando); AbacatePay e Stripe: secundários opcionais.
  sniperpay: { name: 'Maria Pay', sub: 'Pix · boleto', icon: QrCode },
  abacatepay: { name: 'AbacatePay', sub: 'Pix', icon: QrCode },
  stripe: { name: 'Stripe', sub: 'Cartão · Pix', icon: CreditCard },
}

export default function DonaMariaPixPage() {
  // Flag desligada: a subpágina não existe (volta para o Painel Criativo).
  if (!isDonaMariaPixEnabled()) return <Navigate to="/creative" replace />
  return <DonaMariaPixGate />
}

/** Só abre para a conta que o servidor libera (DONA_MARIA_PIX_USER_IDS); os demais voltam para /creative. */
export function DonaMariaPixGate({ accessOverride }: { accessOverride?: boolean } = {}) {
  const access = useDonaMariaPixAccess(accessOverride)
  if (access === 'checking') return <div data-testid="dona-maria-pix-checking" className="flex h-full min-h-[40vh] items-center justify-center text-sm text-muted-foreground">…</div>
  if (access !== 'allowed') return <Navigate to="/creative" replace />
  return <DonaMariaPixFrame />
}

/** Manda a sessão Vertal para o iframe SÓ quando o pedido vem do próprio iframe e da origem do app. */
export async function answerDonaMariaMessage(
  e: Pick<MessageEvent, 'origin' | 'data' | 'source'>,
  frame: Window | null | undefined,
  getToken: () => Promise<string | null | undefined>,
): Promise<'sent' | 'blocked' | null> {
  if (!frame || e.source !== frame || e.origin !== DONA_MARIA_APP_ORIGIN) return null
  const data = e.data as { type?: string; needsSession?: boolean } | null
  if (data?.type === DM_MSG.blocked) return 'blocked'
  if (data?.type !== DM_MSG.ready || !data.needsSession) return null
  const token = await getToken()
  if (!token) return null
  frame.postMessage({ type: DM_MSG.session, access_token: token }, DONA_MARIA_APP_ORIGIN)
  return 'sent'
}

export function DonaMariaPixFrame() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const t = DM_UI[dmLang(params.get('lang') ?? (typeof navigator !== 'undefined' ? navigator.language : 'pt'))]
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [blocked, setBlocked] = useState(false)

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      void answerDonaMariaMessage(e, frameRef.current?.contentWindow, async () => (await supabase.auth.getSession()).data.session?.access_token)
        .then((r) => { if (r === 'blocked') setBlocked(true) })
        .catch(() => {})
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  const newTab = (
    <a
      href={DONA_MARIA_APP_URL}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="dona-maria-pix-new-tab"
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border/60 px-3 py-1 text-xs font-medium hover:border-primary/50"
    >
      {t.openNewTab} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
    </a>
  )

  return (
    <div data-testid="dona-maria-pix-frame-page" className="flex h-[100dvh] flex-col overflow-hidden bg-background text-foreground">
      <header className="flex shrink-0 items-center gap-2 border-b border-border/40 px-2 py-2 sm:px-4" style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}>
        <button type="button" onClick={() => navigate('/creative')} aria-label={t.back} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-foreground">
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <QrCode className="h-5 w-5 shrink-0 text-primary" aria-hidden />
        <h1 className="min-w-0 flex-1 truncate text-[15px] font-semibold" translate="no">{t.frameTitle}</h1>
        {newTab}
      </header>
      {blocked && (
        <p role="status" data-testid="dona-maria-pix-blocked" className="shrink-0 bg-primary/10 px-4 py-2 text-xs">
          {t.cookiesBlocked}
        </p>
      )}
      <iframe
        ref={frameRef}
        src={DONA_MARIA_APP_URL}
        title={t.frameTitle}
        data-testid="dona-maria-pix-iframe"
        allow="microphone; clipboard-write"
        className="min-h-0 w-full flex-1 border-0 bg-white"
      />
      <footer className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-border/40 px-3 py-2 text-center text-xs text-muted-foreground" style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}>
        <span data-testid="dona-maria-pix-brazil-only">{t.brazilOnly}</span>
        <a href={DONA_MARIA_APP_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-foreground">{t.openNewTab}</a>
      </footer>
    </div>
  )
}

export function PaymentStrip({
  t, connectors, provider, onChoose, sniperpay = false,
}: {
  t: DmTexts
  connectors: DmConnectorState[]
  provider: DonaMariaPaymentProvider | null
  onChoose: (p: DonaMariaPaymentProvider) => void
  /** Maria Pay liberada para a conta: vira o cartão principal (largura toda) e os outros, opcionais. */
  sniperpay?: boolean
}) {
  const navigate = useNavigate()
  const state = (slug: string) => connectors.find((c) => c.slug === slug)
  const cloudflare = state('cloudflare')

  return (
    <section aria-label={t.payTitle} data-testid="dona-maria-pix-strip" className="shrink-0 border-b border-border/40 px-3 pb-3 sm:px-4">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
        <p className="text-xs text-muted-foreground"><strong className="font-semibold text-foreground">{t.payTitle}.</strong> {t.payHint}</p>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(PAYMENT_META) as DonaMariaPaymentProvider[]).filter((slug) => slug !== 'sniperpay' || sniperpay).map((slug) => {
            const meta = PAYMENT_META[slug]
            const main = sniperpay && slug === 'sniperpay'
            const s = state(slug)
            const inUse = provider === slug
            const Icon = meta.icon
            return (
              <div
                key={slug}
                data-testid={`dmp-pay-${slug}`}
                className={cn(
                  'flex items-center gap-2 rounded-2xl border px-3 py-2',
                  main && 'col-span-2',
                  inUse ? 'border-primary/60 bg-primary/10' : 'border-border/60 bg-card/40',
                )}
              >
                <Icon className="h-5 w-5 shrink-0 text-primary" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{meta.name} <span className="text-xs text-muted-foreground">· {meta.sub}{sniperpay ? ` · ${main ? t.main : t.optional}` : ''}</span></span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {s?.connected ? t.connected : t.notConnected}
                    {s?.connected && isTestHint(slug, s.hint) ? ` · ${t.testMode}` : ''}
                  </span>
                </span>
                {!s?.connected ? (
                  <button type="button" onClick={() => navigate(`/connectors/${slug}/setup`)} className="rounded-full border border-border/60 px-3 py-1 text-xs font-medium hover:border-primary/50">
                    {t.connect}
                  </button>
                ) : inUse ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-medium text-primary"><Check className="h-3.5 w-3.5" aria-hidden />{t.chosen}</span>
                ) : (
                  <button type="button" onClick={() => onChoose(slug)} className="rounded-full border border-border/60 px-3 py-1 text-xs font-medium hover:border-primary/50">
                    {t.choose}
                  </button>
                )}
              </div>
            )
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground/80" title={t.publishHint}>{t.publishTitle}:</span>
          <button type="button" onClick={() => navigate('/connectors/cloudflare/setup')} className="inline-flex items-center gap-1 rounded-full border border-border/50 px-2 py-0.5 hover:border-primary/50">
            <Globe className="h-3 w-3" aria-hidden /> Cloudflare · {cloudflare?.connected ? t.connected : t.notConnected}
          </button>
          <button type="button" onClick={() => navigate('/connectors/ecosystem/vertal-app')} className="inline-flex items-center gap-1 rounded-full border border-border/50 px-2 py-0.5 hover:border-primary/50">
            <Rocket className="h-3 w-3" aria-hidden /> Vertal.app
          </button>
          <a href={DONA_MARIA_DEMO_URL} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 underline-offset-2 hover:underline">
            {t.demo} <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        </div>
      </div>
    </section>
  )
}
