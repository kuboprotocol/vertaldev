// Vertal Avatar AI na GPU própria (2026-12-07, pedido do Laércio "Arrume totalmente o Avatar"):
// sem FAL_KEY o Avatar respondia 503 "avatar_ai_not_configured" e a tela mostrava "Em breve" (#479).
// Agora, para quem está liberado em VERTAL_OWN_AVATAR_* (padrão: só a conta dele), o Avatar roda no app Modal
// "vertal-avatar" (MuseTalk 1.5, MIT) com a voz própria. Sem a flag, tudo continua exatamente como antes.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AVATAR_OWN_DEFAULT_URL,
  AVATAR_OWN_DEFAULT_USER_IDS,
  AVATAR_OWN_MAX_SECONDS,
  avatarEnvFrom,
  avatarOwnAdjustRefund,
  avatarOwnAllowed,
  avatarOwnCharge,
  avatarOwnEngine,
  avatarOwnErrorCode,
  avatarPortraitPrompt,
  avatarPresetOptions,
  avatarStageMessage,
  estimateSpeechSeconds,
  parseAvatarVoice,
  parseUploadSeconds,
} from '../../supabase/functions/_shared/avatarOwn';
import { avatarVideoCredits, avatarVoiceCredits } from '../../supabase/functions/_shared/avatarConfig';
import { parseCapabilities } from '@/lib/creativeCapabilities';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');

const LAERCIO = AVATAR_OWN_DEFAULT_USER_IDS[0];
const OTHER = '11111111-2222-3333-4444-555555555555';
const ENGINE = { VERTAL_OWN_AVATAR_URL: 'https://kuboprotocol--vertal-avatar-web.us-east.modal.run', VERTAL_OWN_AVATAR_TOKEN: 'tok' };

describe('flag VERTAL_OWN_AVATAR_* (desligada por padrão, só a conta dele)', () => {
  it('sem nada configurado: ninguém usa o motor próprio', () => {
    expect(avatarOwnAllowed({}, LAERCIO)).toBe(false);
    expect(avatarOwnAllowed({ ...ENGINE }, LAERCIO)).toBe(false);
    expect(avatarOwnAllowed({ VERTAL_OWN_AVATAR_ENABLED: 'true' }, LAERCIO)).toBe(false);
  });

  it('lê as chaves de dentro do VERTAL_GPU_CONFIG e libera só a conta do Laércio por padrão', () => {
    const env = avatarEnvFrom({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_OWN_AVATAR_ENABLED: 'true', ...ENGINE, OUTRA: 'x' }) });
    expect(env.VERTAL_OWN_AVATAR_URL).toBe(ENGINE.VERTAL_OWN_AVATAR_URL);
    expect(env.OUTRA).toBeUndefined();
    expect(avatarOwnAllowed(env, LAERCIO)).toBe(true);
    expect(avatarOwnAllowed(env, LAERCIO.toUpperCase())).toBe(true);
    expect(avatarOwnAllowed(env, OTHER)).toBe(false);
    expect(avatarOwnAllowed(env, null)).toBe(false);
  });

  it('segredo avulso vence o JSON; "*" abre para todos (decisão do Laércio 2026-12-07)', () => {
    const env = avatarEnvFrom({
      VERTAL_OWN_AVATAR_ENABLED: 'false',
      VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_OWN_AVATAR_ENABLED: 'true', ...ENGINE }),
    });
    expect(avatarOwnAllowed(env, LAERCIO)).toBe(false);
    const star = { VERTAL_OWN_AVATAR_ENABLED: 'true', VERTAL_OWN_AVATAR_USER_IDS: '*', ...ENGINE };
    expect(avatarOwnAllowed(star, OTHER)).toBe(true);
    expect(avatarOwnAllowed(star, LAERCIO)).toBe(true);
    expect(avatarOwnAllowed({ ...star, VERTAL_OWN_AVATAR_ENABLED: 'false' }, OTHER)).toBe(false);
    expect(avatarOwnAllowed({ ...star, VERTAL_OWN_AVATAR_USER_IDS: '' }, OTHER)).toBe(false);
    expect(avatarOwnAllowed({ ...star, VERTAL_OWN_AVATAR_USER_IDS: OTHER }, OTHER)).toBe(true);
  });

  it('URL precisa ser https e ter token; sem URL/token usa o padrão e o token do Clonador', () => {
    expect(avatarOwnAllowed({ VERTAL_OWN_AVATAR_ENABLED: 'true', VERTAL_OWN_AVATAR_URL: 'http://x', VERTAL_OWN_AVATAR_TOKEN: 't' }, LAERCIO)).toBe(false);
    expect(avatarOwnAllowed({ VERTAL_OWN_AVATAR_ENABLED: 'true', VERTAL_OWN_AVATAR_URL: ENGINE.VERTAL_OWN_AVATAR_URL }, LAERCIO)).toBe(false);
    const env = avatarEnvFrom({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_OWN_AVATAR_ENABLED: 'true', VERTAL_OWN_VOICE_TOKEN: 'voz' }) });
    expect(avatarOwnEngine(env)).toEqual({ url: AVATAR_OWN_DEFAULT_URL, token: 'voz' });
    expect(avatarOwnAllowed(env, LAERCIO)).toBe(true);
    expect(avatarOwnAllowed(env, OTHER)).toBe(false);
  });

  it('JSON inválido não quebra', () => {
    expect(avatarOwnAllowed(avatarEnvFrom({ VERTAL_GPU_CONFIG: '{oops' }), LAERCIO)).toBe(false);
  });
});

