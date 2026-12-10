// Vertal Chain Studio · parte do navegador: entrega ao Vibe Code, ferramenta do chat, leitura do projeto e textos.
import { describe, expect, it, vi } from 'vitest'
import { chainStudioUrl, saveChainHandoff, takeChainHandoff } from '@/lib/chainStudio/handoff'
import { latestByPath, parseChainProject } from '@/lib/chainStudio/project'
import { CS_UI, csLang } from '@/lib/chainStudio/ui'
import { buildChainProject } from '../../supabase/functions/_shared/chainStudio/blueprints'
import { normalizeSpec } from '../../supabase/functions/_shared/chainStudio/spec'

vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: vi.fn() }, from: vi.fn() } }))
const { runChainStudio } = await import('@/lib/chainStudio/runChainStudio')

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } }

describe('entrega ao Vibe Code', () => {
  it('a ficha vai uma vez só, só para o projeto certo e expira', () => {
    const s = mem()
    saveChainHandoff('p1', 'CHAIN SPEC', s, 1000)
    expect(takeChainHandoff('p2', s, 1000)).toBeNull()
    expect(takeChainHandoff('p1', s, 2000)).toBe('CHAIN SPEC')
    expect(takeChainHandoff('p1', s, 2000)).toBeNull()
    saveChainHandoff('p1', 'x', s, 0)
    expect(takeChainHandoff('p1', s, 11 * 60_000)).toBeNull()
  })
  it('URL da tela com o que o chat sabe', () => {
    expect(chainStudioUrl()).toBe('/chain-studio')
    expect(chainStudioUrl({ stack: 'op-stack', name: 'Vertal L2', symbol: 'VTL' })).toBe('/chain-studio?stack=op-stack&name=Vertal+L2&symbol=VTL')
  })
})

describe('ferramenta chain_studio do chat', () => {
  it('fora da allowlist → avisa e não abre nada', async () => {
    const open = vi.fn()
    const r = await runChainStudio({ tool: 'chain_studio', op: 'open' }, { call: (async () => ({ ok: false, error: 'not_found' })) as never, open })
    expect(r.result.ok).toBe(false)
    expect(open).not.toHaveBeenCalled()
  })
  it('liberado → abre /chain-studio com stack, nome e símbolo', async () => {
    const open = vi.fn()
    const r = await runChainStudio({ tool: 'chain_studio', op: 'open', stack: 'op-stack', name: 'Rede X', symbol: 'RX' }, { call: (async () => ({ ok: true, stacks: [], contracts: [] })) as never, open })
    expect(r.result.ok).toBe(true)
    expect(open).toHaveBeenCalledWith('/chain-studio?stack=op-stack&name=Rede+X&symbol=RX')
  })
})

describe('aba Rede do Vibe Code', () => {
  it('lê o projeto gerado (última versão de cada arquivo)', () => {
    const files = buildChainProject(normalizeSpec({ stack: 'op-stack', name: 'Vertal L2', token: { symbol: 'VTL' } })).files
    const rows = Object.entries(files).map(([path, content]) => ({ path, content, version: 2 }))
    rows.push({ path: 'chain-studio.json', content: '{}', version: 1 })
    const p = parseChainProject(latestByPath(rows))
    expect(p?.marker.spec.name).toBe('Vertal L2')
    expect(p?.config?.token.symbol).toBe('VTL')
    expect(p?.startCommand).toBe('make op-up')
    expect(p?.sources.length).toBeGreaterThan(0)
  })
  it('projeto comum → sem aba', () => {
    expect(parseChainProject(new Map([['src/App.tsx', 'x']]))).toBeNull()
    expect(parseChainProject(new Map([['chain-studio.json', '{"kit":"outro"}']]))).toBeNull()
  })
})

describe('textos', () => {
  it('pt, en e es têm as mesmas chaves', () => {
    expect(csLang('en-US')).toBe('en'); expect(csLang('es')).toBe('es'); expect(csLang(null)).toBe('pt')
    const keys = (o: object) => Object.keys(o).sort()
    expect(keys(CS_UI.en)).toEqual(keys(CS_UI.pt))
    expect(keys(CS_UI.es)).toEqual(keys(CS_UI.pt))
  })
})
