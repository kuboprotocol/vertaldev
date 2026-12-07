import { describe, expect, it } from 'vitest';
import { isVibePostCommand, parseVibePostCommand } from './vibeCommand';

describe('/postar no Vibe Code', () => {
  it('ajuda sem argumentos ou com rede desconhecida', () => {
    expect(parseVibePostCommand('/postar')).toEqual({ kind: 'help' });
    expect(parseVibePostCommand('/postar orkut oi')).toEqual({ kind: 'help' });
    expect(parseVibePostCommand('/postar x')).toEqual({ kind: 'help' });
    expect(isVibePostCommand('/postar x oi')).toBe(true);
    expect(isVibePostCommand('postar x oi')).toBe(false);
    expect(parseVibePostCommand('/navegar abra x.com')).toBeNull();
  });
  it('entrar / conferir', () => {
    expect(parseVibePostCommand('/postar entrar no instagram')).toEqual({ kind: 'login', network: 'instagram' });
    expect(parseVibePostCommand('/postar login twitter')).toEqual({ kind: 'login', network: 'x' });
    expect(parseVibePostCommand('/postar conferir linkedin')).toEqual({ kind: 'check', network: 'linkedin' });
  });
  it('publicar pela API ou pelo navegador, com texto ou tema', () => {
    expect(parseVibePostCommand('/postar x Lancei meu app https://a.vertal.app')).toEqual({ kind: 'publish', network: 'x', via: 'api', text: 'Lancei meu app https://a.vertal.app' });
    expect(parseVibePostCommand('/postar no x pelo navegador: Lancei!')).toEqual({ kind: 'publish', network: 'x', via: 'browser', text: 'Lancei!' });
    expect(parseVibePostCommand('/postar linkedin navegador sobre o app de agenda que criei')).toEqual({ kind: 'publish', network: 'linkedin', via: 'browser', topic: 'o app de agenda que criei' });
    expect(parseVibePostCommand('/postar threads navegador Oi\nsegunda linha')).toEqual({ kind: 'publish', network: 'threads', via: 'browser', text: 'Oi\nsegunda linha' });
  });
});