describe('voz do avatar', () => {
  it('nomes antigos (Male/Female/Neutral) viram vozes prontas em pt-BR', () => {
    expect(parseAvatarVoice('Male')).toMatchObject({ kind: 'preset', preset: { id: 'pt-br-masculina' } });
    expect(parseAvatarVoice('Female')).toMatchObject({ kind: 'preset', preset: { id: 'pt-br-feminina' } });
    expect(parseAvatarVoice(undefined)).toMatchObject({ kind: 'preset' });
  });
  it('voz pronta, minha voz, áudio enviado e inválidos', () => {
    expect(parseAvatarVoice('preset:en-female')).toMatchObject({ kind: 'preset', preset: { id: 'en-female' } });
    expect(parseAvatarVoice('mine')).toEqual({ kind: 'mine' });
    expect(parseAvatarVoice(`mine:${OTHER}`)).toEqual({ kind: 'mine', voiceId: OTHER });
    expect(parseAvatarVoice('upload')).toEqual({ kind: 'upload' });
    expect(parseAvatarVoice('preset:nada')).toBeNull();
    expect(parseAvatarVoice('mine:../x')).toBeNull();
    expect(parseAvatarVoice(42)).toBeNull();
  });
  it('lista de vozes prontas para a tela', () => {
    const p = avatarPresetOptions();
    expect(p.length).toBe(6);
    expect(p.every((o) => o.id.startsWith('preset:'))).toBe(true);
  });
});

describe('preço = o mesmo do Avatar (voz por caracteres + 4 créditos/s), com devolução', () => {
  it('texto: voz + vídeo pelo tamanho estimado (com margem) e no máximo 60 s', () => {
    const c = avatarOwnCharge({ chars: 150 });
    expect(c.voice).toBe(avatarVoiceCredits(150));
    expect(c.seconds).toBe(estimateSpeechSeconds(150));
    expect(c.seconds).toBeGreaterThanOrEqual(10);
    expect(c.video).toBe(avatarVideoCredits(c.seconds));
    expect(avatarOwnCharge({ chars: 5000 }).seconds).toBe(AVATAR_OWN_MAX_SECONDS);
  });
  it('áudio enviado: só o vídeo, pelos segundos medidos (arredonda para cima, máx. 60)', () => {
    expect(avatarOwnCharge({ chars: 0, uploadSeconds: 7.2 })).toEqual({ voice: 0, video: avatarVideoCredits(8), seconds: 8 });
    expect(avatarOwnCharge({ chars: 0, uploadSeconds: 300 }).seconds).toBe(AVATAR_OWN_MAX_SECONDS);
  });
  it('vídeo mais curto devolve a diferença; nunca cobra a mais', () => {
    expect(avatarOwnAdjustRefund(avatarVideoCredits(12), 8)).toBe(avatarVideoCredits(12) - avatarVideoCredits(8));
    expect(avatarOwnAdjustRefund(avatarVideoCredits(8), 20)).toBe(0);
    expect(avatarOwnAdjustRefund(0, 5)).toBe(0);
  });
  it('segundos do áudio enviado precisam ser válidos', () => {
    expect(parseUploadSeconds('6.5')).toBe(6.5);
    expect(parseUploadSeconds(0)).toBeNull();
    expect(parseUploadSeconds('abc')).toBeNull();
  });
});

