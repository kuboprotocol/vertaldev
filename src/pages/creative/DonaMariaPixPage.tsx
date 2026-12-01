// Dona Maria Pix: subpágina do Painel Criativo (/creative/dona-maria-pix), flag VITE_DONA_MARIA_PIX.
// É o MESMO Vertal Chat (componentes, ferramentas, painéis, comandos e o Vertal Code AI do topo),
// com a marca Dona Maria Pix, textos simples e um contexto extra para o agente
// (persona + conector de pagamento escolhido + loja). Nada de código duplicado.
import { useMemo, useRef } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Check, CreditCard, ExternalLink, Globe, QrCode, Rocket } from 'lucide-react'
import { VertalChat } from '@/components/vertal-chat/VertalChat'
import type { VertalChatPreset } from '@/components/vertal-chat/chatPreset'
import { cn } from '@/lib/utils'
import { useDonaMariaPix, isTestHint, type DmConnectorState } from '@/hooks/useDonaMariaPix'
import {
  DONA_MARIA_DEMO_URL,
  DONA_MARIA_PERSONA,
  extractCatalogFromAppPrompt,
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
  return <DonaMariaPixChat />
}

function DonaMariaPixChat() {
  const [params] = useSearchParams()
  const t = DM_UI[dmLang(params.get('lang') ?? (typeof navigator !== 'undefined' ? navigator.language : 'pt'))]
  const dm = useDonaMariaPix()
  const dmRef = useRef(dm)
  dmRef.current = dm

  const strip = <PaymentStrip t={t} connectors={dm.connectors} provider={dm.provider} onChoose={(p) => void dm.choose(p)} sniperpay={dm.sniperpayOn} />

  const preset = useMemo<VertalChatPreset>(() => ({
    name: 'Dona Maria Pix',
    greeting: (name) => t.greeting(name),
    placeholder: t.placeholder,
    disclaimer: t.disclaimer,
    starters: t.starters,
    suggestions: t.suggestions.map((s) => ({ title: s.title, text: s.text })),
    topSlot: strip,
    // Só nomes e ids: nunca chave.
    agentContext: () => ({
      persona: DONA_MARIA_PERSONA,
      ...(dmRef.current.provider ? { payment_provider: dmRef.current.provider } : {}),
      ...(dmRef.current.storeId ? { store_id: dmRef.current.storeId } : {}),
    }),
    // Ao criar a loja, salva o catálogo que o agente pôs no prompt (o preço cobrado vem daqui).
    beforeAction: async (action) => {
      if (action.tool !== 'app') return
      const catalog = extractCatalogFromAppPrompt((action as { prompt?: string }).prompt)
      if (catalog) await dmRef.current.saveCatalog(catalog)
    },
  }), [t, strip])

  return <VertalChat preset={preset} />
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
