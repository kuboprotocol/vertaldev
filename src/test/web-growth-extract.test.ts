// Crescer na internet (WEB_GROWTH): o script de leitura do X (infra/vertal-browser/navd_growth_extract.js) em DOM
// simulado (jsdom). Os seletores reais do X mudam sem aviso; isto prova a lógica, não o site de hoje.
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const SCRIPT = readFileSync('infra/vertal-browser/navd_growth_extract.js', 'utf8');

function run(): { state: string; items: Array<Record<string, unknown> & { metrics: Record<string, number> }>; profile: { followers: number } | null } {
  // eslint-disable-next-line no-eval
  return JSON.parse((0, eval)(SCRIPT));
}

function tweet(opts: { handle: string; id: string; text: string; label?: string; time?: string; lang?: string }) {
  return `<article data-testid="tweet">
    <a href="/${opts.handle}/status/${opts.id}"><time datetime="${opts.time ?? '2026-12-08T15:00:00.000Z'}">2h</time></a>
    <div data-testid="tweetText" lang="${opts.lang ?? 'pt'}">${opts.text}</div>
    <div role="group" aria-label="${opts.label ?? ''}"></div>
  </article>`;
}

afterEach(() => { document.body.innerHTML = ''; window.history.replaceState({}, '', '/'); });

describe('navd_growth_extract.js', () => {
  it('lê posts com métricas do aria-label (inglês e português, k/mil, milhar com ponto)', () => {
    document.body.innerHTML = [
      tweet({ handle: 'ana', id: '1866000000000000001', text: 'IA vai mudar o código', label: '120 replies, 45 reposts, 1.2K likes, 300 bookmarks, 25K views' }),
      tweet({ handle: 'bob', id: '1866000000000000002', text: 'outro', label: '12 respostas, 3 reposts, 1.234 curtidas, 9 itens salvos, 2,5 mil visualizações' }),
      tweet({ handle: 'bob', id: '1866000000000000002', text: 'duplicado' }),
    ].join('');
    const out = run();
    expect(out.state).toBe('ok');
    expect(out.items).toHaveLength(2);
    expect(out.items[0]).toMatchObject({ url: 'https://x.com/ana/status/1866000000000000001', postId: '1866000000000000001', author: 'ana', text: 'IA vai mudar o código', lang: 'pt', createdAt: '2026-12-08T15:00:00.000Z' });
    expect(out.items[0].metrics).toEqual({ replies: 120, reposts: 45, likes: 1200, bookmarks: 300, views: 25000 });
    expect(out.items[1].metrics).toEqual({ replies: 12, reposts: 3, likes: 1234, bookmarks: 9, views: 2500 });
  });

  it('cai para os botões quando não há aria-label no grupo, e lê seguidores do perfil', () => {
    document.body.innerHTML = `<a href="/me/verified_followers"><span>1.523</span> Seguidores</a>
      <article data-testid="tweet"><a href="/me/status/1866000000000000009"><time datetime="2026-12-08T10:00:00Z"></time></a>
      <div data-testid="tweetText">meu post</div>
      <button data-testid="reply" aria-label="7 Replies. Reply"></button><button data-testid="like" aria-label="88 Likes. Like"></button>
      <a href="/me/status/1866000000000000009/analytics" aria-label="4,321 views. View post analytics"></a></article>`;
    const out = run();
    expect(out.items[0].metrics).toEqual({ replies: 7, likes: 88, views: 4321 });
    expect(out.profile).toEqual({ followers: 1523 });
  });

  it('deslogado → login; desafio → challenge; nunca devolve itens nesses casos', () => {
    document.body.innerHTML = '<div><a data-testid="loginButton" href="/login">Entrar</a></div>';
    expect(run()).toMatchObject({ state: 'login', items: [] });
    document.body.innerHTML = '<iframe src="https://client-api.arkoselabs.com/x"></iframe>';
    expect(run()).toMatchObject({ state: 'challenge', items: [] });
  });

  it('página sem posts → empty', () => {
    document.body.innerHTML = '<main>Nada aqui</main>';
    expect(run().state).toBe('empty');
  });

  it('o script só lê (sem click, sem digitar, sem fetch)', () => {
    expect(SCRIPT).not.toMatch(/\.click\(|dispatchEvent|fetch\(|XMLHttpRequest|\.value\s*=|innerHTML\s*=/);
  });
});
