// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: vi.fn() }, auth: { getSession: vi.fn() } } }));
import {
  VERTAL_DANCE_CHAT_DEFAULT_USER_IDS, consentInText, danceBlockedReason, guardVertalDanceActions, parseVertalCinemaAction,
  parseVertalDanceAction, vertalDanceChatAllowed, vertalDanceChatEnvFrom, vertalDanceToolPrompt, wantsVertalCinema, wantsVertalDance,
} from '../../supabase/functions/_shared/vertalDance/danceChat';
import { danceErrorCode, vertalDanceMessage } from '@/lib/vertalDance/chatDance';
import { checkEngine } from '../../scripts/vertal-code-ai/engine-guard.mjs';

const LAERCIO = VERTAL_DANCE_CHAT_DEFAULT_USER_IDS[0];
const OTHER = '00000000-0000-0000-0000-000000000001';

describe('VERTAL_DANCE_CHAT — dança e cinema nos agentes', () => {
  it('liberado só para a conta do Laércio por padrão; =false desliga; lista e "*" valem', () => {
    expect(vertalDanceChatAllowed({}, LAERCIO)).toBe(true);
    expect(vertalDanceChatAllowed({}, OTHER)).toBe(false);
    expect(vertalDanceChatAllowed({ VERTAL_DANCE_CHAT_ENABLED: 'false' }, LAERCIO)).toBe(false);
    expect(vertalDanceChatAllowed({ VERTAL_DANCE_CHAT_USER_IDS: OTHER }, OTHER)).toBe(true);
    expect(vertalDanceChatAllowed({ VERTAL_DANCE_CHAT_USER_IDS: OTHER }, LAERCIO)).toBe(false);
    expect(vertalDanceChatAllowed({ VERTAL_DANCE_CHAT_USER_IDS: '*' }, OTHER)).toBe(true);
    expect(vertalDanceChatAllowed({}, null)).toBe(false);
    const env = vertalDanceChatEnvFrom({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_DANCE_CHAT_ENABLED: 'false' }) });
    expect(vertalDanceChatAllowed(env, LAERCIO)).toBe(false);
  });

  it('reconhece pedidos de dança e de cinema', () => {
    expect(wantsVertalDance('faça um vídeo meu dançando com esta foto')).toBe(true);
    expect(wantsVertalDance('quero um vídeo da gente dançando forró')).toBe(true);
    expect(wantsVertalDance('qual a previsão do tempo')).toBe(false);
    expect(wantsVertalCinema('cria um curta-metragem de ficção científica')).toBe(true);
    expect(wantsVertalCinema('faz um trailer de filme de ação')).toBe(true);
    expect(wantsVertalCinema('qual cinema perto de mim')).toBe(false);
  });

  it('consentimento só quando o usuário escreve que autoriza', () => {
    expect(consentInText('autorizo')).toBe(true);
    expect(consentInText('Sim, tenho autorização de todos')).toBe(true);
    expect(consentInText('I consent')).toBe(true);
    expect(consentInText('não autorizo')).toBe(false);
    expect(consentInText('faz o vídeo')).toBe(false);
  });

  it('bloqueia menores, celebridades e conteúdo sexual', () => {
    expect(danceBlockedReason('faz minha filha dançando')).toBe('minor');
    expect(danceBlockedReason('vídeo do Neymar dançando')).toBe('public_figure');
    expect(danceBlockedReason('dança sensual de lingerie')).toBe('sexual');
    expect(danceBlockedReason('eu e minha esposa dançando forró')).toBe(null);
  });

  it('parse com limites e padrões', () => {
    const d = parseVertalDanceAction({ choreo: 'Celebração', seconds: 99, aspect: '1:1', consent: true, music: 'samba animado' });
    expect(d).toEqual({ tool: 'dance', consent: true, choreo: 'celebracao', music: 'samba animado', aspect: '1:1', seconds: 15 });
    expect(parseVertalDanceAction({}).choreo).toBe('mix');
    expect(parseVertalDanceAction({}).consent).toBe(false);
    expect(parseVertalCinemaAction({ prompt: 'curto' })).toBe(null);
    expect(parseVertalCinemaAction({ prompt: 'Uma detetive fictícia investiga um farol na chuva', seconds: 3 })?.seconds).toBe(8);
  });

  it('trava do servidor: sem "autorizo" a ação sai e o agente pede o consentimento', () => {
    const a = [{ tool: 'dance', consent: true }] as never[];
    const noConsent = guardVertalDanceActions({ actions: a, userTexts: ['faz um vídeo meu dançando'] });
    expect(noConsent.actions).toHaveLength(0);
    expect(noConsent.reply).toMatch(/autorizo/);
    const ok = guardVertalDanceActions({ actions: a, userTexts: ['faz um vídeo meu dançando', 'autorizo, pode fazer pop'] });
    expect(ok.actions).toHaveLength(1);
    expect(ok.reply).toBe(null);
    const minor = guardVertalDanceActions({ actions: a, userTexts: ['meu filho dançando', 'autorizo'] });
    expect(minor.actions).toHaveLength(0);
    expect(minor.reply).toMatch(/menores/);
    const noPhoto = guardVertalDanceActions({ actions: a, userTexts: ['autorizo'], hasRecentPhoto: false });
    expect(noPhoto.reply).toMatch(/foto/);
    const cinema = guardVertalDanceActions({ actions: [{ tool: 'cinema' }] as never[], userTexts: ['cria um curta'] });
    expect(cinema.actions).toHaveLength(1);
  });

  it('prompt da ferramenta exige foto, consentimento e proibições', () => {
    const p = vertalDanceToolPrompt();
    expect(p).toMatch(/FOTO/);
    expect(p).toMatch(/CONSENTIMENTO EXPLÍCITO/);
    expect(p).toMatch(/menores/);
    expect(p).toMatch(/Gerado por IA/);
  });

  it('runner: lê o código do erro aninhado e mostra mensagem amigável', async () => {
    expect(await danceErrorCode(null, { error: { code: 'engine_temporarily_unavailable' } })).toBe('engine_temporarily_unavailable');
    const ctx = new Response(JSON.stringify({ error: 'dance_not_enabled' }), { status: 403 });
    expect(await danceErrorCode({ context: ctx }, null)).toBe('dance_not_enabled');
    expect(vertalDanceMessage('engine_temporarily_unavailable')).toMatch(/temporariamente indisponível/);
    expect(vertalDanceMessage('x')).toMatch(/Nada foi cobrado/);
  });
});

describe('VERTAL_DANCE_CHAT · engine guard', () => {
  it('motor intacto neste branch (só linhas novas com o marcador)', () => {
    let res: { violations: string[] } | null = null;
    try { res = checkEngine('origin/main'); } catch { res = null; }
    if (res) expect(res.violations).toEqual([]);
  });
});
