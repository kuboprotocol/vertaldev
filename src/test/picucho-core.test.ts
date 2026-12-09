// Picucho (aditivo, desligado: VERTAL_PICUCHO_* / VITE_VERTAL_PICUCHO / VITE_VERTAL_CHAT_PLUS). Núcleo puro:
// flags (falha fechada), leitura das respostas dos modelos, ação "picucho" com LLM falso, URL pública, enxame,
// cartões de escolha, design (pids, troca de elemento, export) e Vigílias (nunca enviam nada).
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: null } })) }, functions: { invoke: vi.fn() } } }))

import { expandPicuchoEnv, isChatPlusEnabled, isPicuchoEnabled, swarmMax } from '../../supabase/functions/_shared/picucho/config'
import { normalizePlan, parseDesign, parseElement, parseJsonLoose, parseSpaceDoc, sanitizeCss, sanitizeScreenHtml } from '../../supabase/functions/_shared/picucho/parse'
import { handlePicucho, isPublicHttpUrl, type PicuchoLlm } from '../../supabase/functions/_shared/picucho/handler'
import { DESIGN_RULES } from '../../supabase/functions/_shared/picucho/prompts'
import { choiceReply, parseClarify } from '@/lib/picucho/clarify'
import { groupAgents, runSwarm, type SwarmBoard } from '@/lib/picucho/swarm'
import { designToVibePrompt, elementByPid, imagePrompts, replaceByPid, screenDocument, staticSite, tagPids, type PicuchoDesign } from '@/lib/picucho/designDoc'
import { csvToRows, spaceWithData } from '@/lib/picucho/store'
import { vigiliaSpec, isVigilia, VIGILIA_PREFIX } from '@/lib/picucho/vigilias'
import { isChatPlusBuildEnabled, isPicuchoEnabled as isPicuchoBuildOn, tabFromSearch } from '@/lib/picucho/config'

const ME = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const OTHER = '5fe61d6f-0e58-4f81-910d-a7201b47a7db'
const ON = { VERTAL_PICUCHO_ENABLED: 'true', VERTAL_PICUCHO_USER_IDS: ME, VERTAL_PICUCHO_CHAT_PLUS: 'true' }

describe('flags (servidor e front)', () => {
  it('desligado por padrão e falha fechada', () => {
    expect(isPicuchoEnabled({}, ME)).toBe(false)
    expect(isPicuchoEnabled({ VERTAL_PICUCHO_ENABLED: 'true' }, ME)).toBe(false) // lista vazia = ninguém
    expect(isPicuchoEnabled(ON, ME)).toBe(true)
    expect(isPicuchoEnabled(ON, OTHER)).toBe(false)
    expect(isPicuchoEnabled(ON, null)).toBe(false)
    expect(isChatPlusEnabled({ ...ON, VERTAL_PICUCHO_CHAT_PLUS: undefined }, ME)).toBe(false)
    expect(isChatPlusEnabled(ON, ME)).toBe(true)
    expect(isChatPlusEnabled(ON, OTHER)).toBe(false)
  })
  it('lê as chaves de dentro do VERTAL_GPU_CONFIG sem mexer nas outras', () => {
    const env = expandPicuchoEnv({ VERTAL_GPU_CONFIG: JSON.stringify({ ...ON, VERTAL_OLLAMA_URL_2: 'x', VERTAL_PICUCHO_SWARM_MAX: 20 }) })
    expect(env.VERTAL_PICUCHO_ENABLED).toBe('true')
    expect(env.VERTAL_OLLAMA_URL_2).toBeUndefined()
    expect(swarmMax(env)).toBe(8)
    expect(swarmMax({})).toBe(6)
    expect(expandPicuchoEnv({ VERTAL_GPU_CONFIG: '{quebrado' })).toEqual({ VERTAL_GPU_CONFIG: '{quebrado' })
  })
  it('front desligado por padrão', () => {
    expect(isPicuchoBuildOn({})).toBe(false)
    expect(isPicuchoBuildOn({ VITE_VERTAL_PICUCHO: 'true' })).toBe(true)
    expect(isChatPlusBuildEnabled({})).toBe(false)
    expect(isChatPlusBuildEnabled({ VITE_VERTAL_CHAT_PLUS: '1' })).toBe(true)
    expect(tabFromSearch('?tab=design')).toBe('design')
    expect(tabFromSearch('?tab=x')).toBe('agent')
  })
})

