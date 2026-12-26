// Regressão (ao vivo, 2026-12-08): Slides do Design Premium falhava sempre com
// "OpenRouter API key not configured" (chamava a OpenRouter do navegador, sem chave), e o
// caminho do servidor (creative-router chat_json) dava openrouter_http_404 com openai/gpt-3.5-turbo.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('./openrouterService', () => ({
  openRouterService: {
    chat: vi.fn(async () => {
      throw new Error('OpenRouter API key not configured');
    }),
    chatViaServer: vi.fn(async () => ({
      choices: [{ message: { role: 'assistant', content: 'SLIDE 1:\nTITLE: Abertura\nCONTENT: Olá' } }],
    })),
  },
}));

import { openRouterService } from './openrouterService';
import { SlideGeneratorService } from './slideGeneratorService';

describe('Slides pelo servidor', () => {
  it('gera a apresentação pelo creative-router, nunca pela OpenRouter no navegador', async () => {
    const result = await new SlideGeneratorService().generatePresentation({ topic: 'Lançamento', numSlides: 1 });
    expect(result.slides[0].title).toBe('Abertura');
    expect(openRouterService.chatViaServer).toHaveBeenCalledTimes(1);
    expect(openRouterService.chat).not.toHaveBeenCalled();
  });

  it('chat_json usa um modelo que existe na OpenRouter', () => {
    const src = readFileSync(resolve(__dirname, '../../supabase/functions/creative-router/index.ts'), 'utf8');
    const model = src.match(/const CHAT_JSON_MODEL = "([^"]+)"/)?.[1];
    expect(model).toBe('openai/gpt-4o-mini');
  });
});
