// Input Universal (UNIVERSAL_INPUT): interpretação, plano dos agentes, orquestrador com fallback, adaptadores e histórico.
import { describe, expect, it, vi } from 'vitest';
import {
  buildPlan,
  classify,
  briefToText,
  CONNECTORS,
  ConnectorError,
  createExecutors,
  interpret,
  loadSettings,
  readLocalHistory,
  resolveStatus,
  runPlan,
  runProbes,
  saveLocalRun,
  summarizeRun,
  toClientConnector,
  universalInputEnabled,
  type Executor,
  type InvokeFn,
  type RunRecord,
} from '@/lib/universalInput';

const ALL_PROBES = { audio: true, video_ai: true, avatar: true };
const caps = (text: string, att: Parameters<typeof interpret>[1] = []) =>
  Object.fromEntries(interpret(text, att).needs.map((n) => [n.capability, n.quantity]));

describe('interpretação', () => {
  it('exemplo da especificação: campanha completa', () => {
    const i = interpret('Crie uma campanha para divulgar minha empresa, com identidade visual, três imagens, um vídeo curto e uma música.');
    expect(i.lang).toBe('pt');
    expect(i.isCampaign).toBe(true);
    expect(caps(i.request)).toEqual({ brand_identity: 1, marketing: 1, image: 3, video_short: 1, music: 1 });
  });
  it('inglês e espanhol', () => {
    expect(interpret('Create a campaign for my company with two images and a song').lang).toBe('en');
    expect(caps('Create a campaign for my company with two images and a song')).toMatchObject({ marketing: 1, image: 2, music: 1 });
    const es = interpret('Crea una campaña para mi panadería con tres imágenes y una canción');
    expect(es.lang).toBe('es');
    expect(caps(es.request)).toMatchObject({ marketing: 1, image: 3, music: 1 });
  });
  it('pedidos simples', () => {
    expect(caps('Criar uma imagem de um gato astronauta')).toEqual({ image: 1 });
    expect(caps('Criar uma apresentação sobre energia solar')).toEqual({ presentation: 1 });
    expect(caps('Uma música instrumental animada')).toEqual({ music: 1 });
    expect(interpret('Uma música instrumental animada').needs[0].options).toEqual({ instrumental: true });
    expect(caps('me explique o que é juros compostos')).toEqual({ text: 1 });
    expect(caps('Faça 3 stories premium para a loja')).toEqual({ design: 3 });
    expect(interpret('Faça 3 stories premium para a loja').needs[0].options).toEqual({ format: 'story', tier: 'premium' });
  });
  it('conteúdo para redes sociais = texto + arte', () => {
    expect(caps('Gerar conteúdo para redes sociais da minha pizzaria')).toEqual({ design: 1, text: 1 });
  });
  it('projeto audiovisual = vídeo, trilha e roteiro', () => {
    expect(caps('Criar um projeto audiovisual sobre a cidade')).toMatchObject({ video_short: 1, music: 1, text: 1 });
  });
  it('limita a quantidade (protege os créditos)', () => {
    expect(caps('Crie 50 imagens de flores')).toEqual({ image: 10 });
  });
  it('anexos mudam a interpretação', () => {
    const img = [{ id: '1', name: 'foto.png', kind: 'image' as const }];
    expect(caps('editar a imagem e tirar o fundo', img)).toEqual({ image_edit: 1 });
    expect(caps('', img)).toEqual({ image_edit: 1 });
    expect(caps('faça um vídeo com essas fotos', img)).toMatchObject({ video_photos: 1 });
    expect(caps('', [{ id: '2', name: 'a.pdf', kind: 'document' }])).toEqual({ research: 1 });
    expect(caps('', [{ id: '3', name: 'a.mp3', kind: 'audio' }])).toEqual({ voice_transcription: 1 });
  });
  it('campanha sem peças ganha arte + texto', () => {
    expect(caps('Quero divulgar meu restaurante')).toEqual({ marketing: 1, design: 1, text: 1 });
  });
});

