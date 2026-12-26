// Regressão (07/12/2026): Auto/Code/Livre/Turbo/Pro levavam 64–98 s — a VM própria em CPU segurava o pedido até
// 75 s e ficava 60 s de castigo, a GPU Modal era pulada pela regra de tempo ("skip(576tok)") e só então o Ollama
// Cloud respondia. Cadeia rápida (VERTAL_CODE_AI_FAST_CHAIN, padrão ligado): VM 8 s / GPU 10 s até o 1º token desde
// o envio; GPU fria não fica de castigo de 60 s; a ordem e as classes de custo não mudam.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildOptionChain, expandVcaEnv, type VcaChatMessage } from '../../../supabase/functions/_shared/vertalCodeAi/router';
import {
  FAST_GPU_FIRST_MS, FAST_GPU_WARMING_MS, FAST_VM_FIRST_MS, fastChainOn, fastOwnModel, runChain, SELF_HOSTED_COOLDOWN_MS,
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
const msgs: VcaChatMessage[] = [{ role: 'user', content: 'x'.repeat(2_000) }]; // ~570 tokens (como no log de 07/12)

/** fetch falso: própria que nunca responde (até o abort) e Nuvem que responde rápido. */
function fakeFetch(answerAt: Record<string, 'hang' | 'ok'>) {
  const calls: Array<{ url: string; at: number }> = [];
  const t0 = Date.now();
  const fn = (url: string, init: RequestInit) => {
    calls.push({ url, at: Date.now() - t0 });
    const key = Object.keys(answerAt).find((k) => url.includes(k)) ?? '';
    if (answerAt[key] === 'hang') {
      return new Promise<Response>((_, rej) => init.signal?.addEventListener('abort', () => rej(new DOMException('timeout', 'TimeoutError'))));
    }
    return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: '{"reply":"ok"}' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200 }));
  };
  return { fn, calls };
}

describe('cadeia rápida do VERTAL Code AI', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('interruptor: padrão ligado; "false" (segredo ou VERTAL_GPU_CONFIG) desliga', () => {
    expect(fastChainOn({})).toBe(true);
    expect(fastChainOn({ VERTAL_CODE_AI_FAST_CHAIN: 'false' })).toBe(false);
    expect(fastChainOn({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_CODE_AI_FAST_CHAIN: 'false' }) })).toBe(false);
    expect(fastChainOn({ VERTAL_GPU_CONFIG: '{' })).toBe(true);
  });

  it('só encurta as próprias; modelos de fora (custo, preço) ficam iguais', () => {
    const chain = buildOptionChain(env(), { option: 'code', effort: 'auto', promptTokens: 570 });
    const fast = chain.map(fastOwnModel);
    expect(fast.map((m) => m.id)).toEqual(chain.map((m) => m.id));
    expect(fast.map((m) => m.cost)).toEqual(chain.map((m) => m.cost));
    const vm = fast.find((m) => m.id === 'vca-self-hosted')!;
    const gpu = fast.find((m) => m.id === 'vca-self-hosted-2')!;
    expect(vm.budget).toMatchObject({ firstTokenMs: FAST_VM_FIRST_MS, firstTokenFromStart: true });
    expect(gpu.budget).toMatchObject({ firstTokenMs: FAST_GPU_FIRST_MS, firstTokenFromStart: true });
    for (const [a, b] of chain.map((m, i) => [m, fast[i]] as const)) if (!a.budget) expect(b).toBe(a);
  });

  it.each(['auto', 'code', 'turbo', 'pro', 'livre'] as const)('%s: VM e GPU frias → resposta de fora em ≤ ~20 s (era 64–98 s)', async (option) => {
    const e = env();
    const chain = buildOptionChain(e, { option, effort: 'auto', promptTokens: 570 });
    const ff = fakeFetch({ 'llm.vertalrun.com': 'hang', 'gpu.modal.run': 'hang', '': 'ok' });
    const cooldown = new Map<string, number>();
    const t0 = Date.now();
    const p = runChain(chain, msgs, { json: true, maxTokens: 3_000, effort: 'auto', deadline: Date.now() + 140_000 }, { fetch: ff.fn, env: e, cooldown });
    await vi.advanceTimersByTimeAsync(25_000);
    const r = await p;
    expect(r.content).toContain('ok');
    // a GPU foi tentada (não pulada pela regra de tempo) e o 3º provedor entrou antes de 20 s
    expect(ff.calls[1].url).toContain('gpu.modal.run');
    expect(ff.calls[2].at).toBeLessThanOrEqual(FAST_VM_FIRST_MS + FAST_GPU_FIRST_MS + 500);
    expect(Date.now() - t0).toBeLessThanOrEqual(25_000);
    // GPU fria: espera curta, não o castigo de 60 s; VM lenta: castigo de sempre
    expect(cooldown.get('vca-self-hosted-2')! - Date.now()).toBeLessThanOrEqual(FAST_GPU_WARMING_MS);
    expect(cooldown.get('vca-self-hosted')! - Date.now()).toBeGreaterThan(FAST_GPU_WARMING_MS);
    expect(cooldown.get('vca-self-hosted')! - Date.now()).toBeLessThanOrEqual(SELF_HOSTED_COOLDOWN_MS);
  });

  it('desligado: volta ao comportamento antigo (GPU pulada depois da VM lenta)', async () => {
    const e = env({ VERTAL_CODE_AI_FAST_CHAIN: 'false' });
    const chain = buildOptionChain(e, { option: 'code', effort: 'auto', promptTokens: 570 });
    const ff = fakeFetch({ 'llm.vertalrun.com': 'hang', 'gpu.modal.run': 'hang', '': 'ok' });
    const p = runChain(chain, msgs, { json: true, maxTokens: 3_000, effort: 'auto', deadline: Date.now() + 140_000 }, { fetch: ff.fn, env: e, cooldown: new Map() });
    await vi.advanceTimersByTimeAsync(100_000);
    await p;
    expect(ff.calls[1].at).toBeGreaterThan(20_000);
  });
});
