// KYC no celular — núcleo puro (supabase/functions/_shared/kycHandoff.ts).
// Mesmos casos de detecção do navd (infra/vertal-browser/kyc_cases.json).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  KYC_HANDOFF_OWNER_IDS, KYC_LIMITS, allSlotsFilled, deviceHash, detectKycStep, kycAccessResponse, kycAllowed, kycLang, loadKycConfig,
  navdAnswerFor, newDeviceKey, newHandoffId, newHandoffRecord, ownerView, phoneView, safePageUrl, sanitizeFileName, signHandoffToken,
  transitionHandoff, validateKycFile, vendorCrossDeviceUrl, verifyHandoffToken, withExpiry, type KycDetection, type KycProbe,
} from '../../supabase/functions/_shared/kycHandoff';

const LAERCIO = KYC_HANDOFF_OWNER_IDS[0];
const OTHER = '99999999-9999-4999-8999-999999999999';
const CASES = JSON.parse(readFileSync(path.resolve(__dirname, '../../infra/vertal-browser/kyc_cases.json'), 'utf8')).cases as Array<{
  name: string; probe: KycProbe; detected: boolean; kind?: string; vendor?: string | null; liveCameraOnly?: boolean; slots?: number;
}>;

describe('flag VERTAL_KYC_HANDOFF', () => {
  it('desligada por padrão para todos', () => {
    expect(kycAllowed(loadKycConfig({}), LAERCIO)).toBe(false);
    expect(kycAccessResponse(LAERCIO, {})[0]).toBe(404);
  });
  it('ligada sem lista = só a conta do Laércio', () => {
    const cfg = loadKycConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_KYC_HANDOFF_ENABLED: 'true' }) });
    expect(kycAllowed(cfg, LAERCIO)).toBe(true);
    expect(kycAllowed(cfg, OTHER)).toBe(false);
    expect(kycAccessResponse(OTHER, { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_KYC_HANDOFF_ENABLED: true }) })).toEqual([404, { ok: false, error: 'not_found' }]);
  });
  it('"*" abre para todos; segredo avulso vence o VERTAL_GPU_CONFIG', () => {
    const cfg = loadKycConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_KYC_HANDOFF_ENABLED: 'true', VERTAL_KYC_HANDOFF_USER_IDS: '*' }) });
    expect(kycAllowed(cfg, OTHER)).toBe(true);
    const off = loadKycConfig({ VERTAL_KYC_HANDOFF_ENABLED: 'false', VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_KYC_HANDOFF_ENABLED: 'true' }) });
    expect(off.enabled).toBe(false);
  });
  it('JSON quebrado no VERTAL_GPU_CONFIG = desligado', () => {
    expect(loadKycConfig({ VERTAL_GPU_CONFIG: '{oops' }).enabled).toBe(false);
  });
});

describe('detecção da etapa de KYC (casos compartilhados com o navd)', () => {
  for (const c of CASES) {
    it(c.name, () => {
      const d = detectKycStep(c.probe);
      expect(d.detected).toBe(c.detected);
      if (!c.detected) return;
      if (c.kind) expect(d.kind).toBe(c.kind);
      if ('vendor' in c) expect(d.vendor?.id ?? null).toBe(c.vendor);
      if ('liveCameraOnly' in c) expect(d.liveCameraOnly).toBe(c.liveCameraOnly);
      if ('slots' in c) expect(d.uploadSlots.length).toBe(c.slots);
    });
  }
  it('frente e verso viram campos com o lado certo', () => {
    const d = detectKycStep(CASES.find((c) => c.name === 'document upload pt')!.probe);
    expect(d.uploadSlots.map((s) => s.side)).toEqual(['front', 'back']);
  });
  it('link oficial "continuar no celular" do fornecedor é oferecido', () => {
    const d = detectKycStep({
      url: 'https://banco.example.com.br/kyc', text: 'Verifique sua identidade',
      frames: ['https://sdk.onfido.com/x'],
      links: [{ href: 'https://id.onfido.com/AbCdEf123', text: 'Continuar no celular' }, { href: 'https://evil.example.org/x', text: 'Continuar no celular' }],
    });
    expect(d.detected).toBe(true);
    expect(d.vendorPhoneUrl).toBe('https://id.onfido.com/AbCdEf123');
  });
  it('link de outro domínio nunca vira "link do fornecedor"', () => {
    const d = detectKycStep({ url: 'https://loja.example.com/kyc', text: 'Envie seu documento', fileInputs: [{ slot: 0, accept: 'image/*' }], links: [{ href: 'https://phishing.example.net/x', text: 'abrir no celular' }] });
    expect(d.vendorPhoneUrl).toBeNull();
  });
  it('sessão cross-device só nos padrões oficiais e só https', () => {
    expect(vendorCrossDeviceUrl('https://magic.veriff.me/v/eyJabc.def.ghi')?.vendor.id).toBe('veriff');
    expect(vendorCrossDeviceUrl('http://magic.veriff.me/v/eyJabc.def.ghi')).toBeNull();
    expect(vendorCrossDeviceUrl('https://veriff.me.evil.com/v/eyJabc.def.ghi')).toBeNull();
    expect(vendorCrossDeviceUrl('https://www.veriff.com/pricing')).toBeNull();
  });
});

