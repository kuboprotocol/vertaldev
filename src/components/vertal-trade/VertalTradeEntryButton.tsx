// Botão "Trade AI" do Vertal Chat. Com VITE_VERTAL_TRADE desligado (padrão) não renderiza NADA: a tela existente
// fica idêntica. Ligado, só aparece se o servidor liberar este usuário.
// Fase 3: com VERTAL_TRADE_ALERTS ligado no servidor, mostra um ponto com os avisos novos (preço/regime/risco).
// Os avisos SÓ AVISAM — nada aqui compra, vende, aprova ou assina.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LineChart } from 'lucide-react'
import { useVertalTradeAccess } from '@/lib/vertalTrade/client'
import { VERTAL_TRADE_ROUTE } from '@/lib/vertalTrade/config'
import { useTradeAlertNotices } from '@/lib/vertalTrade/alertsClient'
import { tradeLang } from '@/lib/vertalTrade/i18n'
import { TRADE_P3_UI } from '@/lib/vertalTrade/i18nPhase3'
import { preferredUiLang } from '@/lib/vertalUiLang'

export function VertalTradeEntryButton({ enabledOverride }: { enabledOverride?: boolean }) {
  const navigate = useNavigate()
  const access = useVertalTradeAccess(enabledOverride)
  const lang = tradeLang(preferredUiLang())
  const { unread, markSeen } = useTradeAlertNotices(access === 'allowed' && enabledOverride === undefined, lang)
  const [open, setOpen] = useState(false)
  if (access !== 'allowed') return null
  const t = TRADE_P3_UI[lang].alerts
  return (
    <span className="relative inline-flex shrink-0">
      <button type="button" data-testid="vertal-trade-entry" onClick={() => navigate(VERTAL_TRADE_ROUTE)} title="Vertal Trade AI (testnet)"
        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">
        <LineChart className="h-3.5 w-3.5" aria-hidden />
        <span className="hidden sm:inline">Trade AI</span>
      </button>
      {unread.length ? (
        <button type="button" data-testid="vertal-trade-notices" aria-label={t.chatTitle} onClick={() => setOpen((v) => !v)}
          className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-foreground px-1 text-[10px] font-semibold text-background tabular-nums">
          {unread.length}
        </button>
      ) : null}
      {open && unread.length ? (
        <div role="dialog" aria-label={t.chatTitle} className="absolute right-0 top-9 z-50 w-80 rounded-2xl border border-border bg-popover p-4 text-sm shadow-lg">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t.chatTitle}</div>
          <ul className="mt-2 max-h-64 space-y-2 overflow-y-auto">{unread.map((n, i) => <li key={`${n.alert_id}-${i}`}>{n.message}</li>)}</ul>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className="rounded-full px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground" onClick={() => { markSeen(); setOpen(false) }}>OK</button>
            <button type="button" className="rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted" onClick={() => { markSeen(); setOpen(false); navigate(`${VERTAL_TRADE_ROUTE}?tab=alerts`) }}>{t.chatOpen}</button>
          </div>
        </div>
      ) : null}
    </span>
  )
}

export default VertalTradeEntryButton
