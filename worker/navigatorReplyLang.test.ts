// @vitest-environment node
// KYC no celular, continuação 2: o idioma da resposta final só vai ao navd com a flag (fora dela, português de sempre).
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { navdReplyLang } from './navigatorRoutes';

describe('navd reply language (Worker gate)', () => {
  const env = {} as never;
  it('only en/es and only with the flag', async () => {
    const yes = vi.fn(async () => true);
    const no = vi.fn(async () => false);
    expect(await navdReplyLang(env, 'Bearer x', 'u', 'en', yes)).toBe('en');
    expect(await navdReplyLang(env, 'Bearer x', 'u', 'es', yes)).toBe('es');
    expect(await navdReplyLang(env, 'Bearer x', 'u', 'en', no)).toBeNull();
    expect(await navdReplyLang(env, 'Bearer x', 'u', 'pt', yes)).toBeNull();
    expect(await navdReplyLang(env, 'Bearer x', 'u', 'fr', yes)).toBeNull();
    expect(await navdReplyLang(env, 'Bearer x', 'u', undefined, yes)).toBeNull();
    expect(yes).toHaveBeenCalledTimes(2); // sem idioma estrangeiro, nem consulta a flag
  });
  it('flag lookup failing = Portuguese (nothing sent)', async () => {
    expect(await navdReplyLang(env, null, 'u', 'en', async () => { throw new Error('x'); })).toBeNull();
  });
  it('navd keeps Portuguese by default', () => {
    const src = readFileSync('infra/vertal-browser/navd.py', 'utf-8');
    expect(src).toContain('"pt": "responda e resuma em português do Brasil."');
    expect(src).toContain('S.lang = task_lang(body.get("lang"))');
  });
});

import { framedNavigatorTask } from '../supabase/functions/_shared/navigatorCore';

describe('framed task: done language (reteste 05/12: a tarefa pedia "responda em português" e vencia a regra do navd)', () => {
  it('default / pt: exactly as always', () => {
    const t = framedNavigatorTask('me diga o título', 'https://example.com');
    expect(t).toContain('na resposta final (done), responda em português e cite');
    expect(framedNavigatorTask('x y z', 'https://example.com', { replyLang: null })).toBe(framedNavigatorTask('x y z', 'https://example.com'));
  });
  it('en/es: the task asks for the conversation language', () => {
    expect(framedNavigatorTask('tell me the title', 'https://example.com', { replyLang: 'en' })).toContain('responda em INGLÊS');
    expect(framedNavigatorTask('dime el título', 'https://example.com', { replyLang: 'es' })).toContain('responda em ESPANHOL');
    expect(framedNavigatorTask('tell me the title', 'https://example.com', { replyLang: 'en' })).not.toContain('responda em português');
  });
});