describe('leitura das respostas', () => {
  const raw = '```html\n=== STYLE ===\n:root{--accent:#d4a017}\n.btn{padding:8px}\n=== SCREEN: Início ===\n<main><h1>Olá</h1><a data-goto="Agenda">Ver</a><script>alert(1)</script><button onclick="x()">Ok</button></main>\n=== SCREEN: Agenda ===\n<style>.x{color:red}</style><section><img data-picucho-image="barber chair" alt="Cadeira"></section>\n```'
  it('separa STYLE e telas, tira script/on* e junta CSS das telas', () => {
    const d = parseDesign(raw)!
    expect(d.screens.map((s) => s.name)).toEqual(['Início', 'Agenda'])
    expect(d.screens[0].html).not.toMatch(/script|onclick/)
    expect(d.style).toMatch(/--accent/)
    expect(d.style).toMatch(/\.x\{color:red\}/)
    expect(d.screens[1].html).not.toMatch(/<style/)
  })
  it('sem marcadores usa o HTML como uma tela', () => {
    const d = parseDesign('<html><head><style>b{}</style></head><body><main>x</main></body></html>')!
    expect(d.screens).toHaveLength(1)
    expect(d.style).toMatch(/b\{\}/)
    expect(parseDesign('só texto')).toBeNull()
  })
  it('limpa CSS e HTML perigosos', () => {
    expect(sanitizeCss('@import url(https://x.com/a.css); a{background:url("https://x/y.png")}')).not.toMatch(/import|https/)
    expect(sanitizeScreenHtml('<a href="javascript:alert(1)">x</a><iframe src="//x"></iframe>')).toBe('<a href="#">x</a>')
  })
  it('elemento, documento do Space e JSON solto', () => {
    expect(parseElement('Aqui está:\n```html\n<button data-pid="p3">Agendar</button>\n```')).toBe('<button data-pid="p3">Agendar</button>')
    expect(parseSpaceDoc('```\n<!doctype html><html><body>ok</body></html>\nfim')).toMatch(/^<!doctype html>.*<\/html>$/s)
    expect(parseJsonLoose('ok: {"a":1,}')).toEqual({ a: 1 })
    expect(parseJsonLoose('nada')).toBeNull()
  })
  it('plano: tipo válido, no máximo 2 perguntas, recomendada dentro das opções', () => {
    const p = normalizePlan({ kind: 'vigilia', title: 'Preço', questions: [{ q: 'Loja?', options: ['A', 'B'], recommended: 9 }, { q: 'x', options: ['só uma'] }, { q: 'c?', options: ['1', '2'] }, { q: 'd?', options: ['1', '2'] }] }, 'p')
    expect(p.kind).toBe('vigilia')
    expect(p.when).toBe('todo dia às 8h')
    expect(p.questions).toHaveLength(2)
    expect(p.questions[0].recommended).toBe(0)
    expect(normalizePlan({ kind: 'comprar' }, 'pedido').kind).toBe('answer')
  })
  it('regras de design sem cara de IA', () => {
    expect(DESIGN_RULES).toMatch(/gradiente roxo-azul/)
    expect(DESIGN_RULES).toMatch(/emoji/)
  })
})

