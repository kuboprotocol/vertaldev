// Regressão (08/12/2026): com VM/GPU próprias quentes, a própria levava ~8–11 s por chamada e o Ollama Cloud ~5 s, então
// Auto/Code/Turbo/Pro no modo plano ficavam em 15–26 s. Agora a própria com p50 acima do Ollama Cloud (+ margem) vai para
// logo depois dele (continua reserva, recebe ping de aquecimento). Interruptor VERTAL_CODE_AI_LATENCY_ORDER (padrão ligado).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildOptionChain, expandVcaEnv, type VcaChatMessage } from '../../../supabase/functions/_shared/vertalCodeAi/router';
import {
  LATENCY_CLOUD_PRIOR_MS, LATENCY_TTL_MS, latencyOrderOn, latencyRefProvider, latencyP50, type LatencyBook, orderByLatency, recordLatency, runChain,
} from '../../../supabase/functions/_shared/vertalCodeAi/chainRunner';

const env = (extra: Record<string, string> = {}) => expandVcaEnv({
  OPENROUTER_API_KEY: 'or', DEEPSEEK_API_KEY: 'd', VERTAL_CODE_AI_ALLOW_PAID: 'true',
  VERTAL_OLLAMA_URL: 'https://llm.vertalrun.com', VERTAL_OLLAMA_TOKEN: 'vm', VERTAL_OLLAMA_MAX_INPUT_TOKENS: '3000',
  ...extra,
  VERTAL_GPU_CONFIG: JSON.stringify({
    VERTAL_OLLAMA_URL_2: 'https://gpu.modal.run', VERTAL_OLLAMA_TOKEN_2: 'gpu', VERTAL_OLLAMA_MAX_INPUT_TOKENS_2: 12000,
    VERTAL_OLLAMA_FIRST_TOKEN_MS_2: 60000, VERTAL_OLLAMA_TOTAL_MS_2: 90000,
    VERTAL_OLLAMA_CLOUD_URL: 'https://ollama.com', VERTAL_OLLAMA_CLOUD_KEY: 'oc',
  }),
});
const msgs: VcaChatMessage[] = [{ role: 'user', content: 'x'.repeat(2_000) }];
const OWN = ['llm.vertalrun.com', 'gpu.modal.run'];
const TURN = '{"summary":"ok","actions":[],"final":true}';
const isOwn = (u: string) => OWN.some((h) => u.includes(h));

