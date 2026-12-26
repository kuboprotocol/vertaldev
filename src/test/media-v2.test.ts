// MEDIA_V2 (09/12/2026): criação de fotos e vídeos nos chats — flag, proporção, foto de referência, melhoria do
// pedido, mensagens de erro, espera com prazo, "fazer vídeo desta imagem" e o contrato do chat.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: vi.fn() }, storage: { from: vi.fn() }, auth: { getSession: vi.fn() } } }));

import {
  MEDIA_V2_AVATAR_TIMEOUT_MINUTES, acceptEnhanced, aspectFromPrompt, aspectPixels, buildEnhanceMessages, detectMediaLang,
  mediaErrorText, mediaV2Allowed, normalizeAspect, sanitizeReferenceImage,
} from '../../supabase/functions/_shared/media/mediaV2';
import { generateChatImage } from '../../supabase/functions/_shared/chatImage';
import { imageRequestBody, ownImageRequestBody } from '../../supabase/functions/_shared/vertalCodeAi/router';
import { parseAgentAction } from '../../supabase/functions/_shared/chatAgent';
import { createImage, mediaV2BuildOn, pollUntil, queueImagesForVideo, takeImagesForVideo } from '@/lib/media/mediaClient';
import { loucaCommentRequest } from '@/components/louca/LoucaMediaStudio';
import { PHOTO_EDIT_RE, runImageV2Action } from '@/lib/media/chatImageAction';

const LAERCIO = '5441b397-7be8-44fc-87e8-8057fdb79a0e';

describe('flag VERTAL_MEDIA_V2', () => {
  it('padrão: só a conta do Laércio; false desliga; lista troca; all libera', () => {
    expect(mediaV2Allowed({}, LAERCIO)).toBe(true);
    expect(mediaV2Allowed({}, 'outro')).toBe(false);
    expect(mediaV2Allowed({}, null)).toBe(false);
    expect(mediaV2Allowed({ VERTAL_MEDIA_V2_ENABLED: 'false' }, LAERCIO)).toBe(false);
    expect(mediaV2Allowed({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_MEDIA_V2_USER_IDS: 'abc' }) }, 'ABC')).toBe(true);
    expect(mediaV2Allowed({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_MEDIA_V2_USER_IDS: 'abc' }) }, LAERCIO)).toBe(false);
    expect(mediaV2Allowed({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_MEDIA_V2_ENABLED: 'all' }) }, 'x')).toBe(true);
    expect(mediaV2Allowed({ VERTAL_GPU_CONFIG: '{quebrado' }, LAERCIO)).toBe(true);
  });
  it('build: só com VITE_VERTAL_MEDIA_V2=true', () => {
    expect(mediaV2BuildOn({})).toBe(false);
    expect(mediaV2BuildOn({ VITE_VERTAL_MEDIA_V2: 'true' })).toBe(true);
    expect(mediaV2BuildOn({ VITE_VERTAL_MEDIA_V2: 'false' })).toBe(false);
  });
});

describe('proporção', () => {
  it('aceita 1:1, 9:16, 16:9, 9x16 e nomes; rejeita o resto', () => {
    expect(normalizeAspect('9:16')).toBe('9:16');
    expect(normalizeAspect('16x9')).toBe('16:9');
    expect(normalizeAspect('story')).toBe('9:16');
    expect(normalizeAspect('YouTube')).toBe('16:9');
    expect(normalizeAspect('quadrado')).toBe('1:1');
    expect(normalizeAspect('7:3')).toBeNull();
    expect(normalizeAspect(42)).toBeNull();
  });
  it('lê do pedido em português', () => {
    expect(aspectFromPrompt('um story de um gato astronauta')).toBe('9:16');
    expect(aspectFromPrompt('thumbnail para youtube sobre IA')).toBe('16:9');
    expect(aspectFromPrompt('um gato em 4:5')).toBe('4:5');
    expect(aspectFromPrompt('um sapo verde')).toBeNull();
  });
  it('pixels da GPU própria: máx. 1024 e múltiplos de 16', () => {
    expect(aspectPixels('1:1')).toEqual({ width: 1024, height: 1024 });
    const v = aspectPixels('9:16');
    expect(v.height).toBe(1024);
    expect(v.width % 16).toBe(0);
    expect(aspectPixels('16:9')).toEqual({ width: 1024, height: 576 });
  });
});

