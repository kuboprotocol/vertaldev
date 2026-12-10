// Vertal Chain Studio · correções de 10/12/2026 (regressões):
// (a) aba da rede aparece sem recarregar e com rótulo próprio (EN "Chain", não repete a aba "Network");
// (b) ficha do Chat com "Chain ID:" vazio → o Vertal escolhe um livre (conferido ao vivo) e o número aparece;
// (c) o cartão do Chat conta todos os arquivos (antes cortava em 40 e dizia "40 arquivos" com 58 gravados).
import { describe, expect, it, vi } from 'vitest'
import { normalizeSpec, parseSpecText, replaceSpecText, specChainIdBlank, specToText } from '../../supabase/functions/_shared/chainStudio/spec'
import { chainStudioEdge, pickFreeChainId } from '../../supabase/functions/_shared/chainStudio/edge'
import { filesFromVibeSteps } from '../../supabase/functions/_shared/vertalPersonaV21'
import { CHAIN_STUDIO_CHAT_RULES } from '../../supabase/functions/_shared/chainStudio/kit'
import { chainCardLine, chainCardTitle, resolveChainSpecPrompt } from '@/lib/chainStudio/specPrompt'
import { CS_UI, chainUiLang } from '@/lib/chainStudio/ui'
import { notifyChainRefresh, CHAIN_REFRESH_EVENT } from '@/lib/chainStudio/project'
import { summarizeVibeStream } from '@/lib/chatAgent/vibeBridge'
import { filesApplied, filesInPreview, moreFiles } from '@/lib/chatAgent/chatCardLang'

const OWNER = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const ON = { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_CHAIN_STUDIO_ENABLED: 'true' }) }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const rateLimit = async () => ({ ok: true })

const CHAT_SPEC = [
  'Crie a rede, por favor.',
  'CHAIN SPEC (Vertal Chain Studio)',
  'Stack: op-stack',
  'Name: Vertal Smoke',
  'Chain ID:',
  'Layer: L2',
  'Settlement: sepolia',
  'Token: VSM | Vertal Smoke Token | supply 1000000 | cap 10000000',
  'Contracts: erc20',
  'Language: pt-BR',
  '',
  'Obrigado!',
].join('\n')

describe('(b) chain ID escolhido pelo Vertal', () => {
  it('detecta o campo vazio e reescreve a ficha com o número', () => {
    expect(specChainIdBlank(CHAT_SPEC)).toBe(true)
    expect(specChainIdBlank(CHAT_SPEC.replace('Chain ID:', 'Chain ID: 777001'))).toBe(false)
    expect(specChainIdBlank('sem ficha')).toBe(false)
    const spec = normalizeSpec({ stack: 'op-stack', name: 'Vertal Smoke', chainId: 777002 })
    const out = replaceSpecText(CHAT_SPEC, spec)
    expect(out).toContain('Chain ID: 777002')
    expect(out.startsWith('Crie a rede, por favor.\n')).toBe(true)
    expect(out.endsWith('\nObrigado!')).toBe(true)
    expect(out.match(/CHAIN SPEC/g)?.length).toBe(1)
    expect(parseSpecText(out)?.chainId).toBe(777002)
  })

  it('pula os chain IDs já usados na lista ao vivo', () => {
    const first = pickFreeChainId('vertal-smoke', null)
    const next = pickFreeChainId('vertal-smoke', new Map([[first, 'Alguém']]))
    expect(next).not.toBe(first)
    expect(next).toBeGreaterThan(0)
  })

  it('plan sem chain ID escolhe um livre conferido ao vivo', async () => {
    const taken = pickFreeChainId('vertal-smoke', null)
    const fakeFetch = (async () => new Response(JSON.stringify([{ chainId: taken, name: 'Já existe' }]))) as unknown as typeof fetch
    const r = await chainStudioEdge({ id: OWNER }, { op: 'plan', spec: { stack: 'op-stack', name: 'Vertal Smoke' } }, { env: ON, json, rateLimit, fetch: fakeFetch })
    const b = await r.json()
    expect(b.ok).toBe(true)
    expect(b.chainIdAuto).toBe(true)
    expect(b.chainIdCheck).toBe('free')
    expect(b.spec.chainId).not.toBe(taken)
    expect(b.specText).toContain(`Chain ID: ${b.spec.chainId}`)
  })

  it('o Chat manda a ficha com o número e conta qual foi', async () => {
    const call = vi.fn(async () => ({ ok: true, spec: normalizeSpec({ stack: 'op-stack', name: 'Vertal Smoke', chainId: 8123456 }), problems: [], chainIdCheck: 'free' as const }))
    const r = await resolveChainSpecPrompt(CHAT_SPEC, call as never)
    expect(r.chainId).toBe(8123456)
    expect(r.check).toBe('free')
    expect(r.prompt).toContain('Chain ID: 8123456')
    const sent = (call.mock.calls[0] as unknown as [string, { spec: Record<string, unknown> }])[1].spec
    expect(sent.chainId).toBeUndefined()
    // ficha com número ou texto sem ficha → nada muda, nem chama o servidor
    const same = await resolveChainSpecPrompt(specToText(normalizeSpec({ stack: 'op-stack', name: 'X Net', chainId: 777003 })), call as never)
    expect(same.chainId).toBeUndefined()
    expect((await resolveChainSpecPrompt('faça um app de tarefas', call as never)).prompt).toBe('faça um app de tarefas')
    expect(call).toHaveBeenCalledTimes(1)
  })

  it('servidor fora → ainda sai um número (sem campo em branco)', async () => {
    const r = await resolveChainSpecPrompt(CHAT_SPEC, (async () => ({ ok: false, error: 'unavailable' })) as never)
    expect(r.check).toBe('unverified')
    expect(String(r.chainId)).toMatch(/^\d+$/)
    expect(r.prompt).toContain(`Chain ID: ${r.chainId}`)
  })

  it('o cartão do Chat mostra nome + chain ID (a ficha cortada escondia o número)', async () => {
    const call = vi.fn(async () => ({ ok: true, spec: normalizeSpec({ stack: 'op-stack', name: 'Vertal Smoke Tres', chainId: 89043928 }), problems: [], chainIdCheck: 'free' as const }))
    const r = await resolveChainSpecPrompt(CHAT_SPEC, call as never)
    expect(chainCardTitle(r.spec!)).toBe('Vertal Smoke Tres · chain ID 89043928')
    expect(chainCardLine(r.spec!, r.check)).toBe('**Chain ID 89043928** · chainid.network ✓')
    const given = await resolveChainSpecPrompt(specToText(normalizeSpec({ stack: 'op-stack', name: 'X Net', chainId: 777003 })), call as never)
    expect(chainCardTitle(given.spec!)).toBe('X Net · chain ID 777003')
  })

  it('regra do Chat manda dizer o chain ID', () => {
    expect(CHAIN_STUDIO_CHAT_RULES).toMatch(/SEMPRE diga esse chain ID/)
  })
})

