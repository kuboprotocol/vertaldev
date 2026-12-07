// Regressão (07/12/2026): a aba vertical "Instalar como app" cobria o conteúdo
// no celular (390×844) e aparecia em português em páginas só em inglês.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { launcherMobileVisibleOn, launcherVisibleOn } from '@/lib/vertalApps/launcher'
import { pageAppsLang } from '@/lib/vertalApps/i18n'

describe('Install launcher no celular e idioma da página', () => {
  it('no celular só aparece onde não há barra de digitação', () => {
    expect(launcherMobileVisibleOn('/dashboard')).toBe(true)
    expect(launcherMobileVisibleOn('/creative/chat')).toBe(false)
    expect(launcherMobileVisibleOn('/builder/abc')).toBe(false)
    expect(launcherMobileVisibleOn('/vibe-code')).toBe(false)
    expect(launcherVisibleOn('/creative/chat')).toBe(true)
  })
  it('a aba vertical fica escondida abaixo de 640px', () => {
    const src = readFileSync(join(__dirname, '..', 'vertal-apps', 'InstallLauncher.tsx'), 'utf8')
    const tab = src.slice(src.indexOf('data-testid="vertal-apps-launcher"'), src.indexOf('</button>'))
    expect(tab).toMatch(/\bhidden\b/)
    expect(tab).toMatch(/\bsm:block\b/)
  })
  it('segue o idioma da página', () => {
    expect(pageAppsLang('/dashboard', 'pt-BR')).toBe('en')
    expect(pageAppsLang('/vibe-code', 'pt-BR')).toBe('pt')
    expect(pageAppsLang('/vibe-code', 'es')).toBe('es')
  })
})
