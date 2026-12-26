import { describe, expect, it } from 'vitest';
import {
  danceEnabledFor, danceEngineUrl, danceEnvFrom, danceEstCostUsd, danceRetailPriceUsd, loadDanceConfig, parseDanceRequest,
} from '../../../../supabase/functions/_shared/vertalCodeAi/danceApi';
import { signMediaJob, verifyMediaJob } from '../../../../supabase/functions/_shared/vertalCodeAi/cinemaApi';

const KEY = '0b7a4c1e-1111-4222-8333-944455556666';
const IMG = 'A'.repeat(2000);

describe('API Vertal · modo dança', () => {
  it('desligado por padrão; liga por chave (features.dance) ou lista; interruptores gerais desligam', () => {
    expect(danceEnabledFor({}, { id: KEY })).toBe(false);
    expect(danceEnabledFor({}, { id: KEY, features: { cinema: true, video: true } })).toBe(false);
    expect(danceEnabledFor({}, { id: KEY, features: { dance: true } })).toBe(true);
    expect(danceEnabledFor({ VERTAL_VIDEO_API_DANCE_ENABLED: 'true', VERTAL_VIDEO_API_DANCE_KEY_IDS: KEY }, { id: KEY })).toBe(true);
    expect(danceEnabledFor({ VERTAL_VIDEO_API_DANCE_ENABLED: 'false' }, { id: KEY, features: { dance: true } })).toBe(false);
    expect(danceEnabledFor({ VERTAL_VIDEO_API_ENABLED: 'false' }, { id: KEY, features: { dance: true } })).toBe(false);
  });

  it('exige consentimento, foto e direito de uso do vídeo de movimento', () => {
    const cfg = loadDanceConfig({});
    expect(parseDanceRequest(cfg, { image_b64: IMG })).toMatchObject({ ok: false, code: 'consent_required' });
    expect(parseDanceRequest(cfg, { consent: true })).toMatchObject({ ok: false, code: 'image_required' });
    expect(parseDanceRequest(cfg, { consent: true, image_b64: IMG, motion_url: 'https://x.com/a.mp4' })).toMatchObject({ ok: false, code: 'motion_rights_required' });
    const ok = parseDanceRequest(cfg, { consent: true, image_b64: IMG, duration_seconds: 99, choreo: 'Celebração', aspect: '1:1' });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.req.seconds).toBe(30);
      expect(ok.req.choreo).toBe('celebracao');
      expect(ok.req.aspect).toBe('1:1');
      expect(ok.req.music).toEqual({ prompt: '', bpm: 120 });
    }
  });

  it('cobrança desligada por padrão; preço proposto = custo × 4,333', () => {
    const cfg = loadDanceConfig({});
    expect(cfg.charge).toBe(false);
    expect(loadDanceConfig({ VERTAL_VIDEO_API_DANCE_CHARGE: 'true' }).charge).toBe(true);
    expect(danceRetailPriceUsd(cfg, 1)).toBe(4.33);
    expect(danceEstCostUsd(2, 12)).toBeGreaterThan(0.5);
    expect(danceEstCostUsd(5, 12)).toBeGreaterThan(danceEstCostUsd(2, 12));
  });

  it('URL do motor e config do VERTAL_GPU_CONFIG', () => {
    expect(danceEngineUrl({ VERTAL_OWN_VIDEO_URL: 'https://ws--vertal-video-web.modal.run' })).toBe('https://ws--vertal-dance-web.modal.run');
    const env = danceEnvFrom({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIDEO_API_DANCE_ENABLED: 'false', OTHER: 'x' }) });
    expect(env.VERTAL_VIDEO_API_DANCE_ENABLED).toBe('false');
    expect(env.OTHER).toBeUndefined();
  });

  it('id do job assinado com prefixo dnc_ e amarrado à chave', async () => {
    const c = { p: 'fc-abc123', k: KEY, m: 'dance', s: 12, c: 4, t: 1 };
    const id = await signMediaJob('s', 'dnc', c);
    expect(id.startsWith('dnc_')).toBe(true);
    expect(await verifyMediaJob('s', 'dnc', id, KEY)).toMatchObject({ p: 'fc-abc123', m: 'dance' });
    expect(await verifyMediaJob('s', 'cin', id, KEY)).toBeNull();
  });
});