describe('(c) contagem real de arquivos', () => {
  const paths = Array.from({ length: 58 }, (_, i) => `chain/f${i}.txt`)
  it('o stream conta prévia e commits sem teto', () => {
    const raw = paths.map((p) => `data: ${JSON.stringify({ kind: 'commit', path: p })}\n\n`).join('')
    const out = summarizeVibeStream(raw)
    expect(out.files.length).toBe(58)
    expect(out.applied).toBe(true)
    const prev = summarizeVibeStream(paths.map((p) => `data: ${JSON.stringify({ kind: 'diff', path: p })}\n\n`).join(''))
    expect(prev.files.length).toBe(58)
    expect(prev.applied).toBeUndefined()
  })
  it('a mensagem guardada também conta todos', () => {
    expect(filesFromVibeSteps(paths.map((p) => ({ kind: 'commit', path: p }))).length).toBe(58)
  })
  it('textos do cartão', () => {
    expect(filesInPreview(58, null)).toBe('58 arquivos na prévia')
    expect(filesApplied(58, null)).toBe('58 arquivos aplicados')
    expect(filesApplied(1, 'en')).toBe('1 file applied')
    expect(moreFiles(18, null)).toBe('+18 arquivos')
  })
})

describe('(a) aba da rede', () => {
  it('rótulos próprios em cada idioma, sem repetir a aba "Network"', () => {
    expect(CS_UI.en.tab).toBe('Chain')
    for (const l of ['pt', 'en', 'es'] as const) expect(CS_UI[l].tab).not.toBe('Network')
    expect(new Set([CS_UI.pt.tab, CS_UI.en.tab, CS_UI.es.tab]).size).toBe(3)
  })
  it('idioma: Ajustes → idioma do pedido → app', () => {
    expect(chainUiLang('en', 'pt-BR', 'pt-BR')).toBe('en')
    expect(chainUiLang('auto', 'en', 'pt-BR')).toBe('en')
    expect(chainUiLang(null, 'es', 'pt-BR')).toBe('es')
    expect(chainUiLang(null, null, 'en')).toBe('en')
    expect(chainUiLang(null, undefined, null)).toBe('pt')
  })
  it('fim da execução do Vibe Code avisa a aba (sem recarregar a página)', () => {
    vi.useFakeTimers()
    const seen = vi.fn()
    window.addEventListener(CHAIN_REFRESH_EVENT, seen)
    notifyChainRefresh()
    expect(seen).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(3000)
    expect(seen).toHaveBeenCalledTimes(2)
    window.removeEventListener(CHAIN_REFRESH_EVENT, seen)
    vi.useRealTimers()
  })
})
