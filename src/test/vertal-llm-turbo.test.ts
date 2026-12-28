import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  buildChain,
  expandVcaEnv,
  type VcaChatMessage,
  type VcaModel,
} from '../../supabase/functions/_shared/vertalCodeAi/router';
import { runChain } from '../../supabase/functions/_shared/vertalCodeAi/chainRunner';
import { runApiChain } from '../../supabase/functions/_shared/vertalCodeAi/apiStream';
import {
  compactHistory,
  decodeCached,
  dropSmallForGpu,
  encodeCached,
  LLM_TURBO_OFF,
  llmTurboAnyOn,
  llmTurboConfig,
  responseCacheKey,
  type TurboCacheStore,
} from '../../supabase/functions/_shared/vertalCodeAi/llmTurbo';

// VERTAL_LLM_TURBO (11/12/2026): tudo desligado por padrão; sem a chave a cadeia e as mensagens são as de antes.
const BASE = {
  OPENROUTER_API_KEY: 'or',
  DEEPSEEK_API_KEY: 'd',
  VERTAL_CODE_AI_ALLOW_PAID: 'true',
  VERTAL_OLLAMA_URL: 'https://llm.vertalrun.com',
  VERTAL_OLLAMA_TOKEN: 'vm',
  VERTAL_OLLAMA_MODEL: 'vertal-coder',
  VERTAL_OLLAMA_MAX_INPUT_TOKENS: '3000',
  VERTAL_CODE_AI_FAST_CHAIN: 'false',
};
const GPU = {
  VERTAL_OLLAMA_URL_2: 'https://gpu.example.modal.run',
  VERTAL_OLLAMA_TOKEN_2: 'gpu',
  VERTAL_OLLAMA_MODEL_2: 'vertal-coder-gpu',
  VERTAL_OLLAMA_MAX_INPUT_TOKENS_2: 12000,
  VERTAL_OLLAMA_CONTEXT_2: 16384,
};
const envWith = (turbo?: unknown) =>
  expandVcaEnv({ ...BASE, VERTAL_GPU_CONFIG: JSON.stringify(turbo === undefined ? GPU : { ...GPU, VERTAL_LLM_TURBO: turbo }) });

const okStream = (text: string) =>
  new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
const okJson = (text: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content: text } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
const fakeFetch = () =>
  vi.fn(async (url: string) => (String(url).includes('gpu.example') || String(url).includes('llm.vertalrun') ? okStream('{"summary":"ok","actions":[],"final":true}') : okJson('{"summary":"ok","actions":[],"final":true}')));

const small: VcaChatMessage[] = [
  { role: 'system', content: 'sys' },
  { role: 'user', content: 'oi' },
];

describe('VERTAL_LLM_TURBO · config', () => {
  it('sem a chave = tudo desligado', () => {
    const c = llmTurboConfig(envWith());
    expect(c).toEqual(LLM_TURBO_OFF);
    expect(llmTurboAnyOn(c)).toBe(false);
  });
  it('config inválida = desligado', () => {
    expect(llmTurboConfig({ VERTAL_GPU_CONFIG: '{not json' })).toEqual(LLM_TURBO_OFF);
    expect(llmTurboConfig({ VERTAL_LLM_TURBO: 'false' })).toEqual(LLM_TURBO_OFF);
    expect(llmTurboConfig({ VERTAL_LLM_TURBO: '[1]' })).toEqual(LLM_TURBO_OFF);
  });
  it('lê do VERTAL_GPU_CONFIG e o avulso vence', () => {
    expect(llmTurboConfig(envWith({ gpuMinTokens: 3000, cache: true })).gpuMinTokens).toBe(3000);
    const both = { ...envWith({ gpuMinTokens: 3000 }), VERTAL_LLM_TURBO: '{"gpuMinTokens":500}' };
    expect(llmTurboConfig(both).gpuMinTokens).toBe(500);
    expect(llmTurboConfig(envWith({ cacheTtlS: 5 })).cacheTtlS).toBe(60); // piso
  });
});