describe('link curto assinado', () => {
  const key = 'k'.repeat(44);
  it('32 caracteres, confere, e qualquer alteração invalida', async () => {
    const id = newHandoffId();
    const token = await signHandoffToken(key, id);
    expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(await verifyHandoffToken(key, token)).toBe(id);
    const flipped = token.slice(0, 31) + (token[31] === 'A' ? 'B' : 'A');
    expect(await verifyHandoffToken(key, flipped)).toBeNull();
    expect(await verifyHandoffToken('outra-chave', token)).toBeNull();
    expect(await verifyHandoffToken(key, 'curto')).toBeNull();
  });
  it('hash do aparelho depende do id e da chave do aparelho', async () => {
    const a = newDeviceKey();
    expect(a).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(await deviceHash(key, 'id1', a)).not.toBe(await deviceHash(key, 'id2', a));
  });
});

const det = (over: Partial<KycDetection> = {}): KycDetection => ({
  detected: true, kind: 'document', vendor: null, vendorPhoneUrl: null,
  uploadSlots: [{ slot: 0, label: 'Frente', accept: 'image/*', side: 'front' }, { slot: 1, label: 'Verso', accept: 'image/*', side: 'back' }],
  liveCameraOnly: false, reasons: [], ...over,
});
const T0 = 1_800_000_000_000;
const mk = (d = det()) => newHandoffRecord({ id: 'AAAAAAAAAAAAAAAA', userId: LAERCIO, sessionId: '22222222-2222-4222-8222-222222222222', requestId: 'a'.repeat(16), detection: d, pageUrl: 'https://x.example.com/kyc?token=SECRET#f', lang: 'pt', now: T0 });

