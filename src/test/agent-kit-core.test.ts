// Vertal Agent Kit: núcleo + ação agent_kit com dependências falsas (sem rede). Regressões: desligado = 404, projeto
// sempre NOVO, GitMoon explícito (não depende do envio automático), Pages com todos os agentes da conta, vigília que
// nunca envia/compra sozinha, Agent Pay só quando o pedido fala em comprar.
import { describe, expect, it, vi } from 'vitest'
import {
  expandAgentKitEnv, fillInputs, guessTemplate, isAgentIntent, isAgentKitEnabled, missingInputs, normalizeSpec, pagesFiles,
  pagesSiteSlug, readEmbeddedSpec, renderAgentApp, vigiliaPrompt,
} from '../../supabase/functions/_shared/agentKit/core'
import { type AgentKitDeps, type AgentProjectRow, handleAgentKit } from '../../supabase/functions/_shared/agentKit/handler'

const ME = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const ON = { VERTAL_AGENT_KIT_ENABLED: 'true', VERTAL_AGENT_KIT_USER_IDS: ME, VERTAL_AGENT_KIT_PAGES_KEY: 'vt_abcdefghijklmnopqrstuvwxyz012345' }

function deps(over: Partial<AgentKitDeps> = {}, llmReply = '{}') {
  const projects: AgentProjectRow[] = []
  const files: Array<{ projectId: string; path: string }> = []
  let n = 0
  const calls: Array<{ url: string; body: unknown }> = []
  const d: AgentKitDeps = {
    env: { ...ON },
    userId: ME,
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    now: () => new Date('2026-12-09T05:00:00Z'),
    sleep: async () => undefined,
    llm: vi.fn(async () => ({ content: llmReply, label: 'Vertal' })),
    store: {
      insertProject: vi.fn(async (row) => { projects.push({ id: row.id, title: row.title, generated_code: row.generated_code, updated_at: 'x' }); return { id: row.id } }),
      addFiles: vi.fn(async (projectId, fs) => { fs.forEach((f) => files.push({ projectId, path: f.path })) }),
      markPublished: vi.fn(async () => undefined),
      listAgentProjects: vi.fn(async () => projects),
      gitmoonState: vi.fn(async () => ({ repository_id: 'repo-1', repository_full_name: 'vd_x/agente', head_sha: 'abc' })),
    },
    gitmoonSync: vi.fn(async () => ({ ok: true, status: 200, body: { ok: true, repository: 'vd_x/agente', repositoryId: 'repo-1', headSha: 'def' } })),
    fetch: vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null })
      if (url.endsWith('/pages/sites')) return new Response(JSON.stringify({ site: { id: 'site-1', slug: 'agentes-5441b397' } }), { status: 200 })
      return new Response(JSON.stringify({ deployment: { id: 'd', status: 'ready' } }), { status: 201 })
    }) as unknown as typeof fetch,
    ...over,
  }
  return { d, projects, files, calls }
}

describe('interruptores', () => {
  it('desligado ou fora da lista = 404; "*" = todos', async () => {
    expect(isAgentKitEnabled({}, ME)).toBe(false)
    expect(isAgentKitEnabled({ VERTAL_AGENT_KIT_ENABLED: 'true' }, ME)).toBe(false)
    expect(isAgentKitEnabled({ VERTAL_AGENT_KIT_ENABLED: 'true', VERTAL_AGENT_KIT_USER_IDS: '*' }, 'x')).toBe(true)
    const { d } = deps({ env: {} })
    expect((await handleAgentKit({ op: 'status' }, d)).status).toBe(404)
  })
  it('lê as chaves de dentro do VERTAL_GPU_CONFIG e o segredo avulso vence', () => {
    const env = expandAgentKitEnv({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_AGENT_KIT_ENABLED: 'true', OTHER: 'x' }), VERTAL_AGENT_KIT_USER_IDS: ME })
    expect(env.VERTAL_AGENT_KIT_ENABLED).toBe('true')
    expect(env.OTHER).toBeUndefined()
  })
})

describe('intenção e rascunho', () => {
  it('reconhece "crie um agente que…" e não pega conversa comum', () => {
    expect(isAgentIntent('crie um agente que vigia preço de um produto e me avisa')).toBe(true)
    expect(isAgentIntent('Quero um agente que me mande notícias')).toBe(true)
    expect(isAgentIntent('create an agent that watches prices')).toBe(true)
    expect(isAgentIntent('o que é um agente de IA?')).toBe(false)
    expect(isAgentIntent('crie um app de tarefas')).toBe(false)
    expect(isAgentIntent('/swarm crie um agente')).toBe(false)
    expect(guessTemplate('vigia o preço do iphone')).toBe('watcher')
  })
  it('normaliza: só ferramentas do catálogo, campos com tamanho máximo, aprovação padrão "ask"', () => {
    const s = normalizeSpec({ name: 'x'.repeat(200), tools: ['web', 'hack', 'pay'], schedule: 'nunca', approvals: 'tudo' }, { id: '11111111-2222-4333-8444-555555555555', now: 'n', prompt: 'preço' })
    expect(s.name.length).toBeLessThanOrEqual(60)
    expect(s.tools).toEqual(['web', 'pay'])
    expect(s.schedule).toBe('daily8')
    expect(s.approvals).toBe('ask')
    expect(s.slug).toMatch(/-111111$/)
  })
  it('campos faltando bloqueiam a criação; prompt preenchido', () => {
    const s = normalizeSpec({ template: 'watcher' }, { id: '11111111-2222-4333-8444-555555555555', now: 'n' })
    expect(missingInputs(s).map((i) => i.key)).toEqual(['produto', 'preco_alvo'])
    expect(fillInputs('preço de {produto}', [{ key: 'produto', label: 'P', value: 'iPhone' }])).toBe('preço de iPhone')
  })
  it('plan: Agent Pay só quando o pedido fala em comprar; sem modelo usa o modelo pronto', async () => {
    const { d } = deps({}, '{"name":"Vigia","template":"watcher","tools":["web","pay"],"inputs":[{"key":"produto","label":"Produto","value":"iPhone 15"}],"runPrompt":"preço de {produto}"}')
    const r = await handleAgentKit({ op: 'plan', prompt: 'crie um agente que vigia o preço do iPhone 15' }, d)
    expect(r.status).toBe(200)
    expect((r.body.draft as { tools: string[] }).tools).toEqual(['web'])
    const { d: d2 } = deps({ llm: vi.fn(async () => { throw new Error('down') }) })
    const r2 = await handleAgentKit({ op: 'plan', prompt: 'crie um agente que vigia o preço de um produto' }, d2)
    expect((r2.body.draft as { template: string }).template).toBe('watcher')
  })
})