describe('VERTAL_LLM_TURBO · GPU só para pedido grande', () => {
  const chain = buildChain(envWith(), { effort: 'auto', promptTokens: 100 });
  it('desligado: cadeia igual', () => {
    expect(dropSmallForGpu(chain, 100, LLM_TURBO_OFF).chain).toBe(chain);
  });
  it('ligado: pequeno sai da GPU, grande fica', () => {
    const c = { ...LLM_TURBO_OFF, gpuMinTokens: 3000 };
    expect(chain.some((m) => m.id === 'vca-self-hosted-2')).toBe(true);
    expect(dropSmallForGpu(chain, 100, c).chain.some((m) => m.id === 'vca-self-hosted-2')).toBe(false);
    expect(dropSmallForGpu(chain, 5000, c).chain).toBe(chain);
  });
  it('nunca esvazia a cadeia', () => {
    const only = chain.filter((m) => m.id === 'vca-self-hosted-2');
    expect(dropSmallForGpu(only, 10, { ...LLM_TURBO_OFF, gpuMinTokens: 3000 }).chain).toBe(only);
  });

  it('runChain: desligado chama a GPU normalmente; ligado nem chama nem faz ping na GPU', async () => {
    const gpuFirst = buildChain(envWith(), { effort: 'auto', promptTokens: 5000 }).filter((m) => m.id !== 'vca-self-hosted');
    for (const [turbo, expectGpu] of [[undefined, true], [{ gpuMinTokens: 3000 }, false]] as const) {
      const f = fakeFetch();
      const r = await runChain(gpuFirst, small, { json: true, maxTokens: 2000, effort: 'auto', deadline: Date.now() + 200_000 }, {
        fetch: f as never,
        env: envWith(turbo),
        cooldown: new Map(),
        health: new Map([['vca-self-hosted-2', Date.now()]]),
        defer: () => {},
      });
      expect(r.content).toContain('summary');
      expect(f.mock.calls.some(([u]) => String(u).includes('gpu.example'))).toBe(expectGpu);
    }
  });

  it('runApiChain: ligado pula a GPU em pedido pequeno', async () => {
    const chain = buildChain(envWith(), { effort: 'auto', promptTokens: 100 }).filter((m) => m.id !== 'vca-self-hosted');
    expect(chain[0].id).toBe('vca-self-hosted-2');
    const f = vi.fn(async () => okStream('olá'));
    const r = await runApiChain({ chain, messages: small, effort: 'auto', maxTokens: 50 }, { fetch: f as never, env: envWith({ gpuMinTokens: 3000 }) });
    expect(r.trail.some((t) => t.startsWith('vca-self-hosted-2:skip(turbo'))).toBe(true);
    expect((f.mock.calls as unknown as Array<[string]>).some(([u]) => String(u).includes('gpu.example'))).toBe(false);
    // desligado: a GPU é a 1ª tentativa
    const f2 = vi.fn(async () => okStream('olá'));
    await runApiChain({ chain, messages: small, effort: 'auto', maxTokens: 50 }, { fetch: f2 as never, env: envWith() });
    expect(String((f2.mock.calls as unknown as Array<[string]>)[0][0])).toContain('gpu.example');
  });
});

describe('VERTAL_LLM_TURBO · histórico compacto', () => {
  const big = 'x\n'.repeat(2_000);
  const turn = (path: string) => JSON.stringify({ summary: 's', actions: [{ type: 'write_file', path, content: big }], final: false });
  const msgs: VcaChatMessage[] = [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'pedido ' + big },
    { role: 'assistant', content: turn('a.ts') },
    { role: 'user', content: 'erros' },
    { role: 'assistant', content: turn('b.ts') },
    { role: 'user', content: 'erros 2' },
    { role: 'assistant', content: turn('c.ts') },
    { role: 'user', content: 'erros 3' },
  ];
  it('só respostas antigas do assistente encolhem; sistema/usuário e as 2 últimas ficam iguais', () => {
    const r = compactHistory(msgs, 2);
    expect(r.savedChars).toBeGreaterThan(3_000);
    expect(r.messages[2].content).toContain('[conteúdo já aplicado em a.ts');
    expect(JSON.parse(r.messages[2].content as string).actions[0].path).toBe('a.ts');
    expect(r.messages.slice(3)).toEqual(msgs.slice(3));
    expect(r.messages[0]).toBe(msgs[0]);
    expect(r.messages[1]).toBe(msgs[1]);
    expect(msgs[2].content).toBe(turn('a.ts')); // não muta a entrada
  });
  it('nada a compactar = mesmo array', () => {
    expect(compactHistory(small, 2).messages).toBe(small);
    expect(compactHistory([{ role: 'assistant', content: 'não é json' }, { role: 'assistant', content: 'x' }, { role: 'assistant', content: 'y' }], 2).savedChars).toBe(0);
  });
  it('runChain com compactHistory manda menos texto', async () => {
    const chain = buildChain(envWith(), { effort: 'auto', promptTokens: 100 }).filter((m) => !m.budget);
    const sizes: number[] = [];
    for (const turbo of [undefined, { compactHistory: true }]) {
      const f = vi.fn(async (_u: string, init: RequestInit) => {
        sizes.push(String(init.body).length);
        return okJson('{"summary":"ok","actions":[],"final":true}');
      });
      await runChain(chain, msgs, { json: true, maxTokens: 2000, effort: 'auto', deadline: Date.now() + 200_000 }, { fetch: f as never, env: envWith(turbo), cooldown: new Map() });
    }
    expect(sizes[1]).toBeLessThan(sizes[0] * 0.75);
  });
});

