// Atalho "Configurações · Memória" no Perfil. Só aparece com VITE_VERTAL_MEMORY_IMPORT ligado no build;
// quem não está na allowlist do servidor abre a tela e vê "ainda não liberado".
import { Link } from 'react-router-dom'
import { Brain, ChevronRight } from 'lucide-react'
import { isMemoryImportEnabled, MEMORY_IMPORT_ROUTE } from '@/lib/memoryImport/client'
import { MEMORY_UI, currentMemoryUiLang } from '@/lib/memoryImport/i18n'

export function MemoryImportSettingsLink() {
  if (!isMemoryImportEnabled()) return null
  const t = MEMORY_UI[currentMemoryUiLang()]
  return (
    <Link
      to={MEMORY_IMPORT_ROUTE}
      className="flex items-center gap-4 rounded-2xl border border-white/[0.06] bg-card/50 p-5 transition-colors hover:bg-card/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <Brain className="h-5 w-5 shrink-0 text-primary" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-foreground">{t.settingsLinkTitle}</span>
        <span className="mt-0.5 block text-sm text-muted-foreground">{t.settingsLinkText}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  )
}