describe('criar', () => {
  const spec = { template: 'watcher', name: 'Vigia iPhone', goal: 'Vigia o preço do iPhone', inputs: [{ key: 'produto', label: 'Produto', value: 'iPhone 15' }], runPrompt: 'Preço de {produto}', tools: ['web', 'ai'], schedule: 'daily8' }
  it('projeto novo + agent.json/README + GitMoon explícito + Pages + vigília que não envia', async () => {
    const { d, projects, files, calls } = deps()
    const r = await handleAgentKit({ op: 'create', spec }, d)
    expect(r.status).toBe(200)
    expect(projects).toHaveLength(1)
    expect(projects[0].title).toBe('Agente · Vigia iPhone')
    expect(readEmbeddedSpec(projects[0].generated_code)?.name).toBe('Vigia iPhone')
    expect(files.map((f) => f.path).sort()).toEqual(['README.md', 'agent.json'])
    expect(d.gitmoonSync).toHaveBeenCalledWith(projects[0].id)
    expect((r.body.gitmoon as { ok: boolean }).ok).toBe(true)
    expect((r.body.page as { ok: boolean; url: string }).url).toBe(`https://vertal.app/_pages/${pagesSiteSlug(ME)}/${(r.body.agent as { slug: string }).slug}/`)
    const pub = calls.find((c) => c.url.endsWith('/publish'))!.body as { files: Array<{ path: string }> }
    expect(pub.files.map((f) => f.path)).toContain(`${(r.body.agent as { slug: string }).slug}/index.html`)
    const v = r.body.vigilia as { prompt: string; title: string }
    expect(v.title).toBe('Agente · Vigia iPhone')
    expect(v.prompt).toMatch(/peça aprovação/)
    expect(v.prompt).toMatch(/iPhone 15/)
  })
  it('segundo agente: outro projeto, e a publicação leva os dois (nenhum some)', async () => {
    const { d, projects, calls } = deps()
    await handleAgentKit({ op: 'create', spec }, d)
    await handleAgentKit({ op: 'create', spec: { ...spec, name: 'Outro' } }, d)
    expect(new Set(projects.map((p) => p.id)).size).toBe(2)
    const last = calls.filter((c) => c.url.endsWith('/publish')).pop()!.body as { files: Array<{ path: string }> }
    expect(last.files.filter((f) => f.path.endsWith('/index.html'))).toHaveLength(2)
  })
  it('sem chave do Pages: cria e guarda, mas avisa que a publicação não está configurada', async () => {
    const { d } = deps({ env: { VERTAL_AGENT_KIT_ENABLED: 'true', VERTAL_AGENT_KIT_USER_IDS: ME } })
    const r = await handleAgentKit({ op: 'create', spec }, d)
    expect(r.status).toBe(200)
    expect(r.body.page).toEqual({ ok: false, error: 'pages_not_configured' })
  })
  it('campo obrigatório vazio = 400 missing_inputs (nada é criado)', async () => {
    const { d, projects } = deps()
    const r = await handleAgentKit({ op: 'create', spec: { ...spec, inputs: [{ key: 'produto', label: 'Produto', value: '' }] } }, d)
    expect(r.status).toBe(400)
    expect(projects).toHaveLength(0)
  })
})

describe('app do agente', () => {
  it('escapa o texto do usuário e embute o agent.json sem quebrar o <script>', () => {
    const s = normalizeSpec({ name: '<img src=x onerror=alert(1)>', goal: '</script><script>alert(1)</script>' }, { id: '11111111-2222-4333-8444-555555555555', now: 'n' })
    const html = renderAgentApp(s, { runUrl: 'https://vertal.dev/agentes?agent=1', vibeUrl: 'https://vertal.dev/vibe-code', pageUrl: null })
    expect(html).not.toMatch(/<img src=x/)
    expect(html.match(/<script/g)).toHaveLength(1)
    expect(readEmbeddedSpec(html)?.goal).toBe(s.goal)
    expect(vigiliaPrompt(s).length).toBeLessThan(2000)
    expect(pagesFiles([{ spec: s, html }]).map((f) => f.path)).toEqual(['index.html', `${s.slug}/index.html`, `${s.slug}/agent.json`])
  })
})
