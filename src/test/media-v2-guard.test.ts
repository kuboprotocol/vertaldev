// @vitest-environment node
// MEDIA_V2: o motor (creative-router, chatAgent, runAction, VertalChat) só ganha linhas novas com o marcador.
import { describe, expect, it } from 'vitest';
import { MEDIA_V2_FLAGGED, MEDIA_V2_LINE, mediaV2Allow } from '../../scripts/vertal-code-ai/engine-guard.mjs';

describe('engine guard', () => {
  it('só libera linhas novas com o marcador nos arquivos da lista', () => {
    expect(MEDIA_V2_FLAGGED).toContain('supabase/functions/creative-router/index.ts');
    expect(MEDIA_V2_LINE.test('import { handleImageV2 } // MEDIA_V2')).toBe(true);
    const v = [
      'supabase/functions/creative-router/index.ts: linha nova fora do VERTAL Code AI: if (mediaV2Allowed(x)) return y; // MEDIA_V2',
      'supabase/functions/creative-router/index.ts: linha nova fora do VERTAL Code AI: return foo;',
      'supabase/functions/vibe-code-agent/index.ts: linha nova fora do VERTAL Code AI: // MEDIA_V2',
    ];
    expect(mediaV2Allow([...v])).toEqual(v.slice(1));
  });
});
