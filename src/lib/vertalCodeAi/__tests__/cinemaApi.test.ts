import { describe, expect, it } from 'vitest';
import {
  characterSeed, cinemaCostCapUsd, cinemaEnabledFor, cinemaEngineUrl, cinemaEnginePayload, cinemaRetailPriceUsd, cleanLyrics,
  loadCinemaConfig, matchMusicRoute, mediaEnvFrom, musicApiEnabledFor, musicCostUsd, musicWorstCostUsd, normCamera, normStyle,
  parseCinemaRequest, parseMusicRequest, parseScreenplay, screenplayMessages, signMediaJob, verifyMediaJob,
} from '../../../../supabase/functions/_shared/vertalCodeAi/cinemaApi';

const KEY = '0b7a4c1e-1111-4222-8333-944455556666';

describe('API Vertal · vídeo cinema e música estúdio', () => {
  it('desligado por padrão; liga por chave (features.cinema / features.music) ou lista; interruptor geral desliga', () => {
    expect(cinemaEnabledFor({}, { id: KEY })).toBe(false);
    expect(cinemaEnabledFor({}, { id: KEY, features: { video: true } })).toBe(false); // vídeo barato não liga o cinema
    expect(cinemaEnabledFor({}, { id: KEY, features: { cinema: true } })).toBe(true);
    expect(cinemaEnabledFor({ VERTAL_VIDEO_API_CINEMA_ENABLED: 'true', VERTAL_VIDEO_API_CINEMA_KEY_IDS: KEY }, { id: KEY })).toBe(true);
    expect(cinemaEnabledFor({ VERTAL_VIDEO_API_CINEMA_ENABLED: 'false' }, { id: KEY, features: { cinema: true } })).toBe(false);
    expect(cinemaEnabledFor({ VERTAL_VIDEO_API_ENABLED: 'false' }, { id: KEY, features: { cinema: true } })).toBe(false);
    expect(musicApiEnabledFor({}, { id: KEY })).toBe(false);
    expect(musicApiEnabledFor({}, { id: KEY, features: { music: true } })).toBe(true);
    expect(musicApiEnabledFor({ VERTAL_MUSIC_API_ENABLED: 'false' }, { id: KEY, features: { music: true } })).toBe(false);
  });

  it('trava de custo do cinema: US$3/min, mínimo 15 s; preço de varejo proposto pela margem do vídeo de verdade', () => {
    const cfg = loadCinemaConfig({});
    expect(cfg.maxCostUsdPerMin).toBe(3);
    expect(cinemaCostCapUsd(cfg, 60)).toBe(3);
    expect(cinemaCostCapUsd(cfg, 120)).toBe(6);
    expect(cinemaCostCapUsd(cfg, 10)).toBe(0.75); // mínimo 0,25 min
    expect(cinemaRetailPriceUsd(cfg, 0.3)).toBe(1.3); // mesma margem: 0,30 → 1,30
    const low = loadCinemaConfig({ VERTAL_VIDEO_API_CINEMA_MAX_COST_USD_PER_MIN: '1.5' });
    expect(cinemaCostCapUsd(low, 60)).toBe(1.5);
  });

  it('pedido de cinema: estilos, aspecto, duração e personagens', () => {
    const cfg = loadCinemaConfig({});
    expect(normStyle('Desenho 3D')).toBe('animacao_3d');
    expect(normStyle('novelinha')).toBe('micro_serie');
    expect(normStyle('qualquer')).toBe('realista');
    expect(normCamera('contra-plongée')).toBe('contra_plongee');
    expect(normCamera('xyz')).toBe('plano_medio');
    const bad = parseCinemaRequest(cfg, { mode: 'cinema', duration_seconds: 2, prompt: 'oi mundo' });
    expect(bad.ok).toBe(false);
    const long = parseCinemaRequest(cfg, { duration_seconds: 9999, prompt: 'história' });
    expect(long.ok).toBe(false);
    const r = parseCinemaRequest(cfg, {
      duration_seconds: 30, prompt: 'Uma mãe reencontra a filha', style: 'micro_serie',
      characters: [{ id: 'mae', name: 'Rita', description: 'a 50-year-old Brazilian woman, short grey hair, red blouse', voice: 'pt-br-feminina' }, { name: 'sem descrição' }],
      series: { title: 'Segredos', episode: 2, previously: 'Rita descobriu a carta.' },
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.req.aspect).toBe('9:16'); // micro-série é vertical por padrão
      expect(r.req.characters).toHaveLength(1);
      expect(r.req.series?.episode).toBe(2);
      expect(r.req.music).toEqual({ quality: 'studio' });
    }
  });

  it('som = imagem: o diretor lista as fontes de cada plano, o instrumento tocado vira o solo da trilha e a região liga/desliga o foley', () => {
    const cfg = loadCinemaConfig({});
    const p = parseCinemaRequest(cfg, { duration_seconds: 10, prompt: 'violinista no terraço ao pôr do sol', region: 'br' });
    if (!p.ok) throw new Error('parse');
    expect(p.req.region).toBe('BR');
    expect(p.req.sceneSound).toBe(true);
    const m = screenplayMessages(p.req);
    expect(m.system).toContain('SOUND MUST MATCH THE PICTURE');
    expect(m.system).toContain('"playing"');
    const llm = '{"title":"T","shots":[{"camera":"drone","seconds":5,"action":"rooftop violinist","sound":{"sources":["Violin","city traffic","wind"],"playing":"violin","ambience":"distant city","energy":"soft"}},' +
      '{"camera":"close","seconds":5,"action":"last note","sound":{"sources":[],"playing":null}}],"music":"solo violin score","score":{"lead":"violin","instruments":["violin","piano"],"mood":"emotional","bpm":76}}';
    const sp = parseScreenplay(llm, p.req)!;
    expect(sp.shots[0].sound).toEqual({ sources: ['violin', 'city traffic', 'wind'], playing: 'violin', ambience: 'distant city', energy: 'soft' });
    expect(sp.shots[1].sound).toBeUndefined();
    expect(sp.score).toEqual({ lead: 'violin', instruments: ['violin', 'piano'], mood: 'emotional', bpm: 76 });
    const pay = cinemaEnginePayload(cfg, p.req, sp, 0.5);
    expect(pay.music).toEqual({ prompt: 'solo violin score', quality: 'studio', score: { lead: 'violin', instruments: ['violin', 'piano'], mood: 'emotional', bpm: 76 } });
    expect(pay.region).toBe('BR');
    expect(pay.scene_sound).toBe(true);
    expect(cinemaEnginePayload(loadCinemaConfig({ VERTAL_VIDEO_API_CINEMA_FOLEY_ENABLED: 'false' }), p.req, sp, 0.5).scene_sound).toBe(false);
    const off = parseCinemaRequest(cfg, { duration_seconds: 5, prompt: 'x y z', scene_sound: false, country: 'xx' });
    if (!off.ok) throw new Error('parse');
    expect(off.req.sceneSound).toBe(false);
    expect(off.req.region).toBe('');
  });

  it('roteiro da LLM: JSON estrito, personagens do cliente vencem, duração ajustada', () => {
    const cfg = loadCinemaConfig({});
    const p = parseCinemaRequest(cfg, { duration_seconds: 12, prompt: 'violinista no telhado', characters: [{ id: 'ana', description: 'curly hair, white dress' }] });
    if (!p.ok) throw new Error('parse');
    const m = screenplayMessages(p.req);
    expect(m.system).toContain('exactly 3 shots');
    expect(m.user).toContain('violinista');
    const llm = 'Claro! ```json\n{"title":"Pôr do sol","setting":"rooftop","characters":[{"id":"ana","description":"OTHER"},{"id":"joao","name":"João","description":"old man, beard"}],' +
      '"shots":[{"camera":"drone","seconds":5,"action":"aerial city","characters":["ana"]},{"camera":"close","seconds":5,"action":"tear","dialogue":{"speaker":"ana","text":"Pra você, mãe."}},{"camera":"detalhe","seconds":5,"action":"bow"},{"camera":"x","seconds":5,"action":"extra"}],"music":"violin score"}```';
    const sp = parseScreenplay(llm, p.req)!;
    expect(sp.title).toBe('Pôr do sol');
    expect(sp.characters.find((c) => c.id === 'ana')?.description).toBe('curly hair, white dress');
    expect(sp.characters.map((c) => c.id)).toEqual(['ana', 'joao']);
    expect(sp.shots.reduce((a, s) => a + s.seconds, 0)).toBe(12);
    expect(sp.shots[1].dialogue?.text).toBe('Pra você, mãe.');
    expect(parseScreenplay('sem json', p.req)).toBeNull();
    const pay = cinemaEnginePayload(cfg, p.req, sp, 0.75);
    expect(pay.budget_usd).toBe(0.75);
    expect(pay.music).toEqual({ prompt: 'violin score', quality: 'studio' });
    expect((pay.characters as Array<{ seed: number }>)[0].seed).toBe(characterSeed({ id: 'ana', name: 'ana', description: 'curly hair, white dress' }));
  });

  it('motor de cinema: URL própria ou derivada do vertal-video', () => {
    expect(cinemaEngineUrl({ VERTAL_OWN_VIDEO_URL: 'https://kuboprotocol--vertal-video-web.us-east.modal.run' })).toBe('https://kuboprotocol--vertal-cinema-web.us-east.modal.run');
    expect(cinemaEngineUrl({ VERTAL_OWN_CINEMA_URL: 'https://x.modal.run/' })).toBe('https://x.modal.run');
    expect(cinemaEngineUrl({})).toBe('');
    const env = mediaEnvFrom({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_OWN_VIDEO_URL: 'https://a', VERTAL_MUSIC_API_ENABLED: 'false', OTHER: 'x' }) });
    expect(env.VERTAL_OWN_VIDEO_URL).toBe('https://a');
    expect(env.VERTAL_MUSIC_API_ENABLED).toBe('false');
    expect(env.OTHER).toBeUndefined();
  });

  it('música: validação, letra escrita pela LLM quando falta, custo medido e teto', () => {
    expect(parseMusicRequest({ prompt: 'x' }).ok).toBe(false);
    expect(parseMusicRequest({ prompt: 'samba', duration_seconds: 5 }).ok).toBe(false);
    const r = parseMusicRequest({ prompt: 'samba enredo', duration_seconds: 90, stems: true });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.req.quality).toBe('studio');
      expect(r.req.writeLyrics).toBe(true);
      expect(musicWorstCostUsd(r.req)).toBeGreaterThan(musicCostUsd('NVIDIA L40S', 75));
    }
    const inst = parseMusicRequest({ prompt: 'lofi beat', instrumental: true, quality: 'standard' });
    expect(inst.ok && inst.req.writeLyrics).toBe(false);
    expect(musicCostUsd('NVIDIA L40S', 100)).toBeCloseTo(0.0542 + 0.00008, 5);
    expect(cleanLyrics('```\n[verse]\nOi  \n```')).toBe('[verse]\nOi');
    expect(matchMusicRoute('POST', '/vertal-ai-api/v1/music/generations')).toEqual({ r: 'create' });
    expect(matchMusicRoute('GET', '/vertal-ai-api/v1/music/genres')).toBe('not_music');
    expect(matchMusicRoute('GET', '/vertal-ai-api/v1/music/mus_abcdefghijkl.sig')).toEqual({ r: 'job', id: 'mus_abcdefghijkl.sig' });
  });

  it('id de trabalho assinado e amarrado à chave', async () => {
    const c = { p: 'fc-ABC123', k: KEY, m: 'cinema', s: 30, c: 1.5, t: 1765000000 };
    const id = await signMediaJob('s3cret', 'cin', c);
    expect(id.startsWith('cin_')).toBe(true);
    expect(await verifyMediaJob('s3cret', 'cin', id, KEY)).toEqual(c);
    expect(await verifyMediaJob('s3cret', 'cin', id, '00000000-0000-0000-0000-000000000001')).toBeNull();
    expect(await verifyMediaJob('outro', 'cin', id, KEY)).toBeNull();
    expect(await verifyMediaJob('s3cret', 'mus', id, KEY)).toBeNull();
  });
});
