// Regressão (08/12/2026): com VM e GPU próprias frias, Auto/Code/Livre/Turbo/Pro ainda esperavam ~18 s (8 s + 10 s sem
// 1º token) antes do Ollama Cloud. Agora a própria sem resposta recente vai para depois do Ollama Cloud (fica como
// reserva) e recebe um ping de aquecimento em segundo plano. Interruptor VERTAL_CODE_AI_OWN_HEALTH_SKIP (padrão ligado).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildOptionChain, expandVcaEnv, type VcaChatMessage } from '../../../supabase/functions/_shared/vertalCodeAi/router';
import { orderByOwnHealth, ownHealthSkipOn, ownHealthWindowMs, OWN_HEALTH_WINDOW_MS, runChain } from '../../../supabase/functions/_shared/vertalCodeAi/chainRunner';

const env = (extra: Record<string, string> = {}) => expandVcaEnv({
  OPENROUTER_API_KEY: 'or', DEEPSEEK_API_KEY: 'd', VERTAL_CODE_AI_ALLOW_PAID: 'true',
  VERTAL_OLLAMA_URL: 'https://llm.vertalrun.com', VERTAL_OLLAMA_TOKEN: 'vm', VERTAL_OLLAMA_MAX_INPUT_TOKENS: '3000',
  ...extra,
  VERTAL_GPU_CONFIG: JSON.stringify({
    VERTAL_OLLAMA_URL_2: 'https://gpu.modal.run', VERTAL_OLLAMA_TOKEN_2: 'gpu', VERTAL_OLLAMA_MAX_INPUT_TOKENS_2: 12000,
    VERTAL_OLLAMA_FIRST_TOKEN_MS_2: 60000, VERTAL_OLLAMA_TOTAL_MS_2: 90000,
    VERTAL_OLLAMA_CLOUD_URL: 'https://ollama.com', VERTAL_OLLAMA_CLOUD_KEY: 'oc',
    ...(extra.__cfg ? JSON.parse(extra.__cfg) : {}),
  }),
});
const msgs: VcaChatMessage[] = [{ role: 'user', content: 'x'.repeat(2_000) }];
const OWN = ['llm.vertalrun.com', 'gpu.modal.run'];

function fakeFetch(own: 'hang' | 'ok') {
  const calls: Array<{ url: string; at: number; ping: boolean }> = [];
  const t0 = Date.now();
  const fn = (url: string, init: RequestInit) => {
    const ping = String(init.body ?? '').includes('"max_tokens":1,');
    calls.push({ url, at: Date.now() - t0, ping });
    if (own === 'hang' && OWN.some((h) => url.includes(h)) && !ping) {
      return new Promise<Response>((_, rej) => init.signal?.addEventListener('abort', () => rej(new DOMException('timeout', 'TimeoutError'))));
    }
    return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: '{"reply":"ok"}' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200 }));
  };
  return { fn, calls };
}