describe('foto de referência', () => {
  it('só data:image e https públicos', () => {
    expect(sanitizeReferenceImage('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(sanitizeReferenceImage('https://x.supabase.co/storage/v1/object/sign/a.jpg?token=1')).toMatch(/^https:/);
    expect(sanitizeReferenceImage('http://x.com/a.jpg')).toBeNull();
    expect(sanitizeReferenceImage('https://user:pw@x.com/a.jpg')).toBeNull();
    expect(sanitizeReferenceImage('https://localhost/a.jpg')).toBeNull();
    expect(sanitizeReferenceImage('data:text/html;base64,AAAA')).toBeNull();
    expect(sanitizeReferenceImage('x'.repeat(10))).toBeNull();
  });
  it('Nano Banana recebe a foto como image_url e a instrução de edição', async () => {
    const bodies: Array<{ messages: Array<{ content: unknown }>; image_config?: unknown }> = [];
    const fetchImpl = (async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ choices: [{ message: { images: [{ image_url: { url: 'data:image/png;base64,AAAA' } }] } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await generateChatImage({ prompt: 'estilo anime', apiKey: 'k', fetchImpl, referenceImages: ['https://a.test/f.jpg'], aspectRatio: '9:16' });
    expect(r.ok).toBe(true);
    const content = bodies[0].messages[0].content as Array<{ text?: string }>;
    expect(Array.isArray(content)).toBe(true);
    expect(content[0].text).toMatch(/foto enviada como base/);
    expect(content[1]).toEqual({ type: 'image_url', image_url: { url: 'https://a.test/f.jpg' } });
    expect(bodies[0].image_config).toEqual({ aspect_ratio: '9:16' });
    // sem referência: texto puro como antes
    await generateChatImage({ prompt: 'um gato', apiKey: 'k', fetchImpl });
    expect(typeof bodies[1].messages[0].content).toBe('string');
  });
});

describe('melhoria do pedido', () => {
  it('detecta pt/en/es', () => {
    expect(detectMediaLang('crie um desenho de um sapo com uma estrela')).toBe('pt');
    expect(detectMediaLang('draw a cat with a red hat')).toBe('en');
    expect(detectMediaLang('hazme un dibujo de un perro con el sombrero')).toBe('es');
    expect(detectMediaLang('🐸', 'en-US')).toBe('en');
  });
  it('pede no mesmo idioma e para manter o assunto', () => {
    const m = buildEnhanceMessages('sapo de língua vermelha', 'image', 'pt');
    expect(m[0].content).toMatch(/português do Brasil/);
    expect(m[0].content).toMatch(/mantenha o assunto/);
    expect(buildEnhanceMessages('a cat', 'edit', 'en')[0].content).toMatch(/English/);
  });
  it('aceita a versão melhorada só se mantém o assunto', () => {
    const base = 'sapo de língua vermelha com uma estrela no meio';
    const good = 'Ilustração de um sapo verde simpático com a língua vermelha para fora e uma estrela amarela no meio, cores vivas, luz suave';
    expect(acceptEnhanced(base, good)).toBe(good);
    expect(acceptEnhanced(base, 'Retrato de uma mulher de cabelo verde em estúdio, luz dramática e fundo escuro')).toBe(base);
    expect(acceptEnhanced(base, '')).toBe(base);
    expect(acceptEnhanced(base, null)).toBe(base);
    expect(acceptEnhanced(base, `<think>x</think>"${good}"`)).toBe(good);
    expect(acceptEnhanced('x'.repeat(450), good)).toBe('x'.repeat(450));
  });
});

describe('mensagens e prazos', () => {
  it('erros em frases claras', () => {
    expect(mediaErrorText('insufficient_credits')).toMatch(/Créditos insuficientes/);
    expect(mediaErrorText('timeout', 'en')).toMatch(/took too long/);
    expect(mediaErrorText('image_generation_failed')).toMatch(/devolvido/);
    expect(mediaErrorText('invalid_reference', 'es')).toMatch(/foto/);
    expect(mediaErrorText('qualquer')).toMatch(/volta sozinho/);
  });
  it('avatar: prazo do servidor menor que a espera do cliente', () => {
    expect(MEDIA_V2_AVATAR_TIMEOUT_MINUTES).toBeLessThan(22);
  });
  it('pollUntil termina por prazo, erro repetido, falha ou fim — nunca fica preso', async () => {
    let t = 0;
    const clock = { now: () => t, sleep: async (ms: number) => { t += ms; } };
    const wait = await pollUntil({ ...clock, maxMs: 30_000, everyMs: 5_000, check: async () => ({ state: 'wait' as const }) });
    expect(wait).toEqual({ status: 'timeout', code: 'timeout' });
    t = 0;
    const errs = await pollUntil({ ...clock, maxMs: 10 ** 9, maxConsecutiveErrors: 3, check: async () => { throw new Error('net'); } });
    expect(errs.status).toBe('failed');
    t = 0;
    let n = 0;
    const ticks: string[] = [];
    const done = await pollUntil<string>({ ...clock, maxMs: 10 ** 9, onTick: (i) => ticks.push(i.message ?? ''),
      check: async () => (++n < 3 ? { state: 'wait', message: `passo ${n}` } : { state: 'done', value: 'mp4' }) });
    expect(done).toEqual({ status: 'done', value: 'mp4' });
    expect(ticks).toEqual(['passo 1', 'passo 2']);
    const failed = await pollUntil({ ...clock, maxMs: 10 ** 9, check: async () => ({ state: 'failed' as const, code: 'no_face' }) });
    expect(failed).toEqual({ status: 'failed', code: 'no_face' });
    const cancelled = await pollUntil({ ...clock, maxMs: 10 ** 9, isCancelled: () => true, check: async () => ({ state: 'wait' as const }) });
    expect(cancelled.status).toBe('cancelled');
  });
});

describe('cliente de mídia', () => {
  it('createImage manda proporção, foto e origem; lê o retorno do MEDIA_V2', async () => {
    const invoke = vi.fn(async () => ({ data: { image_url: 'https://cdn/x.png', media_v2: true, asset_id: 'a1', aspect: '9:16', prompt_used: 'melhor', enhanced: true, edited: true }, error: null }));
    const r = await createImage({ prompt: 'estilo anime', aspect: '9:16', referenceImage: 'https://f/a.jpg', source: 'louca' }, invoke as never);
    expect(r).toMatchObject({ ok: true, data: { url: 'https://cdn/x.png', mediaV2: true, aspect: '9:16', promptUsed: 'melhor', edited: true } });
    const body = (invoke.mock.calls[0] as unknown as [string, { body: unknown }])[1].body;
    expect(body).toMatchObject({ tool: 'image', prompt: 'estilo anime', metadata: { source: 'louca', aspect: '9:16', reference_image: 'https://f/a.jpg' } });
  });
  it('createImage sem MEDIA_V2 no servidor: imagem normal, quadrada', async () => {
    const invoke = vi.fn(async () => ({ data: { ok: true, image_url: 'https://cdn/y.png' }, error: null }));
    const r = await createImage({ prompt: 'um gato', source: 'vertal_chat' }, invoke as never);
    expect(r).toMatchObject({ ok: true, data: { mediaV2: false, aspect: '1:1', promptUsed: 'um gato' } });
  });
  it('createImage: erro do servidor vira frase; pedido vazio nem chama', async () => {
    const ctx = new Response(JSON.stringify({ error: 'insufficient_credits' }), { status: 402 });
    const invoke = vi.fn(async () => ({ data: null, error: { message: 'x', context: ctx } }));
    const r = await createImage({ prompt: 'um gato', source: 'vertal_chat' }, invoke as never);
    expect(r).toMatchObject({ ok: false, code: 'insufficient_credits' });
    const none = vi.fn();
    expect((await createImage({ prompt: ' a ', source: 'x' }, none as never)).ok).toBe(false);
    expect(none).not.toHaveBeenCalled();
  });
  it('"fazer vídeo desta imagem": entrega a imagem uma vez só, e só se for recente', () => {
    queueImagesForVideo(['https://cdn/x.png', 'javascript:alert(1)'], 0);
    expect(takeImagesForVideo(1000)).toEqual(['https://cdn/x.png']);
    expect(takeImagesForVideo(1000)).toEqual([]);
    queueImagesForVideo(['https://cdn/x.png'], 0);
    expect(takeImagesForVideo(31 * 60_000)).toEqual([]);
  });
});

describe('contrato do chat e Vertal Code AI', () => {
  it('ação image aceita aspect e use_photo (opcionais)', () => {
    expect(parseAgentAction({ tool: 'image', prompt: 'um gato' })).toEqual({ tool: 'image', prompt: 'um gato' });
    expect(parseAgentAction({ tool: 'image', prompt: 'um gato', aspect: '9:16', use_photo: true })).toEqual({ tool: 'image', prompt: 'um gato', aspect: '9:16', use_photo: true });
    expect(parseAgentAction({ tool: 'image', prompt: 'um gato', aspect: '7:3', use_photo: 'sim' })).toEqual({ tool: 'image', prompt: 'um gato' });
  });
  it('vertal-code-ai: proporção só quando mandada', () => {
    const m = { id: 'x', label: 'x', model: 'google/gemini-2.5-flash-image', provider: 'openrouter' } as never;
    expect(imageRequestBody(m, 'gato').image_config).toBeUndefined();
    expect(imageRequestBody(m, 'gato', [], '16:9').image_config).toEqual({ aspect_ratio: '16:9' });
    expect(ownImageRequestBody('gato')).toMatchObject({ width: 1024, height: 1024 });
    expect(ownImageRequestBody('gato', { width: 576, height: 1024 })).toMatchObject({ width: 576, height: 1024 });
  });
  it('LOUCA: pedido de comentário curto, no idioma, sem descrever de novo', () => {
    expect(loucaCommentRequest('um sapo', true, 'pt-BR')).toMatch(/a partir da minha foto.*1–2 frases/);
    expect(loucaCommentRequest('a frog', false, 'en-US')).toMatch(/Comment on the result/);
  });
});

describe('ação image do Vertal Chat (MEDIA_V2)', () => {
  it('usa a foto só com use_photo e marca o cartão com os campos do MEDIA_V2', async () => {
    const create = vi.fn(async () => ({ ok: true as const, data: { url: 'https://cdn/x.png', mediaV2: true, assetId: 'a', aspect: '9:16' as const, promptUsed: 'melhor', enhanced: true, edited: true } }));
    const photoUrl = vi.fn(async () => 'https://files/f.jpg');
    const out = await runImageV2Action({ tool: 'image', prompt: 'estilo anime', aspect: '9:16', use_photo: true }, { newId: () => 'a1' }, { create, photoUrl });
    expect(photoUrl).toHaveBeenCalled();
    expect((create.mock.calls[0] as unknown as [{ referenceImage: string }])[0].referenceImage).toBe('https://files/f.jpg');
    expect(out.artifact).toMatchObject({ kind: 'image', mediaV2: true, aspect: '9:16', promptUsed: 'melhor', edited: true });
    expect(out.result.summary).toMatch(/proporção 9:16/);
    const plain = await runImageV2Action({ tool: 'image', prompt: 'um gato' }, { newId: () => 'a2' }, { create, photoUrl: vi.fn(async () => 'x') });
    expect((create.mock.calls[1] as unknown as [{ referenceImage: unknown }])[0].referenceImage).toBeNull();
    expect(plain.result.ok).toBe(true);
  });
  it('pedido que fala da foto enviada também usa a foto', () => {
    expect(PHOTO_EDIT_RE.test('deixa essa foto em estilo anime')).toBe(true);
    expect(PHOTO_EDIT_RE.test('turn this photo into a painting')).toBe(true);
    expect(PHOTO_EDIT_RE.test('pon esta foto en blanco y negro')).toBe(true);
    expect(PHOTO_EDIT_RE.test('um sapo de língua vermelha')).toBe(false);
  });
  it('falha vira frase clara (sem cartão)', async () => {
    const create = vi.fn(async () => ({ ok: false as const, code: 'insufficient_credits', message: 'Créditos insuficientes para esta criação.' }));
    const out = await runImageV2Action({ tool: 'image', prompt: 'um gato' }, { newId: () => 'a3' }, { create });
    expect(out).toMatchObject({ error: 'Créditos insuficientes para esta criação.', result: { ok: false } });
  });
});