/** Própria (streaming) responde em ownMs, Ollama Cloud em cloudMs, resto na hora. */
function fakeFetch(ownMs: number, cloudMs: number) {
  const calls: Array<{ url: string; ping: boolean }> = [];
  const fn = (url: string, init: RequestInit) => {
    const ping = String(init.body ?? '').includes('"max_tokens":1,');
    const stream = String(init.body ?? '').includes('"stream":true');
    calls.push({ url, ping });
    const ms = ping ? 0 : isOwn(url) ? ownMs : url.includes('ollama.com') ? cloudMs : 0;
    const res = () => stream
      ? new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: TURN } }] })}\n\ndata: [DONE]\n\n`, { status: 200 })
      : new Response(JSON.stringify({ choices: [{ message: { content: TURN } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200 });
    if (ms === 0) return Promise.resolve(res());
    return new Promise<Response>((ok, rej) => {
      const t = setTimeout(() => ok(res()), ms);
      init.signal?.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('timeout', 'TimeoutError')); });
    });
  };
  return { fn, calls };
}

/** Avança o relógio falso de 250 ms em 250 ms até a promessa terminar (no máximo 120 s). */
async function settle<T>(p: Promise<T>): Promise<T> {
  let done = false;
  p.then(() => { done = true; }, () => { done = true; });
  for (let i = 0; i < 480 && !done; i++) await vi.advanceTimersByTimeAsync(250);
  return p;
}

describe('VERTAL Code AI · ordem pela latência (p50)', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('interruptor: padrão ligado; "false" (segredo ou VERTAL_GPU_CONFIG) desliga', () => {
    expect(latencyOrderOn({})).toBe(true);
    expect(latencyOrderOn({ VERTAL_CODE_AI_LATENCY_ORDER: 'false' })).toBe(false);
    expect(latencyOrderOn({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_CODE_AI_LATENCY_ORDER: 'false' }) })).toBe(false);
  });

  it('p50: precisa de 2 amostras, guarda 8, descarta antigas', () => {
    const b: LatencyBook = new Map();
    recordLatency(b, 'a', 9_000, 1_000);
    expect(latencyP50(b, 'a', 1_000)).toBeNull();
    recordLatency(b, 'a', 11_000, 2_000);
    expect(latencyP50(b, 'a', 2_000)).toBe(10_000);
    for (let i = 0; i < 20; i++) recordLatency(b, 'a', 1_000, 3_000 + i);
    expect(b.get('a')!.length).toBe(8);
    expect(latencyP50(b, 'a', 3_100)).toBe(1_000);
    expect(latencyP50(b, 'a', 3_100 + LATENCY_TTL_MS)).toBeNull();
  });

  it('ordem: própria lenta vai logo depois do último Ollama Cloud; rápida ou sem medida fica; ninguém some', () => {
    const chain = buildOptionChain(env(), { option: 'code', effort: 'auto', promptTokens: 570 });
    const own = chain.filter((m) => m.budget).map((m) => m.id);
    const cloud = chain.filter((m) => m.provider === 'ollama_cloud').map((m) => m.id);
    expect(own.length).toBeGreaterThan(0);
    expect(cloud.length).toBeGreaterThan(0);
    const now = 10_000_000;
    // sem medidas → igual
    expect(orderByLatency(chain, new Map(), now).chain).toBe(chain);
    // própria 9–11 s, Nuvem sem medida (estimativa 5 s) → própria depois da Nuvem
    const b: LatencyBook = new Map();
    for (const id of own) { recordLatency(b, id, 9_000, now - 10); recordLatency(b, id, 11_000, now - 5); }
    const o = orderByLatency(chain, b, now);
    expect(o.chain.map((m) => m.id).sort()).toEqual(chain.map((m) => m.id).sort());
    expect(o.chain[0].budget).toBeFalsy();
    const last = o.chain.map((m) => m.provider).lastIndexOf('ollama_cloud');
    expect(o.chain[last + 1].budget).toBeTruthy();
    expect(o.slow.every((x) => x.p50 === 10_000 && x.cloud === LATENCY_CLOUD_PRIOR_MS)).toBe(true);
    // Nuvem medida mais lenta (12 s) → própria volta para a frente
    for (const id of cloud) { recordLatency(b, id, 12_000, now - 3); recordLatency(b, id, 12_000, now - 2); }
    expect(orderByLatency(chain, b, now).chain).toBe(chain);
    // dentro da margem (própria 5,8 s vs Nuvem 5 s) → fica
    const c: LatencyBook = new Map();
    for (const id of own) { recordLatency(c, id, 5_800, now - 2); recordLatency(c, id, 5_800, now - 1); }
    expect(orderByLatency(chain, c, now).chain).toBe(chain);
    // estimativa 0 = sem experimentar a Nuvem sem medida
    expect(orderByLatency(chain, b.has(cloud[0]) ? new Map([...b].filter(([k]) => own.includes(k))) : b, now, 0).chain).toBe(chain);
  });

  it.each(['auto', 'code', 'turbo', 'pro'] as const)('%s: própria quente 7 s vs Nuvem 3 s → 3º pedido já vai na Nuvem + ping', async (option) => {
    const e = env();
    const chain = buildOptionChain(e, { option, effort: 'auto', promptTokens: 570 });
    const now0 = Date.now();
    const health = new Map(chain.filter((m) => m.budget).map((m) => [m.id, now0] as [string, number]));
    const latency: LatencyBook = new Map();
    const pend: Promise<unknown>[] = [];
    const ff = fakeFetch(7_000, 3_000);
    const call = async () => {
      const t0 = Date.now();
      const p = runChain(chain, msgs, { json: true, maxTokens: 3_000, effort: 'auto', deadline: Date.now() + 140_000 }, { fetch: ff.fn, env: e, cooldown: new Map(), health, latency, defer: (x) => pend.push(x) });
      await settle(p);
      return Date.now() - t0;
    };
    // Cada própria precisa de 2 respostas (≈7 s) para ter p50; depois disso vai para trás da Nuvem.
    const own = chain.filter((m) => m.budget).length;
    for (let i = 0; i < own * 2; i++) await call();
    const before = ff.calls.length;
    const ms = await call();
    const next = ff.calls.slice(before).filter((c) => !c.ping);
    expect(next[0].url).toContain('ollama.com');
    expect(next.length).toBe(1);
    expect(ms).toBeLessThan(5_000);
    // as próprias continuam quentes (ping de 1 token) como reserva
    expect(ff.calls.filter((c) => c.ping && isOwn(c.url)).length).toBeGreaterThan(0);
    await settle(Promise.all(pend));
  });

  it('desligado ("false") ou sem `latency` (chamadores antigos): própria quente continua primeiro', async () => {
    for (const [e, withLatency] of [[env({ VERTAL_CODE_AI_LATENCY_ORDER: 'false' }), true], [env(), false]] as const) {
      const chain = buildOptionChain(e, { option: 'code', effort: 'auto', promptTokens: 570 });
      const latency: LatencyBook = new Map();
      for (const m of chain.filter((x) => x.budget)) { recordLatency(latency, m.id, 10_000); recordLatency(latency, m.id, 10_000); }
      const health = new Map(chain.filter((m) => m.budget).map((m) => [m.id, Date.now()] as [string, number]));
      const ff = fakeFetch(0, 0);
      await settle(runChain(chain, msgs, { json: true, maxTokens: 3_000, effort: 'auto', deadline: Date.now() + 140_000 }, { fetch: ff.fn, env: e, cooldown: new Map(), health, ...(withLatency ? { latency } : {}), defer: () => {} }));
      expect(isOwn(ff.calls[0].url)).toBe(true);
    }
  });

  it('Livre (sem Ollama Cloud): própria quente lenta vai para depois do Cerebras ("Livre · Veloz"); sem Cerebras nada muda', () => {
    const e = env({ VERTAL_CEREBRAS_KEY: 'ck' });
    const chain = buildOptionChain(e, { option: 'livre', effort: 'auto', promptTokens: 570, userRun: true });
    // coordenação/Decide (sem userRun) não tem Cerebras: ordem igual
    const coord = buildOptionChain(e, { option: 'livre', effort: 'low', promptTokens: 570 });
    expect(latencyRefProvider(coord)).toBeNull();
    expect(chain.some((m) => m.provider === 'ollama_cloud')).toBe(false);
    expect(latencyRefProvider(chain)).toBe('cerebras');
    const own = chain.filter((m) => m.budget).map((m) => m.id);
    expect(own.length).toBeGreaterThan(0);
    const now = 10_000_000;
    const b: LatencyBook = new Map();
    for (const id of own) { recordLatency(b, id, 9_000, now - 2); recordLatency(b, id, 9_500, now - 1); }
    const o = orderByLatency(chain, b, now);
    expect(o.chain[0].provider).not.toBe('ollama');
    const lastRef = o.chain.map((m) => m.provider).lastIndexOf('cerebras');
    expect(o.chain[lastRef + 1].budget).toBeTruthy();
    expect(o.chain.map((m) => m.id).sort()).toEqual(chain.map((m) => m.id).sort());
    const noRef = chain.filter((m) => m.provider !== 'cerebras');
    expect(orderByLatency(noRef, b, now).chain).toBe(noRef);
  });
});