describe('VERTAL_LLM_TURBO · cache de resposta exata', () => {
  const mem = (): TurboCacheStore & { map: Map<string, string> } => {
    const map = new Map<string, string>();
    return { map, get: async (k) => map.get(k) ?? null, set: async (k, v) => void map.set(k, v) };
  };
  const chain = (): VcaModel[] => buildChain(envWith(), { effort: 'auto', promptTokens: 100 }).filter((m) => !m.budget);

  it('chave estável e sensível a qualquer mudança', async () => {
    const base = { chain: chain(), messages: small, json: true, maxTokens: 100, effort: 'auto' };
    const k = await responseCacheKey(base);
    expect(k).toMatch(/^vcar:[0-9a-f]{64}$/);
    expect(await responseCacheKey(base)).toBe(k);
    expect(await responseCacheKey({ ...base, maxTokens: 101 })).not.toBe(k);
    expect(await responseCacheKey({ ...base, messages: [...small, { role: 'user', content: 'x' }] })).not.toBe(k);
  });
  it('codificação ida e volta; lixo = sem hit', () => {
    expect(decodeCached(encodeCached({ content: 'c', label: 'L', cost: 'free' }))).toEqual({ content: 'c', label: 'L', cost: 'free' });
    expect(decodeCached('{bad')).toBeNull();
    expect(decodeCached(null)).toBeNull();
  });
  it('desligado: nunca lê nem grava o cache', async () => {
    const store = mem();
    const get = vi.spyOn(store, 'get');
    const f = fakeFetch();
    await runChain(chain(), small, { json: true, maxTokens: 100, effort: 'auto', deadline: Date.now() + 200_000 }, { fetch: f as never, env: envWith(), cooldown: new Map(), turboCache: store });
    expect(get).not.toHaveBeenCalled();
    expect(store.map.size).toBe(0);
  });
  it('ligado: 2º pedido igual sai do cache sem chamar modelo, custo zero', async () => {
    const store = mem();
    const env = envWith({ cache: true });
    const run = (f: ReturnType<typeof fakeFetch>) =>
      runChain(chain(), small, { json: true, maxTokens: 100, effort: 'auto', deadline: Date.now() + 200_000 }, { fetch: f as never, env, cooldown: new Map(), turboCache: store });
    const f1 = fakeFetch();
    const r1 = await run(f1);
    await new Promise((r) => setTimeout(r, 0));
    expect(f1).toHaveBeenCalledTimes(1);
    expect(store.map.size).toBe(1);
    const f2 = fakeFetch();
    const r2 = await run(f2);
    expect(f2).not.toHaveBeenCalled();
    expect(r2.content).toBe(r1.content);
    expect(r2.label).toBe('Vertal Cache');
    expect(r2.cost).toBe('free');
    expect(r2.usage?.costUsd).toBe(0);
  });
  it('cache fora do ar não derruba o pedido', async () => {
    const broken: TurboCacheStore = { get: async () => { throw new Error('db'); }, set: async () => { throw new Error('db'); } };
    const f = fakeFetch();
    const r = await runChain(chain(), small, { json: true, maxTokens: 100, effort: 'auto', deadline: Date.now() + 200_000 }, { fetch: f as never, env: envWith({ cache: true }), cooldown: new Map(), turboCache: broken });
    expect(r.content).toContain('summary');
  });
});

describe('VERTAL_LLM_TURBO · app Modal paralelo (vertal_llm_next.py) não mexe na produção nem no custo fixo', () => {
  // Lido como texto: o CI não roda Python; as garantias de custo/segurança ficam travadas aqui.
  const src = readFileSync(path.resolve(__dirname, '../../infra/vertal-gpu-modal/vertal_llm_next.py'), 'utf8');
  const prod = readFileSync(path.resolve(__dirname, '../../infra/vertal-gpu-modal/vertal_llm.py'), 'utf8');
  it('nome de app diferente do de produção', () => {
    expect(src).toMatch(/"VERTAL_LLM_NEXT_APP", "vertal-llm-next"/);
    expect(prod).toMatch(/modal\.App\("vertal-llm"\)/);
  });
  it('sem keep-warm pago, mesma GPU, um contêiner, escala a zero', () => {
    expect(src).not.toMatch(/min_containers|keep_warm|buffer_containers/);
    expect(src).toMatch(/gpu="A10G"/);
    expect(src).toMatch(/max_containers=1/);
    expect(src).toMatch(/scaledown_window=60/);
  });
  it('snapshot de memória CPU+GPU ligado', () => {
    expect(src).toMatch(/enable_memory_snapshot=True/);
    expect(src).toMatch(/"enable_gpu_snapshot": True/);
    expect(src).toMatch(/--enable-sleep-mode/);
  });
  it('rotas de desenvolvimento do vLLM nunca expostas; Bearer obrigatório', () => {
    const allowed = src.match(/ALLOWED = \{([^}]*)\}/)?.[1] ?? '';
    expect(allowed).toContain('/v1/chat/completions');
    expect(allowed).not.toMatch(/sleep|wake|collective|reset/);
    expect(src).toMatch(/"--host", "127\.0\.0\.1"/);
    expect(src).toMatch(/!= f"Bearer \{token\}"/);
  });
  it('especulação n-gram desligada por padrão (deixou 13% mais lento no bench)', () => {
    expect(src).toMatch(/VERTAL_LLM_NEXT_NGRAM", "0"\) == "1"/);
  });
  it('nome servido igual ao de produção (o roteador não muda)', () => {
    expect(src).toMatch(/SERVED = "vertal-coder-gpu"/);
  });
});
