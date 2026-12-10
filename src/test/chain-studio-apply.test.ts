// Vertal Chain Studio · todo arquivo do blueprint passa pela trava de gravação do Vibe Code (isSafePath + lint do "Aplicar").
import { describe, expect, it } from 'vitest'
import { buildChainProject } from '../../supabase/functions/_shared/chainStudio/blueprints'
import { CHAIN_CONTRACTS, CHAIN_STACKS, normalizeSpec } from '../../supabase/functions/_shared/chainStudio/spec'
import { isSafePath, lintGeneratedFile } from '../../supabase/functions/_shared/vibeAgentCore'

describe('blueprint × trava do Aplicar', () => {
  for (const stack of CHAIN_STACKS) {
    it(`${stack}: nenhum arquivo recusado`, () => {
      const files = buildChainProject(normalizeSpec({ stack, name: 'Vertal Smoke', token: { symbol: 'VSMK' }, contracts: [...CHAIN_CONTRACTS] })).files
      const bad: string[] = []
      for (const [p, c] of Object.entries(files)) {
        if (!isSafePath(p)) { bad.push(`${p}: caminho`); continue }
        const probs = lintGeneratedFile(p, c).filter((x) => !x.startsWith('sintaxe'))
        if (probs.length) bad.push(`${p}: ${probs.join('; ')}`)
      }
      expect(bad).toEqual([])
    })
  }
})