describe('ação picucho (LLM falso)', () => {
  const llm = (content: string): PicuchoLlm => vi.fn(async () => ({ content, label: 'Vertal Code' }))
  it('404 para quem não está liberado; status diz o que está ligado', async () => {
    expect((await handlePicucho({ op: 'status' }, { env: ON, userId: OTHER, llm: llm('') })).status).toBe(404)
    const r = await handlePicucho({ op: 'status' }, { env: ON, userId: ME, llm: llm('') })
    expect(r.body).toMatchObject({ enabled: true, chatPlus: true })
  })
  it('design devolve telas; com sistema existente mantém o STYLE', async () => {
    const r = await handlePicucho({ op: 'design', prompt: 'barbearia', style: ':root{--a:1}' }, { env: ON, userId: ME, llm: llm('=== STYLE ===\n.z{}\n=== SCREEN: A ===\n<main>a</main>') })
    expect(r.status).toBe(200)
    expect((r.body.design as { style: string }).style).toBe(':root{--a:1}')
    expect((await handlePicucho({ op: 'design', prompt: 'x' }, { env: ON, userId: ME, llm: llm('desculpe') })).status).toBe(502)
  })
  it('space recusa URL interna e lê dados públicos', async () => {
    expect((await handlePicucho({ op: 'space', prompt: 'x', url: 'http://169.254.169.254/latest' }, { env: ON, userId: ME, llm: llm('') })).body.error).toBe('url_not_public')
    const fetchMock = vi.fn(async () => new Response('a,b\n1,2'))
    const r = await handlePicucho({ op: 'space', prompt: 'painel', url: 'https://example.com/d.csv' }, { env: ON, userId: ME, llm: llm('<!doctype html><html><body>ok</body></html>'), fetch: fetchMock as unknown as typeof fetch })
    expect(r.status).toBe(200)
    expect(r.body.dataBytes).toBe(7)
  })
  it('btw e ideas só com chat plus', async () => {
    const env = { ...ON, VERTAL_PICUCHO_CHAT_PLUS: 'false' }
    expect((await handlePicucho({ op: 'btw', question: 'oi' }, { env, userId: ME, llm: llm('x') })).status).toBe(404)
    const r = await handlePicucho({ op: 'ideas', summary: 'app' }, { env: ON, userId: ME, llm: llm('{"ideas":[{"title":"A","why":"w","prompt":"p"},{"title":"B","prompt":"q"},{"title":"C","prompt":"r"},{"title":"D","prompt":"s"}]}') })
    expect((r.body.ideas as unknown[]).length).toBe(3)
  })
  it('enxame: plano limitado, verificação sem veredito aprova com nota', async () => {
    const plan = await handlePicucho({ op: 'swarm_plan', task: 't' }, { env: { ...ON, VERTAL_PICUCHO_SWARM_MAX: '2' }, userId: ME, llm: llm('{"subtasks":[{"title":"a","brief":"x"},{"title":"b","brief":"y"},{"title":"c","brief":"z"}]}') })
    expect((plan.body.subtasks as unknown[]).length).toBe(2)
    const v = await handlePicucho({ op: 'swarm_verify', task: 't', items: [{ title: 'a', output: 'o' }] }, { env: ON, userId: ME, llm: llm('???') })
    expect(v.body.verdicts).toEqual([{ index: 0, ok: true, note: 'sem veredito do verificador' }])
  })
  it('URL pública', () => {
    expect(isPublicHttpUrl('https://dados.gov.br/x.json')).toBe(true)
    for (const u of ['http://localhost/x', 'http://10.0.0.1', 'http://192.168.0.1', 'file:///etc/passwd', 'https://user:pw@x.com', 'http://[::1]/', 'http://intranet']) expect(isPublicHttpUrl(u)).toBe(false)
  })
})

describe('cartões de escolha (/grillme)', () => {
  it('pergunta + lista vira botões com a recomendada marcada', () => {
    const cards = parseClarify('Montei um rascunho.\n\nQual estilo você prefere?\n- Clássico\n- Moderno (recomendado)\n- Minimalista')
    expect(cards).toHaveLength(1)
    expect(cards[0].choices.map((c) => c.label)).toEqual(['Clássico', 'Moderno', 'Minimalista'])
    expect(cards[0].choices.find((c) => c.recommended)?.label).toBe('Moderno')
    expect(choiceReply(cards[0], cards[0].choices[1], 1)).toBe('Moderno')
  })
  it('sem marca, recomenda a primeira; sem lista, nada', () => {
    const c = parseClarify('**Para quando?**\n1. Hoje\n2. Amanhã')
    expect(c[0].choices[0].recommended).toBe(true)
    expect(parseClarify('Tudo certo? Posso seguir.')).toEqual([])
    expect(choiceReply(c[0], c[0].choices[1], 2)).toBe('Para quando: Amanhã')
  })
})

