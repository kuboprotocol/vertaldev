// Avatar AI e qualidades Realista/Ultra do Video Studio dependem do fal.ai (FAL_KEY). Regressão 2026-12-07:
// sem a chave, o Avatar respondia 503 "avatar_ai_not_configured" e as qualidades com IA apareciam e falhavam.
import { describe, expect, it } from 'vitest';
import { parseCapabilities, visibleVideoTiers } from './creativeCapabilities';
import { VIDEO_TIERS } from '@/config/videoStudio';

describe('creativeCapabilities', () => {
  it('só considera disponível com true explícito', () => {
    expect(parseCapabilities({ avatar: true, video_ai: true })).toEqual({ avatar: true, video_ai: true });
    expect(parseCapabilities({ avatar: 'yes' })).toEqual({ avatar: false, video_ai: false });
    expect(parseCapabilities(null)).toEqual({ avatar: false, video_ai: false });
  });

  it('sem fal.ai esconde as qualidades com IA e mantém o Express', () => {
    const none = visibleVideoTiers(VIDEO_TIERS, { avatar: false, video_ai: false });
    expect(none).toContain('express');
    for (const k of none) expect(VIDEO_TIERS[k].engine).not.toBe('fal');
    expect(visibleVideoTiers(VIDEO_TIERS, null)).toEqual(none);
    const all = visibleVideoTiers(VIDEO_TIERS, { avatar: true, video_ai: true });
    expect(all).toEqual(Object.keys(VIDEO_TIERS));
  });
});
