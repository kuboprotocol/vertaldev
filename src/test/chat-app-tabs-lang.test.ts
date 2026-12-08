// Regressão (07/12/2026, reteste ao vivo do #492): numa conversa em inglês o painel do app (Dev Code) ainda
// mostrava as abas "Prévia" / "Código".
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { appTabLabel } from '@/components/vertal-chat/ArtifactViews'

describe('Dev Code app panel tabs follow the conversation language', () => {
  it('textos', () => {
    expect(appTabLabel('preview', 'en')).toBe('Preview')
    expect(appTabLabel('code', 'en')).toBe('Code')
    expect(appTabLabel('preview', null)).toBe('Prévia')
    expect(appTabLabel('title', 'en')).toBe('App preview')
  })
  it('AppView não tem mais rótulo fixo em português', () => {
    const src = readFileSync(join(__dirname, '..', 'components', 'vertal-chat', 'ArtifactViews.tsx'), 'utf8')
    expect(src).not.toContain("'Prévia' : 'Código'")
    expect(src).toContain('<AppView html={a.html} lang={uiLang} />')
  })
})
