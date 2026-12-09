// Botão "Trade AI" do Vertal Chat. Com VITE_VERTAL_TRADE desligado (padrão) não renderiza NADA: a tela existente
// fica idêntica. Ligado, só aparece se o servidor liberar este usuário.
import { useNavigate } from 'react-router-dom'
import { LineChart } from 'lucide-react'
import { useVertalTradeAccess } from '@/lib/vertalTrade/client'
import { VERTAL_TRADE_ROUTE } from '@/lib/vertalTrade/config'

export function VertalTradeEntryButton({ enabledOverride }: { enabledOverride?: boolean }) {
  const navigate = useNavigate()
  const access = useVertalTradeAccess(enabledOverride)
  if (access !== 'allowed') return null
  return (
    <button type="button" data-testid="vertal-trade-entry" onClick={() => navigate(VERTAL_TRADE_ROUTE)} title="Vertal Trade AI (testnet)"
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">
      <LineChart className="h-3.5 w-3.5" aria-hidden />
      <span className="hidden sm:inline">Trade AI</span>
    </button>
  )
}

export default VertalTradeEntryButton