describe('estado da passagem', () => {
  it('URL da página sem query nem fragmento', () => {
    expect(mk().pageUrl).toBe('https://x.example.com/kyc');
    expect(safePageUrl('javascript:alert(1)')).toBeNull();
  });
  it('só um aparelho: o segundo recebe used_elsewhere', () => {
    const o = transitionHandoff(mk(), { type: 'open', deviceHash: 'A' }, T0 + 1);
    expect(o.ok && o.record.status).toBe('opened');
    const rec = o.ok ? o.record : mk();
    expect(transitionHandoff(rec, { type: 'open', deviceHash: 'A' }, T0 + 2).ok).toBe(true);
    expect(transitionHandoff(rec, { type: 'open', deviceHash: 'B' }, T0 + 2)).toEqual({ ok: false, error: 'used_elsewhere' });
    expect(transitionHandoff(rec, { type: 'upload', deviceHash: 'B', slot: 0 }, T0 + 2)).toEqual({ ok: false, error: 'used_elsewhere' });
  });
  it('expira em ~10 min e o navd recebe "expired"', () => {
    const r = withExpiry(mk(), T0 + KYC_LIMITS.linkTtlMs);
    expect(r.status).toBe('expired');
    expect(navdAnswerFor(r)).toBe('expired');
    expect(transitionHandoff(mk(), { type: 'open', deviceHash: 'A' }, T0 + KYC_LIMITS.linkTtlMs + 1)).toEqual({ ok: false, error: 'expired' });
  });
  it('etapa só com câmera ao vivo nunca aceita arquivo', () => {
    const live = mk(det({ uploadSlots: [], liveCameraOnly: true, kind: 'liveness' }));
    const o = transitionHandoff(live, { type: 'open', deviceHash: 'A' }, T0 + 1);
    expect(o.ok).toBe(true);
    expect(transitionHandoff(o.ok ? o.record : live, { type: 'upload', deviceHash: 'A', slot: 0 }, T0 + 2)).toEqual({ ok: false, error: 'bad_slot' });
  });
  it('campo que não existe na página é recusado', () => {
    const o = transitionHandoff(mk(), { type: 'open', deviceHash: 'A' }, T0 + 1);
    expect(transitionHandoff(o.ok ? o.record : mk(), { type: 'upload', deviceHash: 'A', slot: 7 }, T0 + 2)).toEqual({ ok: false, error: 'bad_slot' });
  });
  it('frente + verso colocados = todos os campos; "Terminei" responde "uploaded"', () => {
    let r = mk();
    const step = (ev: Parameters<typeof transitionHandoff>[1]) => {
      const t = transitionHandoff(r, ev, T0 + 5);
      if (!t.ok) throw new Error(t.error);
      r = t.record;
    };
    step({ type: 'open', deviceHash: 'A' });
    step({ type: 'applied', file: { name: 'frente.jpg', mime: 'image/jpeg', size: 10, slot: 0, side: 'front' } });
    expect(allSlotsFilled(r)).toBe(false);
    step({ type: 'applied', file: { name: 'verso.jpg', mime: 'image/jpeg', size: 10, slot: 1, side: 'back' } });
    expect(allSlotsFilled(r)).toBe(true);
    step({ type: 'phone_done', deviceHash: 'A' });
    expect(r.status).toBe('done');
    expect(navdAnswerFor(r)).toBe('uploaded');
  });
  it('cancelar responde "cancelled" e depois nada mais muda', () => {
    const c = transitionHandoff(mk(), { type: 'cancel', by: 'owner' }, T0 + 1);
    expect(c.ok && navdAnswerFor(c.record)).toBe('cancelled');
    expect(transitionHandoff(c.ok ? c.record : mk(), { type: 'open', deviceHash: 'A' }, T0 + 2)).toEqual({ ok: false, error: 'ended' });
  });
  it('visões não vazam hash do aparelho, usuário nem a URL de sessão do fornecedor ao dono', () => {
    const r = { ...mk(det({ vendorPhoneUrl: 'https://magic.veriff.me/v/eyJsecret.x.y', vendor: { id: 'veriff', name: 'Veriff' } })), deviceHash: 'HASH' };
    const owner = JSON.stringify(ownerView(r, T0));
    expect(owner).not.toContain('HASH');
    expect(owner).not.toContain('eyJsecret');
    expect(owner).toContain('"hasVendorLink":true');
    const phone = JSON.stringify(phoneView(r, T0));
    expect(phone).not.toContain('HASH');
    expect(phone).not.toContain(LAERCIO);
    expect(phone).not.toContain('22222222-2222');
    expect(phone).toContain('eyJsecret');
  });
});

describe('arquivo', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3]);
  it('aceita foto/PDF de verdade e recusa tipo trocado', () => {
    expect(validateKycFile({ name: 'Frente RG.JPG', mime: 'image/jpeg', bytes: jpeg })).toEqual({ ok: true, mime: 'image/jpeg', name: 'frente-rg.jpg' });
    expect(validateKycFile({ name: 'x.png', mime: 'image/png', bytes: jpeg })).toEqual({ ok: false, error: 'mismatch' });
    expect(validateKycFile({ name: 'x.exe', mime: 'application/x-msdownload', bytes: jpeg })).toEqual({ ok: false, error: 'type' });
    expect(validateKycFile({ name: 'x', mime: 'image/jpeg', bytes: new Uint8Array(0) })).toEqual({ ok: false, error: 'empty' });
    expect(validateKycFile({ name: 'x', mime: 'image/jpeg', bytes: new Uint8Array(KYC_LIMITS.maxFileBytes + 1) })).toEqual({ ok: false, error: 'too_large' });
  });
  it('nome seguro (igual ao do navd)', () => {
    expect(sanitizeFileName('../../etc/passwd', 'application/pdf')).toBe('etc-passwd.pdf');
    expect(sanitizeFileName('', 'image/png')).toBe('documento.png');
  });
});

describe('idioma', () => {
  it('pt-BR padrão; en/es; outros → inglês', () => {
    expect(kycLang()).toBe('pt');
    expect(kycLang(null, 'pt-BR')).toBe('pt');
    expect(kycLang('es-MX')).toBe('es');
    expect(kycLang('en-US')).toBe('en');
    expect(kycLang('fr-FR')).toBe('en');
  });
});