describe('enxame no navegador', () => {
  it('grupos de 2 a 4 com um verificador cada', () => {
    expect(groupAgents(3)).toEqual([[0, 1, 2]])
    expect(groupAgents(6).every((g) => g.length >= 2 && g.length <= 4)).toBe(true)
    expect(groupAgents(8)).toHaveLength(2)
  })
  it('roda, refaz o reprovado uma vez e junta', async () => {
    const calls: string[] = []
    let verifyCount = 0
    const call = vi.fn(async (op: string, p: Record<string, unknown>) => {
      calls.push(op)
      if (op === 'swarm_plan') return { ok: true, data: { subtasks: [{ title: 'A', brief: 'a' }, { title: 'B', brief: 'b' }] } }
      if (op === 'swarm_work') return { ok: true, data: { output: `feito ${p.title}${p.feedback ? ' de novo' : ''}` } }
      if (op === 'swarm_verify') {
        verifyCount++
        return { ok: true, data: { verdicts: verifyCount === 1 ? [{ index: 0, ok: true, note: '' }, { index: 1, ok: false, note: 'faltou fonte' }] : [{ index: 0, ok: true, note: 'ok' }] } }
      }
      return { ok: true, data: { result: 'final' } }
    })
    const boards: SwarmBoard[] = []
    const b = await runSwarm('t', call as never, (x) => boards.push(x))
    expect(b.phase).toBe('done')
    expect(b.result).toBe('final')
    expect(b.agents.every((a) => a.state === 'done')).toBe(true)
    expect(b.agents[1].attempts).toBe(2)
    expect(calls.filter((c) => c === 'swarm_verify')).toHaveLength(2)
    expect(boards.some((x) => x.agents.some((a) => a.state === 'working'))).toBe(true)
  })
})

describe('Vibe Design no navegador', () => {
  const design: PicuchoDesign = { id: '1', title: 'Barbearia', prompt: 'p', style: '.a{}', screens: [{ name: 'Início', html: tagPids('<main><h1>Oi</h1><a data-goto="Agenda">Ver</a><img data-picucho-image="chair" alt="Cadeira"></main>') }, { name: 'Agenda', html: tagPids('<section>x</section>') }], createdAt: 0, updatedAt: 0 }
  it('pids estáveis, troca só o elemento escolhido', () => {
    const html = design.screens[0].html
    expect(tagPids(html)).toBe(html)
    const h1 = elementByPid(html, 'p2')!
    expect(h1).toMatch(/<h1 data-pid="p2">Oi<\/h1>/)
    const next = replaceByPid(html, 'p2', '<h1 class="big">Olá <b>agora</b></h1>')
    expect(next).toMatch(/<h1 class="big" data-pid="p2">Olá <b data-pid="p2_1">agora<\/b><\/h1>/)
    expect(next).toMatch(/data-goto="Agenda"/)
  })
  it('documento do iframe tem o sistema de design e placeholder sem rede', () => {
    const doc = screenDocument('.a{color:red}', design.screens[0].html, { editable: true })
    expect(doc).toMatch(/\.a\{color:red\}/)
    expect(doc).toMatch(/data:image\/svg\+xml/)
    expect(doc).toMatch(/picucho:pick/)
    expect(imagePrompts(design)).toEqual(['chair'])
  })
  it('export: páginas ligadas, sem data-pid; prompt para o Vibe Code leva o CSS', () => {
    const files = staticSite(design)
    expect(files.map((f) => f.path)).toEqual(['index.html', 'agenda.html', 'style.css', 'DESIGN.md'])
    expect(files[0].content).toMatch(/href="agenda.html"/)
    expect(files[0].content).not.toMatch(/data-pid/)
    expect(designToVibePrompt(design)).toMatch(/\.a\{\}/)
  })
})

describe('Spaces e Vigílias', () => {
  it('dados entram como JSON inerte no Space', () => {
    const html = spaceWithData('<!doctype html><html><head></head><body></body></html>', 'nome;valor\nA;1\nB;2')
    expect(html).toMatch(/<script id="picucho-data" type="application\/json">\[\{"nome":"A","valor":"1"\}/)
    expect(spaceWithData('<html><head></head></html>', '{"x":"</script><script>alert(1)"}')).not.toMatch(/<\/script><script>alert/)
    expect(csvToRows('só uma linha')).toBeNull()
  })
  it('vigília nunca envia nem age em apps', () => {
    const spec = vigiliaSpec({ title: 'Preço', when: 'todo dia às 8h', prompt: 'ver preço' })
    expect(spec).toMatchObject({ kind: 'task', send_to: [], allow_app_actions: false, title: `${VIGILIA_PREFIX}Preço` })
    expect(String(spec.prompt)).toMatch(/Nunca enviar, publicar ou comprar/)
    expect(isVigilia({ title: 'Picucho · Preço' })).toBe(true)
    expect(isVigilia({ title: 'Lembrete' })).toBe(false)
  })
})
