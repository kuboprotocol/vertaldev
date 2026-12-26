/**
 * Regressão (smoke test 2026-12-08): /pricing tinha um <span className="sr-only"> com
 * Object.keys(PLAN_CONFIG).join(','), e leitores de tela liam "free,starter,pro,premium_1,…".
 * Os ids internos dos planos nunca devem ir para o texto da página.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('/pricing não expõe ids internos de plano', () => {
  const src = readFileSync('src/pages/PricingPage.tsx', 'utf8')
  it('não renderiza a lista de chaves do PLAN_CONFIG', () => {
    expect(src).not.toMatch(/Object\.keys\(\s*PLAN_CONFIG\s*\)/)
  })
  it('não tem ids crus de plano em texto sr-only', () => {
    expect(src).not.toMatch(/sr-only[^>]*>\s*\{[^}]*PLAN_CONFIG/)
  })
})