describe('plano dos agentes', () => {
  it('briefing primeiro e contexto compartilhado com as outras peças', () => {
    const plan = buildPlan(interpret('Crie uma campanha com identidade visual, três imagens, um vídeo curto e uma música'), { probes: ALL_PROBES });
    expect(plan.steps[0].id).toBe('brief');
    expect(plan.steps[0].agent).toBe('marketing');
    const others = plan.steps.slice(1);
    expect(others.map((s) => s.capability)).toEqual(['brand_identity', 'image', 'image', 'image', 'music', 'video_short']);
    for (const s of others) expect(s.dependsOn).toEqual(['brief']);
    expect(plan.steps.find((s) => s.capability === 'image')!.connectorIds).toEqual(['image_studio', 'image_via_design']);
    // 2 (briefing) + 2 (identidade) + 3×1 (imagens) + 1 (música) + 3 (vídeo curto)
    expect(plan.estimatedCredits).toBe(11);
    expect(plan.pending).toEqual([]);
  });
  it('capacidade sem integração vai para "pendente" e não executa', () => {
    const plan = buildPlan(interpret('Gere um código em python e uma planta baixa'), { probes: ALL_PROBES });
    expect(plan.steps).toEqual([]);
    expect(plan.pending.map((p) => p.capability).sort()).toEqual(['code', 'technical_drawing']);
  });
  it('verificação do servidor: música indisponível fica pendente; ainda verificando entra no plano', () => {
    const i = interpret('Uma música para meu vídeo');
    expect(buildPlan(i, { probes: { audio: false } }).pending.map((p) => p.capability)).toContain('music');
    expect(buildPlan(i, { probes: {} }).steps.map((s) => s.capability)).toContain('music');
  });
  it('área administrativa: conector desligado cai na alternativa; agente desligado vira pendente', () => {
    const i = interpret('Uma imagem de praia');
    const p1 = buildPlan(i, { probes: ALL_PROBES, overrides: { image_studio: { enabled: false } } });
    expect(p1.steps[0].connectorIds).toEqual(['image_via_design']);
    const p2 = buildPlan(i, { probes: ALL_PROBES, overrides: { image_via_design: { priority: 0 } } });
    expect(p2.steps[0].connectorIds).toEqual(['image_via_design', 'image_studio']);
    const p3 = buildPlan(i, { probes: ALL_PROBES, disabledAgents: ['image'] });
    expect(p3.steps).toEqual([]);
    expect(p3.pending[0].capability).toBe('image');
  });
  it('ferramentas que abrem não se multiplicam nem cobram no plano', () => {
    const plan = buildPlan(interpret('Duas planilhas de controle de estoque'), { probes: ALL_PROBES });
    expect(plan.steps).toHaveLength(1);
    expect(plan.steps[0].mode).toBe('open');
    expect(plan.estimatedCredits).toBe(0);
  });
});

