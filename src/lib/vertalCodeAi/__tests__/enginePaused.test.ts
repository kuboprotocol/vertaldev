// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  ENGINE_PAUSED_CODE, enginePausedError, enginePausedMessage, isEnginePaused, readEngineResponse, wantsPortuguese,
} from '../../../../supabase/functions/_shared/vertalCodeAi/enginePaused';
import { submitVertalSing } from '../../../../supabase/functions/_shared/singing/singEngine';

describe('motor Modal pausado (limite de gasto / workspace desativado)', () => {
  it('reconhece as recusas reais do Modal', () => {
    expect(isEnginePaused(404, 'modal-http: workspace ac-0RsMXWIOO0ffwKqRwTvm5i is disabled')).toBe(true);
    expect(isEnginePaused(429, 'Workspace kuboprotocol has exceeded its spend limit')).toBe(true);
    expect(isEnginePaused(402, '{"detail":"spending limit reached"}')).toBe(true);
  });

  it('não confunde com erro do pedido, motor ocupado ou sucesso', () => {
    expect(isEnginePaused(200, 'workspace x is disabled')).toBe(false);
    expect(isEnginePaused(400, '{"detail":"consent_required"}')).toBe(false);
    expect(isEnginePaused(503, 'upstream busy')).toBe(false);
    expect(isEnginePaused(404, 'Not Found')).toBe(false);
  });

  it('mensagem amigável em pt quando o cliente pede pt, senão en; sempre "nada cobrado"', () => {
    expect(wantsPortuguese('pt-BR,pt;q=0.9')).toBe(true);
    expect(wantsPortuguese('en-US,en;q=0.9,pt;q=0.5')).toBe(true);
    expect(wantsPortuguese('en-US')).toBe(false);
    expect(enginePausedMessage('dance', true)).toMatch(/motor de vídeo de dança está temporariamente indisponível.*Nada foi cobrado/);
    expect(enginePausedMessage('cinema', false)).toMatch(/cinema video engine is temporarily unavailable.*Nothing was charged/);
    const e = enginePausedError('video', 'pt-BR');
    expect(e.status).toBe(503);
    expect(e.headers['Retry-After']).toBe('3600');
    expect(e.body.error.code).toBe(ENGINE_PAUSED_CODE);
    expect(e.body.error.charged).toBe(false);
  });

  it('lê texto e JSON da resposta numa só leitura', async () => {
    const ok = await readEngineResponse(new Response('{"id":"fc-ABC"}', { status: 200 }));
    expect(ok.data.id).toBe('fc-ABC');
    expect(ok.paused).toBe(false);
    const off = await readEngineResponse(new Response('modal-http: workspace ac-1 is disabled', { status: 404 }));
    expect(off.paused).toBe(true);
    expect(off.data).toEqual({});
  });

  it('canto: motor pausado vira engine_paused (a rota responde 503 amigável, sem cobrar)', async () => {
    const f = (async () => new Response('modal-http: workspace ac-1 is disabled', { status: 404 })) as unknown as typeof fetch;
    const r = await submitVertalSing({ url: 'https://x', token: 't' }, { imageUrl: 'https://i', lyrics: 'la', style: 'pop', language: 'pt', seconds: 10 } as never, f);
    expect(r).toEqual({ error: 'engine_paused', status: 503 });
  });
});