describe('VERTAL Code AI · própria fria não segura o pedido', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('interruptor: padrão ligado; "false" (segredo ou VERTAL_GPU_CONFIG) desliga; janela configurável', () => {
    expect(ownHealthSkipOn({})).toBe(true);
    expect(ownHealthSkipOn({ VERTAL_CODE_AI_OWN_HEALTH_SKIP: 'false' })).toBe(false);
    expect(ownHealthSkipOn({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_CODE_AI_OWN_HEALTH_SKIP: 'false' }) })).toBe(false);
    expect(ownHealthWindowMs({})).toBe(OWN_HEALTH_WINDOW_MS);
    expect(ownHealthWindowMs({ VERTAL_CODE_AI_OWN_HEALTH_WINDOW_S: '300' })).toBe(300_000);
  });

  it('ordem: fria vai logo depois do último Ollama Cloud; quente fica na frente; ninguém some', () => {
    const chain = buildOptionChain(env(), { option: 'code', effort: 'auto', promptTokens: 570 });
    const now = 1_000_000;
    const cold = orderByOwnHealth(chain, new Map(), now, OWN_HEALTH_WINDOW_MS);
    expect(cold.chain.map((m) => m.id).sort()).toEqual(chain.map((m) => m.id).sort());
    const lastCloud = cold.chain.map((m) => m.provider).lastIndexOf('ollama_cloud');
    expect(lastCloud).toBeGreaterThanOrEqual(0);
    expect(cold.chain[lastCloud + 1].budget).toBeTruthy();
    expect(cold.chain[0].budget).toBeFalsy();
    const warm = orderByOwnHealth(chain, new Map([['vca-self-hosted', now - 1_000], ['vca-self-hosted-2', now - 1_000]]), now, OWN_HEALTH_WINDOW_MS);
    expect(warm.chain).toBe(chain);
    const stale = orderByOwnHealth(chain, new Map([['vca-self-hosted-2', now - OWN_HEALTH_WINDOW_MS - 1]]), now, OWN_HEALTH_WINDOW_MS);
    expect(stale.cold.map((m) => m.id)).toContain('vca-self-hosted-2');
  });

  it.each(['auto', 'code', 'turbo', 'pro', 'livre'] as const)('%s: VM e GPU frias → resposta de fora sem esperar (era ~18 s) + ping de aquecimento', async (option) => {
    const e = env();
    const chain = buildOptionChain(e, { option, effort: 'auto', promptTokens: 570 });
    const ff = fakeFetch('hang');
    const health = new Map<string, number>();
    const pend: Promise<unknown>[] = [];
    const t0 = Date.now();
    const p = runChain(chain, msgs, { json: true, maxTokens: 3_000, effort: 'auto', deadline: Date.now() + 140_000 }, { fetch: ff.fn, env: e, cooldown: new Map(), health, defer: (x) => pend.push(x) });
    await vi.advanceTimersByTimeAsync(100);
    const r = await p;
    expect(r.content).toContain('ok');
    expect(Date.now() - t0).toBeLessThan(1_000);
    const real = ff.calls.filter((c) => !c.ping);
    expect(OWN.some((h) => real[0].url.includes(h))).toBe(false);
    // ping (1 token) para cada própria fria, em segundo plano
    expect(ff.calls.filter((c) => c.ping).length).toBe(chain.filter((m) => m.budget).length);
    await Promise.all(pend);
    expect(health.size).toBe(chain.filter((m) => m.budget).length);
    // próximo pedido: própria quente volta para a frente
    const ff2 = fakeFetch('ok');
    await runChain(chain, msgs, { json: true, maxTokens: 3_000, effort: 'auto', deadline: Date.now() + 140_000 }, { fetch: ff2.fn, env: e, cooldown: new Map(), health, defer: (x) => pend.push(x) });
    expect(OWN.some((h) => ff2.calls[0].url.includes(h))).toBe(true);
    expect(ff2.calls.some((c) => c.ping)).toBe(false);
  });

  it('desligado ("false") ou sem `health` (chamadores antigos): própria primeiro, sem ping', async () => {
    for (const [e, withHealth] of [[env({ VERTAL_CODE_AI_OWN_HEALTH_SKIP: 'false' }), true], [env(), false]] as const) {
      const chain = buildOptionChain(e, { option: 'code', effort: 'auto', promptTokens: 570 });
      const ff = fakeFetch('ok');
      await runChain(chain, msgs, { json: true, maxTokens: 3_000, effort: 'auto', deadline: Date.now() + 140_000 }, { fetch: ff.fn, env: e, cooldown: new Map(), ...(withHealth ? { health: new Map(), defer: () => {} } : {}) });
      expect(OWN.some((h) => ff.calls[0].url.includes(h))).toBe(true);
      expect(ff.calls.some((c) => c.ping)).toBe(false);
    }
  });
});
