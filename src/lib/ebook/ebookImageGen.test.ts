// Capa / ilustração do Vertal Ebook Engine. Regressão de 2026-12-01: sem LOVABLE_API_KEY o ebook saía
// sem capa e "Nova capa com IA" respondia 503. Agora: GPU própria (FLUX) → Nano Banana (OpenRouter) → Lovable.
import { describe, expect, it, vi } from 'vitest';
import { ebookOwnSize, ebookOwnTimeoutMs, generateEbookImage } from '../../../supabase/functions/_shared/ebookImageGen';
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
});