describe('andamento e erros', () => {
  it('avisa da partida a frio da GPU', () => {
    expect(avatarStageMessage(null, 5_000)).toContain('fila');
    expect(avatarStageMessage(null, 60_000)).toMatch(/Ligando a GPU/);
    expect(avatarStageMessage('voice', 60_000)).toMatch(/motor de voz está ligando/);
    expect(avatarStageMessage('face', 60_000)).toMatch(/GPU está ligando/);
  });
  it('códigos de erro do motor', () => {
    expect(avatarOwnErrorCode('ValueError: no_face')).toBe('no_face');
    expect(avatarOwnErrorCode('expired')).toBe('timeout');
    expect(avatarOwnErrorCode('boom')).toBe('generation_failed');
  });
  it('rosto gerado quando não há foto', () => {
    expect(avatarPortraitPrompt('mulher de 30 anos')).toContain('Person: mulher de 30 anos.');
    expect(avatarPortraitPrompt(undefined)).toContain('friendly adult presenter');
  });
});

describe('tela: capabilities', () => {
  it('motor próprio traz vozes (minhas primeiro) e limite de texto', () => {
    const caps = parseCapabilities({
      avatar: true, video_ai: false, avatar_engine: 'own',
      avatar_presets: [{ id: 'preset:pt-br-feminina', label: { pt: 'Feminina · Português (BR)' } }],
      avatar_my_voices: [{ id: `mine:${OTHER}`, name: 'Laércio' }],
      avatar_max_text_chars: 800,
    });
    expect(caps.avatar_engine).toBe('own');
    expect(caps.avatar_voices?.map((v) => v.id)).toEqual([`mine:${OTHER}`, 'preset:pt-br-feminina']);
    expect(caps.avatar_max_text_chars).toBe(800);
  });
  it('sem motor próprio a resposta antiga continua igual', () => {
    expect(parseCapabilities({ avatar: true, video_ai: true })).toEqual({ avatar: true, video_ai: true });
    expect(parseCapabilities({ avatar: false, video_ai: false, avatar_engine: null })).toEqual({ avatar: false, video_ai: false });
  });
});

describe('creative-video: o caminho antigo não muda para quem não está liberado', () => {
  const src = read('supabase/functions/creative-video/index.ts');
  const own = read('supabase/functions/creative-video/avatarOwn.ts');
  it('só usa o motor próprio com avatarOwnAllowed; senão segue para o fal.ai / 503 de antes', () => {
    expect(src).toMatch(/if \(ownAvatar\) return await avatarOwnSubmit\(/);
    expect(src).toMatch(/return await avatarSubmit\(user, body, idempotencyKey\);/);
    expect(src).toContain('if (!falKey) return j(503, { error: "avatar_ai_not_configured" });');
  });
  it('status do motor próprio segue o asset (engine "own"), não a flag', () => {
    expect(own).toMatch(/metadata as Loose\)\?\.engine !== "own"\) return null/);
  });
  it('vídeo vai para public-assets/<user>/avatar/<asset>.mp4; falha devolve tudo; asset só sai de processing uma vez', () => {
    expect(own).toContain('admin.storage.from("public-assets")');
    expect(own).toContain('`${userId}/avatar/${assetId}.mp4`');
    expect(own).toMatch(/status === "failed" && !meta\.refunded\) meta\.refunded = await refundAll/);
    expect(own).toMatch(/\.eq\("status", "processing"\)/);
    expect(own).toContain('keepCharges()');
  });
  it('só aceita foto/áudio do próprio usuário', () => {
    expect(own).toMatch(/isOwnStorageUrl\(body\.image_url, supaUrl, user\.id\)/);
    expect(own).toMatch(/isOwnStorageUrl\(body\.audio_url, supaUrl, user\.id\)/);
  });
});

describe('licença registrada', () => {
  it('THIRD_PARTY_NOTICES cita o MuseTalk (MIT) e os componentes', () => {
    const n = read('THIRD_PARTY_NOTICES.md');
    expect(n).toMatch(/MuseTalk/);
    expect(n).toMatch(/face-alignment/);
  });
});