describe('orquestrador', () => {
  const plan = () => buildPlan(interpret('Crie uma campanha com duas imagens'), { probes: ALL_PROBES });

  it('usa a alternativa quando o conector falha e passa o briefing às outras peças', async () => {
    const seen: string[] = [];
    const executors: Record<string, Executor> = {
      marketing_brief_agent: async () => {
        throw new ConnectorError('unavailable', 'agent_planned');
      },
      marketing_brief_text: async () => ({ text: 'Conceito: Pão quentinho' }),
      image_studio: async ({ prompt }) => {
        seen.push(prompt);
        return { images: ['https://x.supabase.co/storage/v1/object/public/a.png'], creditsCharged: 1 };
      },
      design_premium: async () => ({ images: ['https://x.supabase.co/storage/v1/object/public/d.png'], creditsCharged: 1 }),
      content_writer: async () => ({ text: 'legenda' }),
    };
    const results = await runPlan(plan(), { executors });
    const brief = results.find((r) => r.stepId === 'brief')!;
    expect(brief.state).toBe('done');
    expect(brief.connectorId).toBe('marketing_brief_text');
    expect(brief.attempts.map((a) => [a.connectorId, a.ok, a.error])).toEqual([
      ['marketing_brief_agent', false, 'unavailable'],
      ['marketing_brief_text', true, undefined],
    ]);
    expect(seen).toHaveLength(2);
    for (const p of seen) expect(p).toContain('Conceito: Pão quentinho');
    expect(summarizeRun(results)).toEqual({ status: 'done', creditsCharged: 2 });
  });

  it('sem crédito: não troca de conector e não cobra os passos seguintes', async () => {
    const calls = vi.fn();
    const executors: Record<string, Executor> = {
      marketing_brief_agent: async () => {
        throw new ConnectorError('insufficient_credits', '402');
      },
      marketing_brief_text: async () => {
        calls();
        return { text: 'x' };
      },
      image_studio: async () => {
        calls();
        return { images: [] };
      },
    };
    const results = await runPlan(plan(), { executors, concurrency: 1 });
    expect(calls).not.toHaveBeenCalled();
    expect(results.find((r) => r.stepId === 'brief')!.state).toBe('failed');
    expect(results.filter((r) => r.stepId.startsWith('image')).every((r) => r.state === 'skipped')).toBe(true);
    expect(summarizeRun(results).status).toBe('failed');
  });

  it('passos "abrir" ficam prontos para abrir e não executam', async () => {
    const p = buildPlan(interpret('Uma apresentação do meu produto'), { probes: ALL_PROBES });
    const results = await runPlan(p, { executors: {} });
    expect(results).toEqual([{ stepId: 'presentation-1', state: 'ready_to_open', attempts: [] }]);
    expect(summarizeRun(results).status).toBe('done');
  });
});

