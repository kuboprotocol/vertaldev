// IMAGE_ASPECT (2026-12-09): tamanho pedido → proporção da GPU própria e do Nano Banana, atrás da flag.
import { describe, expect, it } from 'vitest';
import { aspectFromSize, imageAspectAllowed } from '../../supabase/functions/_shared/creativeImageGen';
import { generateChatImage } from '../../supabase/functions/_shared/chatImage';

const LAERCIO = '5441b397-7be8-44fc-87e8-8057fdb79a0e';

describe('IMAGE_ASPECT', () => {
  it('tamanhos da Steam viram a proporção suportada mais próxima', () => {
    expect(aspectFromSize('3840x1240')).toEqual({ aspect: '21:9', own: { width: 1024, height: 432 } });
    expect(aspectFromSize('1920x1080')?.aspect).toBe('16:9');
    expect(aspectFromSize('600x900')?.aspect).toBe('2:3');
    expect(aspectFromSize('748x896')?.aspect).toBe('4:5');
    expect(aspectFromSize('1024x1024')?.aspect).toBe('1:1');
    expect(aspectFromSize('abc')).toBeNull();
    const own = aspectFromSize('600x900')!.own;
    expect(own.width % 16).toBe(0);
    expect(Math.max(own.width, own.height)).toBe(1024);
  });
  it('flag: padrão só o Laércio; false desliga; all libera', () => {
    expect(imageAspectAllowed({}, LAERCIO)).toBe(true);
    expect(imageAspectAllowed({}, 'outro')).toBe(false);
    expect(imageAspectAllowed({ VERTAL_IMAGE_ASPECT_ENABLED: 'false' }, LAERCIO)).toBe(false);
    expect(imageAspectAllowed({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_IMAGE_ASPECT_ENABLED: 'all' }) }, 'outro')).toBe(true);
  });
  it('Nano Banana recebe image_config só quando há proporção', async () => {
    const bodies: any[] = [];
    const fetchImpl = (async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ choices: [{ message: { images: [{ image_url: { url: 'data:image/png;base64,AAAA' } }] } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    await generateChatImage({ prompt: 'a house', apiKey: 'k', fetchImpl, aspectRatio: '21:9' });
    await generateChatImage({ prompt: 'a house', apiKey: 'k', fetchImpl });
    expect(bodies[0].image_config).toEqual({ aspect_ratio: '21:9' });
    expect(bodies[1].image_config).toBeUndefined();
  });
});
