// Capa / ilustração do Vertal Ebook Engine. Regressão de 2026-12-01: sem LOVABLE_API_KEY o ebook saía
// sem capa e "Nova capa com IA" respondia 503. Agora: GPU própria (FLUX) → Nano Banana (OpenRouter) → Lovable.
import { describe, expect, it, vi } from 'vitest';
import {
  EBOOK_FALLBACK_RESERVE_MS,
  EBOOK_OWN_MAX_TIMEOUT_MS,
  EBOOK_OWN_MIN_TIMEOUT_MS,
  EBOOK_REQUEST_BUDGET_MS,
  ebookOwnBudgetMs,
  ebookOwnSize,
  ebookOwnTimeoutMs,
  ebookWarmOwnImage,
  generateEbookImage,
} from '../../../supabase/functions/_shared/ebookImageGen';
import { CHAT_IMAGE_ENDPOINT, CHAT_IMAGE_MODEL } from '../../../supabase/functions/_shared/chatImage';

const JPG = 'data:image/jpeg;base64,/9j/4AAQ';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const OWN = 'https://own-image.example.modal.run';
const res = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const orOk = () => res(200, { choices: [{ message: { images: [{ image_url: { url: PNG } }] } }] });
const gpuCfg = JSON.stringify({ VERTAL_OWN_IMAGE_URL: OWN, VERTAL_OWN_IMAGE_TOKEN: 'tok' });