describe('adaptadores (mesmas funções do Painel Criativo)', () => {
  it('classifica erros', () => {
    expect(classify(402, 'deduction_failed')).toBe('insufficient_credits');
    expect(classify(429, '')).toBe('rate_limited');
    expect(classify(503, 'OPENROUTER_API_KEY not configured')).toBe('unavailable');
    expect(classify(400, 'invalid_input')).toBe('invalid_input');
    expect(classify(500, 'boom')).toBe('failed');
  });

  it('imagem pelo creative-router com o mesmo corpo do painel', async () => {
    const invoke = vi.fn(async () => ({ data: { ok: true, image_url: 'https://a.supabase.co/storage/v1/object/public/x.png' }, error: null })) as unknown as InvokeFn;
    const out = await createExecutors({ invoke }).image_studio({ step: {} as never, prompt: 'gato', attachments: [] });
    expect(out.images).toEqual(['https://a.supabase.co/storage/v1/object/public/x.png']);
    const [fn, opts] = (invoke as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(fn).toBe('creative-router');
    expect(opts.body).toMatchObject({ tool: 'image', prompt: 'gato', metadata: { source: 'creative_panel' } });
  });

  it('erro da função vira ConnectorError com código', async () => {
    const ctx = new Response(JSON.stringify({ error: 'insufficient_credits' }), { status: 402 });
    const invoke = vi.fn(async () => ({ data: null, error: Object.assign(new Error('x'), { context: ctx }) })) as unknown as InvokeFn;
    await expect(createExecutors({ invoke }).content_writer({ step: {} as never, prompt: 'oi', attachments: [] })).rejects.toMatchObject({ code: 'insufficient_credits' });
  });

  it('música: gera e consulta o status até ficar pronta', async () => {
    const replies = [
      { ok: true, asset_id: 'a1' },
      { ok: true, status: 'processing' },
      { ok: true, status: 'completed', title: 'Jingle', charged: true, cost: 1, items: [{ audio_url: 'https://x/y.mp3', title: 'A' }] },
    ];
    const invoke = vi.fn(async () => ({ data: replies.shift(), error: null })) as unknown as InvokeFn;
    const out = await createExecutors({ invoke, sleep: async () => {} }).music_ai({ step: {} as never, prompt: 'jingle', attachments: [], need: { capability: 'music', quantity: 1, options: { instrumental: true } } });
    expect(out.audio).toEqual([{ url: 'https://x/y.mp3', title: 'A' }]);
    expect(out.creditsCharged).toBe(1);
    expect((invoke as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body).toMatchObject({ action: 'generate', instrumental: true });
  });

  it('briefing JSON vira texto simples', () => {
    expect(briefToText({ concept: 'Sabor de casa', tagline: 'Pão é afeto', key_messages: ['fresco', 'perto'] })).toBe('Conceito: Sabor de casa\nSlogan: Pão é afeto\nMensagens: fresco; perto');
  });

  it('verificações grátis: falha = pendente', async () => {
    const invoke = vi.fn(async (fn: string) =>
      fn === 'creative-music' ? { data: { ok: true, available: true }, error: null } : { data: null, error: new Error('down') },
    ) as unknown as InvokeFn;
    expect(await runProbes(invoke)).toEqual({ audio: true, video_ai: false, avatar: false });
  });
});

describe('catálogo e tela do cliente', () => {
  it('ids únicos, todo conector tem dono e conector pendente nunca aparece como conectado', () => {
    expect(new Set(CONNECTORS.map((c) => c.id)).size).toBe(CONNECTORS.length);
    for (const c of CONNECTORS.filter((x) => x.baseStatus === 'pending')) {
      expect(resolveStatus(c, ALL_PROBES, { enabled: true })).toBe('pending');
    }
  });
  it('a visão do cliente não carrega função, provedor nem Secret', () => {
    for (const c of CONNECTORS) {
      const view = JSON.stringify(toClientConnector(c, 'connected', 'pt')) + JSON.stringify(toClientConnector(c, 'connected', 'en'));
      expect(view).not.toMatch(/openrouter|suno|fal\.ai|flux|gemini|deepseek|groq|cobalt|creative-|agent-route|_API_KEY|VERTAL_|supabase/i);
    }
  });
  it('interruptor: ligado por padrão, "false" desliga', () => {
    expect(universalInputEnabled({})).toBe(true);
    expect(universalInputEnabled({ VITE_VERTAL_UNIVERSAL_INPUT: 'false' })).toBe(false);
  });
});

describe('histórico e ajustes', () => {
  it('histórico local não guarda nome de conector nem erro técnico', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const run = {
      id: 'r1', request: 'x', lang: 'pt', createdAt: 'now', status: 'done', creditsCharged: 1,
      plan: {} as never,
      results: [{ stepId: 's', state: 'done', connectorId: 'image_studio', attempts: [{ connectorId: 'image_studio', ok: false, error: 'failed', ms: 3 }] }],
    } as RunRecord;
    saveLocalRun(run, storage);
    const saved = readLocalHistory(storage);
    expect(JSON.stringify(saved)).not.toContain('image_studio');
    expect(saved[0].results[0].attempts[0]).toEqual({ connectorId: '', ok: false, ms: 3 });
  });
  it('sem a tabela de ajustes, tudo fica no padrão', async () => {
    const table = { from: () => ({ select: async () => ({ data: null, error: { code: 'PGRST205' } }) }) } as never;
    expect(await loadSettings(table)).toEqual({ connectors: {}, disabledAgents: [], available: false });
    const ok = { from: () => ({ select: async () => ({ data: [{ kind: 'connector', key: 'image_studio', enabled: false, priority: 5 }, { kind: 'agent', key: 'audio', enabled: false, priority: null }], error: null }) }) } as never;
    expect(await loadSettings(ok)).toEqual({ connectors: { image_studio: { enabled: false, priority: 5 } }, disabledAgents: ['audio'], available: true });
  });
});