describe('generateEbookImage', () => {
  it('usa a GPU própria primeiro (config dentro do VERTAL_GPU_CONFIG), com formato de capa', async () => {
    const f = vi.fn(async () => res(200, { image: JPG }));
    const out = await generateEbookImage('capa', 'cover', { VERTAL_GPU_CONFIG: gpuCfg, OPENROUTER_API_KEY: 'or' }, f as unknown as typeof fetch);
    expect(out.image?.provider).toBe('own');
    expect(out.image?.url).toBe(JPG);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${OWN}/generate`);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ prompt: 'capa', steps: 4, ...ebookOwnSize('cover') });
  });

  it('cai para o Nano Banana (OpenRouter) quando a GPU própria falha, sem LOVABLE_API_KEY', async () => {
    const f = vi.fn(async (url: string) => (String(url).startsWith(OWN) ? res(503, {}) : orOk()));
    const out = await generateEbookImage('capa', 'cover', { VERTAL_GPU_CONFIG: gpuCfg, OPENROUTER_API_KEY: 'or' }, f as unknown as typeof fetch);
    expect(out.image).toMatchObject({ provider: 'openrouter', model: CHAT_IMAGE_MODEL, url: PNG });
    expect(out.fails).toContain('own:503');
    expect(f.mock.calls.map((c) => c[0])).toEqual([`${OWN}/generate`, CHAT_IMAGE_ENDPOINT]);
  });

  it('sem GPU própria configurada vai direto ao OpenRouter', async () => {
    const f = vi.fn(async () => orOk());
    const out = await generateEbookImage('ilustração', 'illustration', { OPENROUTER_API_KEY: 'or' }, f as unknown as typeof fetch);
    expect(out.image?.provider).toBe('openrouter');
    expect(out.fails).toEqual(['own:not_configured']);
  });

  it('Lovable só entra se a chave existir', async () => {
    const f = vi.fn(async () => res(500, {}));
    const none = await generateEbookImage('capa', 'cover', {}, f as unknown as typeof fetch);
    expect(none.image).toBeNull();
    expect(f).not.toHaveBeenCalled();

    const g = vi.fn(async (url: string) => (String(url).includes('lovable') ? orOk() : res(500, {})));
    const lov = await generateEbookImage('capa', 'cover', { LOVABLE_API_KEY: 'lk' }, g as unknown as typeof fetch);
    expect(lov.image?.provider).toBe('lovable');
  });

  it('mesmo teto de partida a frio do Vertal Imagem', () => {
    expect(ebookOwnTimeoutMs({})).toBe(70_000);
    expect(ebookOwnTimeoutMs({ VERTAL_OWN_IMAGE_TIMEOUT_MS: '45000' })).toBe(45_000);
  });

  it('com prazo do pedido, o fallback faz 1 tentativa só quando não cabem 2', async () => {
    let t = 0;
    const now = () => t;
    // GPU própria "demora" até 100 s e falha; sobra 50 s no prazo de 150 s → 1 tentativa do Nano Banana.
    const f = vi.fn(async (url: string) => {
      if (String(url).startsWith(OWN)) { t = 100_000; return res(503, {}); }
      return res(500, {});
    });
    const out = await generateEbookImage('capa', 'cover', { VERTAL_GPU_CONFIG: gpuCfg, OPENROUTER_API_KEY: 'or' }, f as unknown as typeof fetch, { startedAt: 0, now });
    expect(out.image).toBeNull();
    expect(f.mock.calls.filter((c) => c[0] === CHAT_IMAGE_ENDPOINT)).toHaveLength(1);

    // Sem gastar o prazo: 2 tentativas (padrão do Vertal Chat).
    t = 0;
    const g = vi.fn(async () => res(500, {}));
    await generateEbookImage('capa', 'cover', { OPENROUTER_API_KEY: 'or' }, g as unknown as typeof fetch, { startedAt: 0, now });
    expect(g).toHaveBeenCalledTimes(2);
  });
});

describe('teto próprio do ebook (partida a frio do FLUX ~96 s)', () => {
  it('editor (~1 s decorrido) espera até 110 s e ainda sobra reserva para o Nano Banana', () => {
    expect(ebookOwnBudgetMs(0)).toBe(EBOOK_OWN_MAX_TIMEOUT_MS);
    expect(ebookOwnBudgetMs(1_500)).toBe(110_000);
    expect(110_000 + EBOOK_FALLBACK_RESERVE_MS + 1_500).toBeLessThanOrEqual(EBOOK_REQUEST_BUDGET_MS);
    expect(EBOOK_REQUEST_BUDGET_MS).toBe(150_000);
  });

  it('criação: usa o que sobrar depois do texto, nunca abaixo do piso', () => {
    expect(ebookOwnBudgetMs(60_000)).toBe(60_000);
    expect(ebookOwnBudgetMs(140_000)).toBe(EBOOK_OWN_MIN_TIMEOUT_MS);
  });

  it('não muda o teto do Vertal Imagem (VERTAL_OWN_IMAGE_TIMEOUT_MS) sem prazo do pedido', () => {
    expect(ebookOwnTimeoutMs({ VERTAL_OWN_IMAGE_TIMEOUT_MS: '70000' })).toBe(70_000);
  });
});

describe('ebookWarmOwnImage (pré-aquecimento)', () => {
  it('faz GET /health com o token da GPU e não lança', async () => {
    const f = vi.fn(async () => res(200, { ok: true }));
    await expect(ebookWarmOwnImage({ VERTAL_GPU_CONFIG: gpuCfg }, f as unknown as typeof fetch)).resolves.toBe('warm');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${OWN}/health`);
    expect(init.method).toBe('GET');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('erros e falta de configuração são ignorados', async () => {
    const boom = vi.fn(async () => { throw new TypeError('net'); });
    await expect(ebookWarmOwnImage({ VERTAL_GPU_CONFIG: gpuCfg }, boom as unknown as typeof fetch)).resolves.toBe('TypeError');
    const f = vi.fn();
    await expect(ebookWarmOwnImage({}, f as unknown as typeof fetch)).resolves.toBe('not_configured');
    expect(f).not.toHaveBeenCalled();
    const bad = vi.fn(async () => res(401, {}));
    await expect(ebookWarmOwnImage({ VERTAL_GPU_CONFIG: gpuCfg }, bad as unknown as typeof fetch)).resolves.toBe('http_401');
  });
});
