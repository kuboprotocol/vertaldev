// Vertal Câmeras · lógica: flags, pareamento, medição/créditos, portões de LGPD, regras, marcas, servidor,
// ferramenta do chat, ponte Chat→Hub e detectores puros. Sem rede, sem câmera.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { camerasAllowed as serverAllowed, camerasConfig, camerasEnvFrom, DEFAULT_CAMERA_PRICES, MICRO } from '../../supabase/functions/_shared/vertalCameras/config'
import {
  checkViewerProof, confirmDigits, formatPairCode, generatePairCode, isPairExpired, isRoomSecret, newRoomSecret,
  normalizePairCode, PAIR_ALPHABET, PAIR_TTL_MS, PairGuard, pairChannel, parseApprove, parseHello, roomChannel, viewerProof,
} from '../../supabase/functions/_shared/vertalCameras/pairing'
import { callCredits, cleanUsage, debitKey, decideAfterTick, estimate, MAX_DEBITS_PER_TICK, owedMicro, planTick } from '../../supabase/functions/_shared/vertalCameras/metering'
import { CONSENT_VERSION, forbiddenRequest, gate, missingConsent, parseConsent, type SiteConsent } from '../../supabase/functions/_shared/vertalCameras/consent'
import { CAMERA_TEMPLATES, TEMPLATE_IDS } from '../../supabase/functions/_shared/vertalCameras/templates'
import { evaluateRules, inWindow, localClock, parseRuleText, validateRule, type CameraRule } from '../../supabase/functions/_shared/vertalCameras/rules'
import { BRAND_PRESETS, buildSourceUrl, maskSourceUrl } from '../../supabase/functions/_shared/vertalCameras/presets'
import { runCamerasRequest, type CamerasServerDeps } from '../../supabase/functions/_shared/vertalCameras/server'
import { CAMERAS_TOOL_PROMPT, parseCamerasAction, wantsCameras } from '../../supabase/functions/_shared/vertalCameras/chatTool'
import { sensesConfig } from '../../supabase/functions/_shared/vertalCodeAi/senses'
import { camerasAllowed, isCamerasEnabled, iceServers } from '@/lib/vertalCameras/flags'
import { memoryBus } from '@/lib/vertalCameras/signal'
import { hostPairing, joinPairing } from '@/lib/vertalCameras/pairFlow'
import { SessionMeter } from '@/lib/vertalCameras/meter'
import { emptyRegistry, findCamera, loadRegistry, saveRegistry, withAudit, type CamerasRegistry } from '@/lib/vertalCameras/registry'
import { requestHub, serveHub, type MakeChannel } from '@/lib/vertalCameras/hubBus'
import { runCameras } from '@/lib/vertalCameras/runCameras'
import { ConversationTracker, motionScore, PeopleTracker, countPeople } from '@/lib/vertalCameras/activity'
import { pickMime, tracksForMode, isExpired } from '@/lib/vertalCameras/recorder'

const LAERCIO = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const OTHER = '11111111-2222-4333-8444-555555555555'
const CAM = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

function memStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => { m.delete(k) },
    setItem: (k, v) => { m.set(k, String(v)) },
  }
}

function consentFor(template: SiteConsent['template'], extra: Partial<SiteConsent> = {}): SiteConsent {
  return {
    version: CONSENT_VERSION, template, confirmed: [...CAMERA_TEMPLATES[template].consent],
    audioAcknowledged: false, transcriptEmailAcknowledged: false, retentionDays: 7,
    confirmedBy: 'dono@loja.com', confirmedAt: '2026-12-05T12:00:00Z', ...extra,
  }
}

// ─── flags ─────────────────────────────────────────────────────────────────
describe('flags', () => {
  it('front: desligado sem a variável; lista vazia = só o Laércio; "*" = todos', () => {
    expect(isCamerasEnabled({})).toBe(false)
    expect(camerasAllowed(LAERCIO, {})).toBe(false)
    expect(camerasAllowed(LAERCIO, { VITE_VERTAL_CAMERAS: 'true' })).toBe(true)
    expect(camerasAllowed(OTHER, { VITE_VERTAL_CAMERAS: 'true' })).toBe(false)
    expect(camerasAllowed(OTHER, { VITE_VERTAL_CAMERAS: 'true', VITE_VERTAL_CAMERAS_USER_IDS: '*' })).toBe(true)
    expect(camerasAllowed(null, { VITE_VERTAL_CAMERAS: 'true', VITE_VERTAL_CAMERAS_USER_IDS: '*' })).toBe(false)
  })
  it('TURN opcional entra junto do STUN; JSON ruim é ignorado', () => {
    expect(iceServers({}).length).toBe(1)
    expect(iceServers({ VITE_VERTAL_CAMERAS_TURN: '[{"urls":"turn:x.example:3478","username":"u","credential":"c"}]' }).length).toBe(2)
    expect(iceServers({ VITE_VERTAL_CAMERAS_TURN: '{nope' }).length).toBe(1)
  })
  it('build de produção: ligado só para a conta do Laércio (lista vazia, nunca "*")', () => {
    const env = readFileSync('.env.production', 'utf8')
    expect(env).toMatch(/^VITE_VERTAL_CAMERAS=(true|false)$/m)
    expect(env).toMatch(/^VITE_VERTAL_CAMERAS_USER_IDS=$/m)
  })
  it('servidor: lê do VERTAL_GPU_CONFIG, desligado por padrão, cobrança desligada por padrão', () => {
    expect(camerasConfig({}).enabled).toBe(false)
    const cfg = camerasConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_CAMERAS_ENABLED: true, VERTAL_CAMERAS_PRICES: { describe: 5 } }) })
    expect(cfg.enabled).toBe(true)
    expect(cfg.charge).toBe(false)
    expect(cfg.prices.describe).toBe(5)
    expect(cfg.prices.record_video_per_min).toBe(DEFAULT_CAMERA_PRICES.record_video_per_min)
    expect(serverAllowed(cfg, LAERCIO)).toBe(true)
    expect(serverAllowed(cfg, OTHER)).toBe(false)
    expect(camerasEnvFrom({ VERTAL_CAMERAS_ENABLED: 'false', VERTAL_GPU_CONFIG: '{"VERTAL_CAMERAS_ENABLED":true}' }).VERTAL_CAMERAS_ENABLED).toBe('false')
    expect(camerasConfig({ VERTAL_CAMERAS_ENABLED: 'true', VERTAL_CAMERAS_USER_IDS: '*' }).allUsers).toBe(true)
    expect(camerasConfig({ VERTAL_CAMERAS_EMAIL_FROM: 'bad' }).emailFrom).toBe('Vertal <ola@vertalrun.com>')
  })
})

// ─── pareamento ──────────────────────────────────────────────────────────────
describe('pareamento', () => {
  it('código de 8 letras do alfabeto sem ambíguos; normaliza e formata', () => {
    for (let i = 0; i < 50; i++) {
      const c = generatePairCode()
      expect(c).toHaveLength(8)
      expect([...c].every((ch) => PAIR_ALPHABET.includes(ch))).toBe(true)
      expect(normalizePairCode(formatPairCode(c).toLowerCase())).toBe(c)
    }
    expect(normalizePairCode('ABCD-EFG0')).toBe('') // 0 não existe
    expect(normalizePairCode('abc')).toBe('')
  })
  it('expira em 10 minutos; canais e dígitos são determinísticos', async () => {
    expect(isPairExpired(0, PAIR_TTL_MS - 1)).toBe(false)
    expect(isPairExpired(0, PAIR_TTL_MS + 1)).toBe(true)
    expect(await pairChannel('ABCDEFGH')).toBe(await pairChannel('ABCDEFGH'))
    expect(await pairChannel('ABCDEFGH')).not.toBe(await pairChannel('ABCDEFGJ'))
    const d = await confirmDigits('ABCDEFGH', 'nonce12345')
    expect(d).toMatch(/^\d{4}$/)
    expect(await confirmDigits('ABCDEFGH', 'nonce12345')).toBe(d)
  })
  it('só quem tem a chave prova; prova de outra chave falha', async () => {
    const s = newRoomSecret()
    expect(isRoomSecret(s)).toBe(true)
    const p = await viewerProof(s, 'viewer1', 'n1')
    expect(await checkViewerProof(s, 'viewer1', 'n1', p)).toBe(true)
    expect(await checkViewerProof(s, 'viewer2', 'n1', p)).toBe(false)
    expect(await checkViewerProof(newRoomSecret(), 'viewer1', 'n1', p)).toBe(false)
    expect(await checkViewerProof(s, 'viewer1', 'n1', 'x')).toBe(false)
    expect((await roomChannel(s)).startsWith('vcam-room-')).toBe(true)
  })
  it('valida hello/approve e limita pedidos por código', () => {
    expect(parseHello({ t: 'hello', nonce: 'short' })).toBeNull()
    const h = parseHello({ t: 'hello', nonce: 'abcdefgh12', kind: 'device', name: '<b>Caixa</b>', cameras: [{ key: 'main', name: 'Caixa' }, { key: 'x', name: 'y' }] })
    expect(h?.cameras).toHaveLength(1) // aparelho = 1 câmera
    expect(h?.name.includes('<')).toBe(false)
    const b = parseHello({ t: 'hello', nonce: 'abcdefgh12', kind: 'bridge', name: 'Ponte', cameras: [{ key: 'c1', name: 'Portão', brand: 'intelbras' }, { key: 'c2', name: 'Garagem' }] })
    expect(b?.cameras).toHaveLength(2)
    expect(parseApprove({ t: 'approve', nonce: 'other', cameras: [] }, 'abcdefgh12')).toBeNull()
    expect(parseApprove({ t: 'approve', nonce: 'n', cameras: [{ key: 'main', cameraId: CAM, secret: 'curta' }] }, 'n')).toBeNull()
    const g = new PairGuard('ABCDEFGH', 0)
    expect(g.accept('a', 1)).toBe('ok')
    expect(g.accept('a', 1)).toBe('repeat')
    for (const n of ['b', 'c', 'd', 'e']) expect(g.accept(n, 1)).toBe('ok')
    expect(g.accept('f', 1)).toBe('too_many')
    expect(new PairGuard('X', 0).accept('a', PAIR_TTL_MS + 5)).toBe('expired')
  })
  it('fluxo completo: aparelho pede, dono confere os mesmos dígitos e aprova; recusa devolve null', async () => {
    const bus = memoryBus()
    const code = generatePairCode()
    const seen: string[] = []
    const approved: string[] = []
    const host = await hostPairing({
      code, createdAt: Date.now(), open: bus.open,
      decide: async (p) => { seen.push(p.digits); return { approve: true, audio: false } },
      onApproved: (cams) => approved.push(...cams.map((c) => c.cameraId)),
    })
    const j = await joinPairing({ code, open: bus.open, hello: { kind: 'device', name: 'Celular', cameras: [{ key: 'main', name: 'Celular' }] }, timeoutMs: 2_000 })
    const a = await j.result
    j.close()
    expect(a?.cameras[0].cameraId).toBe(approved[0])
    expect(isRoomSecret(a?.cameras[0].secret)).toBe(true)
    expect(a?.cameras[0].audio).toBe(false)
    expect(seen[0]).toBe(j.digits)
    host.close()

    const code2 = generatePairCode()
    const host2 = await hostPairing({ code: code2, createdAt: Date.now(), open: bus.open, decide: async () => ({ approve: false, audio: false }), onApproved: () => {} })
    const j2 = await joinPairing({ code: code2, open: bus.open, hello: { kind: 'device', name: 'TV', cameras: [{ key: 'main', name: 'TV' }] }, timeoutMs: 2_000 })
    expect(await j2.result).toBeNull()
    j2.close(); host2.close()
  })
})

// ─── medição ───────────────────────────────────────────────────────────────
describe('medição e créditos', () => {
  const p = { ...DEFAULT_CAMERA_PRICES }
  it('acumula frações e debita 1 crédito inteiro por vez, com chave por índice', () => {
    expect(owedMicro(p, { record_video: 10 })).toBe(Math.floor(10 * 0.05 * MICRO))
    const t1 = planTick(p, { record_video: 30 }, 0) // 1,5 crédito
    expect(t1.owedWhole).toBe(1)
    expect(t1.debitIndexes).toEqual([1])
    expect(t1.pendingMicro).toBe(500_000)
    const t2 = planTick(p, { record_video: 30 }, 1)
    expect(t2.debitIndexes).toEqual([])
    const t3 = planTick(p, { record_both: 100, map: 100 }, 0) // 6 + 5 = 11
    expect(t3.debitIndexes).toHaveLength(11)
    expect(planTick(p, { record_both: 10_000 }, 0).debitIndexes).toHaveLength(MAX_DEBITS_PER_TICK)
    expect(debitKey('s', 3)).toBe('vcam-s-c3')
  })
  it('limpa o uso vindo do cliente', () => {
    expect(cleanUsage({ record_video: -5, map: 'x', record_audio: 2, foo: 9 })).toEqual({ record_audio: 2 })
  })
  it('pedidos avulsos sobem para inteiro; transcrever tem mínimo de 1 minuto', () => {
    expect(callCredits(p, 'describe')).toBe(3)
    expect(callCredits(p, 'email')).toBe(1)
    expect(callCredits(p, 'transcribe', 0.2)).toBe(1)
    expect(callCredits(p, 'transcribe', 2.1)).toBe(3)
    expect(estimate(p, 'record_video').perHour).toBeCloseTo(3)
  })
  it('para com saldo baixo ou sem créditos', () => {
    expect(decideAfterTick(null, 2, false)).toEqual({ action: 'continue', lowBalance: false })
    expect(decideAfterTick(1, 2, false)).toEqual({ action: 'stop', reason: 'low_balance' })
    expect(decideAfterTick(5, 2, false)).toEqual({ action: 'continue', lowBalance: true })
    expect(decideAfterTick(100, 2, true)).toEqual({ action: 'stop', reason: 'insufficient_credits' })
  })
  it('SessionMeter manda o acumulado e para quando o servidor manda parar', async () => {
    let now = 0
    const sent: Array<Record<string, unknown>> = []
    let stopped = ''
    const m = new SessionMeter({
      call: async (_op, payload) => { sent.push(payload); return { ok: true, charging: true, chargedWhole: 1, owedCredits: 1.2, balance: 1, decision: { action: 'stop', reason: 'low_balance' } } },
      active: () => ({ record_video: 2 }),
      onStop: (r) => { stopped = r },
      now: () => now,
      sessionId: CAM,
    })
    now = 12 * 60_000
    await m.tick()
    expect((sent[0].usage as Record<string, number>).record_video).toBeCloseTo(24)
    expect(m.charged).toBe(1)
    expect(stopped).toBe('low_balance')
  })
})

// ─── LGPD ──────────────────────────────────────────────────────────────────
describe('portões de LGPD', () => {
  it('sem checklist nada grava; ver ao vivo só exige o aviso visível', () => {
    expect(gate(null, 'padaria', 'record_video').ok).toBe(false)
    expect(gate(null, 'padaria', 'view')).toEqual({ ok: false, code: 'consent_missing', missing: ['visible_notice'] })
    expect(gate({ ...consentFor('padaria'), confirmed: ['visible_notice'] }, 'padaria', 'view').ok).toBe(true)
    expect(gate(consentFor('padaria'), 'padaria', 'record_video').ok).toBe(true)
  })
  it('áudio desligado por padrão; e-mail de conversa exige a segunda confirmação', () => {
    const c = consentFor('restaurante')
    expect(gate(c, 'restaurante', 'record_audio')).toEqual({ ok: false, code: 'audio_not_acknowledged' })
    expect(gate(c, 'restaurante', 'transcribe').ok).toBe(false)
    const a = { ...c, audioAcknowledged: true }
    expect(gate(a, 'restaurante', 'record_both').ok).toBe(true)
    expect(gate(a, 'restaurante', 'email_transcript')).toEqual({ ok: false, code: 'transcript_email_not_acknowledged' })
    expect(gate({ ...a, transcriptEmailAcknowledged: true }, 'restaurante', 'email_transcript').ok).toBe(true)
  })
  it('Cidade exige a confirmação de autoridade pública; checklist de outro modelo não vale', () => {
    expect(missingConsent(consentFor('padaria'), 'cidade').length).toBeGreaterThan(0)
    const city = { ...consentFor('cidade'), confirmed: CAMERA_TEMPLATES.cidade.consent.filter((x) => x !== 'public_authority') }
    expect(gate(city, 'cidade', 'map')).toEqual({ ok: false, code: 'consent_missing', missing: ['public_authority'] })
    expect(CAMERA_TEMPLATES.cidade.legalNote?.pt).toMatch(/autoridade pública/)
  })
  it('parseConsent só aceita itens do modelo e não deixa e-mail de conversa sem áudio', () => {
    const c = parseConsent({ version: 1, template: 'residencia', confirmed: ['visible_notice', 'hack'], transcriptEmailAcknowledged: true })
    expect(c?.confirmed).toEqual(['visible_notice'])
    expect(c?.transcriptEmailAcknowledged).toBe(false)
    expect(parseConsent({ template: 'nope' })).toBeNull()
    expect(parseConsent({ template: '__proto__' })).toBeNull()
  })
  it('recusa reconhecimento facial / identificar pessoas', () => {
    expect(forbiddenRequest('faça reconhecimento facial de quem entrar')).toBe(true)
    expect(forbiddenRequest('identifique a pessoa de camisa azul')).toBe(true)
    expect(forbiddenRequest('identify people at the door')).toBe(true)
    expect(forbiddenRequest('conte quantas pessoas entraram')).toBe(false)
  })
  it('todos os modelos pedem aviso visível e nenhum liga áudio', () => {
    for (const id of TEMPLATE_IDS) {
      expect(CAMERA_TEMPLATES[id].consent).toContain('visible_notice')
      expect(CAMERA_TEMPLATES[id].consent).toContain('no_private_areas')
    }
    expect(CAMERA_TEMPLATES.restaurante.opens).toBe('vigia-mesas')
  })
})

// ─── regras ────────────────────────────────────────────────────────────────
describe('regras', () => {
  const tz = 'America/Sao_Paulo'
  // 2026-12-05 23:30 em São Paulo (UTC-3) = 02:30 UTC do dia 6.
  const late = Date.UTC(2026, 11, 6, 2, 30)
  const noon = Date.UTC(2026, 11, 5, 15, 0)
  it('relógio local e janela que vira a meia-noite', () => {
    expect(localClock(late, tz).minutes).toBe(23 * 60 + 30)
    expect(inWindow(23 * 60, { from: '22:00', to: '05:00' })).toBe(true)
    expect(inWindow(4 * 60, { from: '22:00', to: '05:00' })).toBe(true)
    expect(inWindow(12 * 60, { from: '22:00', to: '05:00' })).toBe(false)
  })
  it('entende os pedidos do Laércio em texto livre', () => {
    expect(parseRuleText('toda conversa → e-mail para dono@loja.com')).toEqual({
      name: 'toda conversa → e-mail para dono@loja.com', when: { event: 'conversation_end' }, then: { action: 'email', to: ['dono@loja.com'] },
    })
    expect(parseRuleText('avisar quando alguém entrar depois das 22h')).toMatchObject({ when: { event: 'person_enter', window: { from: '22:00', to: '06:00' } }, then: { action: 'alert' } })
    expect(parseRuleText('alert when someone enters between 10pm and 5am')).toMatchObject({ when: { window: { from: '22:00', to: '05:00' } } })
    expect(parseRuleText('avise quando tiver mais de 5 pessoas no balcão')).toMatchObject({ when: { event: 'people_over', threshold: 5 } })
    expect(parseRuleText('mandar resumo de hora em hora para a@b.com')).toMatchObject({ when: { event: 'hourly_summary' }, then: { action: 'email', to: ['a@b.com'] } })
    expect(parseRuleText('reconhecimento facial de clientes')).toEqual({ error: 'face_id_not_supported' })
    expect(parseRuleText('bom dia')).toBeNull()
  })
  it('valida contra o checklist: conversa por e-mail exige áudio + segunda confirmação', () => {
    const draft = parseRuleText('toda conversa → e-mail para dono@loja.com')
    expect(validateRule(draft, consentFor('padaria'), 'padaria')).toEqual({ ok: false, error: 'audio_not_acknowledged' })
    const full = consentFor('padaria', { audioAcknowledged: true, transcriptEmailAcknowledged: true })
    const ok = validateRule(draft, full, 'padaria')
    expect(ok.ok).toBe(true)
    expect(validateRule({ when: { event: 'person_enter' }, then: { action: 'email', to: ['x'] } }, full, 'padaria')).toEqual({ ok: false, error: 'invalid_email' })
    expect(validateRule({ when: { event: 'person_enter' }, then: { action: 'email', to: ['a@a.com', 'b@b.com', 'c@c.com', 'd@d.com'] } }, full, 'padaria')).toEqual({ ok: false, error: 'too_many_recipients' })
    expect(validateRule({ when: { event: 'person_enter', window: { from: '25:00', to: '01:00' } }, then: { action: 'alert' } }, full, 'padaria')).toEqual({ ok: false, error: 'invalid_window' })
  })
  it('dispara na janela, respeita câmera, limite de pessoas e intervalo', () => {
    const rule: CameraRule = { id: 'r1', name: 'noite', enabled: true, cameraIds: ['*'], when: { event: 'person_enter', window: { from: '22:00', to: '05:00' } }, then: { action: 'alert' }, cooldownMin: 10 }
    expect(evaluateRules([rule], { type: 'person_enter', cameraId: CAM, at: late }, {}, tz)).toHaveLength(1)
    expect(evaluateRules([rule], { type: 'person_enter', cameraId: CAM, at: noon }, {}, tz)).toHaveLength(0)
    expect(evaluateRules([rule], { type: 'person_enter', cameraId: CAM, at: late }, { r1: late - 60_000 }, tz)).toHaveLength(0)
    expect(evaluateRules([{ ...rule, cameraIds: ['other'] }], { type: 'person_enter', cameraId: CAM, at: late }, {}, tz)).toHaveLength(0)
    const crowd: CameraRule = { ...rule, id: 'r2', when: { event: 'people_over', threshold: 5 } }
    expect(evaluateRules([crowd], { type: 'people_over', cameraId: CAM, at: noon, count: 5 }, {}, tz)).toHaveLength(0)
    expect(evaluateRules([crowd], { type: 'people_over', cameraId: CAM, at: noon, count: 6 }, {}, tz)).toHaveLength(1)
    expect(evaluateRules([{ ...rule, enabled: false }], { type: 'person_enter', cameraId: CAM, at: late }, {}, tz)).toHaveLength(0)
  })
})

// ─── marcas ────────────────────────────────────────────────────────────────
describe('marcas de câmeras de segurança', () => {
  it('monta URLs RTSP com senha codificada e esconde a senha', () => {
    const i = buildSourceUrl('intelbras', { ip: '192.168.0.20', user: 'admin', pass: 'p@ss:1', channel: 3, stream: 1 })
    expect(i).toEqual({ ok: true, url: 'rtsp://admin:p%40ss%3A1@192.168.0.20:554/cam/realmonitor?channel=3&subtype=1', masked: 'rtsp://admin:••••@192.168.0.20:554/cam/realmonitor?channel=3&subtype=1' })
    const h = buildSourceUrl('hikvision', { ip: '10.0.0.5', pass: 'x', channel: 1, stream: 0 })
    expect(h.ok && h.url).toBe('rtsp://admin:x@10.0.0.5:554/Streaming/Channels/101')
    const t = buildSourceUrl('tapo', { ip: '10.0.0.6', user: 'cam', pass: 'y', stream: 1 })
    expect(t.ok && t.url).toBe('rtsp://cam:y@10.0.0.6:554/stream2')
    expect(buildSourceUrl('onvif', { ip: '10.0.0.7', pass: 'z' }).ok).toBe(true)
    expect(buildSourceUrl('rtsp', { url: 'http://x' })).toEqual({ ok: false, error: 'invalid_url' })
    expect(buildSourceUrl('intelbras', { ip: 'evil host', pass: '' })).toEqual({ ok: false, error: 'invalid_ip' })
    expect(maskSourceUrl('rtsp://u:segredo@h/x')).toBe('rtsp://u:••••@h/x')
  })
  it('a Ponte deriva canais, dígitos e provas igual ao app', async () => {
    const b = await import('../../tools/vertal-camera-bridge/src/crypto.mjs')
    const secret = newRoomSecret()
    expect(b.pairChannel('ABCDEFGH')).toBe(await pairChannel('ABCDEFGH'))
    expect(b.roomChannel(secret)).toBe(await roomChannel(secret))
    expect(b.confirmDigits('ABCDEFGH', 'nonce123')).toBe(await confirmDigits('ABCDEFGH', 'nonce123'))
    expect(b.checkViewerProof(secret, 'v1', 'n1', await viewerProof(secret, 'v1', 'n1'))).toBe(true)
    expect(b.normalizePairCode('abcd-efgh')).toBe(normalizePairCode('abcd-efgh'))
  })
  it('a Ponte usa a mesma lista de marcas (presets.json)', () => {
    const json = JSON.parse(readFileSync('tools/vertal-camera-bridge/presets.json', 'utf8')) as Record<string, { template: string; defaultPort: number }>
    for (const [id, p] of Object.entries(BRAND_PRESETS)) {
      expect(json[id]?.template).toBe(p.template)
      expect(json[id]?.defaultPort).toBe(p.defaultPort)
    }
  })
})

// ─── servidor ──────────────────────────────────────────────────────────────
describe('servidor (creative-router {tool:"cameras"})', () => {
  function deps(env: Record<string, string>, over: Partial<CamerasServerDeps> = {}) {
    const debits: string[] = []
    const emails: string[][] = []
    let balance = 10
    const d: CamerasServerDeps = {
      cfg: camerasConfig(env),
      senses: sensesConfig({}),
      sensesDeps: { fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) },
      debit: async (_u, amount, key) => {
        if (debits.includes(key)) return { ok: true, balance, insufficient: false, replayed: true }
        if (balance < amount) return { ok: false, balance: 0, insufficient: true }
        debits.push(key); balance -= amount
        return { ok: true, balance, insufficient: false }
      },
      balance: async () => balance,
      sendEmail: async (m) => { emails.push(m.to); return { ok: true, id: 'e1' } },
      rateLimit: async () => true,
      audit: async () => false,
      ...over,
    }
    return { d, debits, emails, setBalance: (b: number) => { balance = b } }
  }
  const ON = { VERTAL_CAMERAS_ENABLED: 'true' }
  it('desligado ou fora da lista → 404', async () => {
    expect((await runCamerasRequest(deps({}).d, LAERCIO, { op: 'status' })).status).toBe(404)
    expect((await runCamerasRequest(deps(ON).d, OTHER, { op: 'status' })).status).toBe(404)
    expect((await runCamerasRequest(deps(ON).d, LAERCIO, { op: 'status' })).body.charge).toBe(false)
  })
  it('cobrança desligada: só estimativa, nada debitado', async () => {
    const x = deps(ON)
    const r = await runCamerasRequest(x.d, LAERCIO, { op: 'meter', sessionId: CAM, usage: { record_video: 60 }, charged: 0 })
    expect(r.body).toMatchObject({ ok: true, charging: false, owedCredits: 3, wouldDebit: 3 })
    expect(x.debits).toHaveLength(0)
  })
  it('cobrança ligada: debita aos poucos, repetir não cobra de novo, sem saldo para', async () => {
    const x = deps({ ...ON, VERTAL_CAMERAS_CHARGE: 'true' })
    const r1 = await runCamerasRequest(x.d, LAERCIO, { op: 'meter', sessionId: CAM, usage: { record_video: 60 }, charged: 0 })
    expect(r1.body).toMatchObject({ charging: true, chargedWhole: 3, balance: 7 })
    const again = await runCamerasRequest(x.d, LAERCIO, { op: 'meter', sessionId: CAM, usage: { record_video: 60 }, charged: 0 })
    expect(again.body.balance).toBe(7)
    expect(x.debits).toEqual([`vcam-${CAM}-c1`, `vcam-${CAM}-c2`, `vcam-${CAM}-c3`])
    const r2 = await runCamerasRequest(x.d, LAERCIO, { op: 'meter', sessionId: CAM, usage: { record_video: 1000 }, charged: 3 })
    expect((r2.body.decision as { action: string }).action).toBe('stop')
  })
  it('descrever/transcrever/e-mail sem checklist → 412; e-mail de conversa sem confirmação → 412', async () => {
    const x = deps(ON)
    expect((await runCamerasRequest(x.d, LAERCIO, { op: 'describe', requestId: CAM, image: 'data:image/jpeg;base64,AAAA' })).status).toBe(412)
    const consent = consentFor('padaria')
    expect((await runCamerasRequest(x.d, LAERCIO, { op: 'transcribe', requestId: CAM, audio: 'data:audio/wav;base64,AAAA', consent })).body.error).toBe('audio_not_acknowledged')
    expect((await runCamerasRequest(x.d, LAERCIO, { op: 'email', kind: 'transcript', requestId: CAM, to: ['a@b.com'], text: 'oi', consent: { ...consent, audioAcknowledged: true } })).body.error).toBe('transcript_email_not_acknowledged')
  })
  it('descrever sem visão configurada → 503 sem cobrar', async () => {
    const x = deps({ ...ON, VERTAL_CAMERAS_CHARGE: 'true' })
    const r = await runCamerasRequest(x.d, LAERCIO, { op: 'describe', requestId: CAM, image: 'data:image/jpeg;base64,AAAA', consent: consentFor('padaria') })
    expect(r.status).toBe(503)
    expect(x.debits).toHaveLength(0)
  })
  it('e-mail de resumo: até 3 destinatários, envia pelo remetente da Vertal, limite diário', async () => {
    const x = deps(ON)
    const consent = consentFor('padaria')
    const ok = await runCamerasRequest(x.d, LAERCIO, { op: 'email', requestId: CAM, to: ['a@b.com'], subject: 'x', text: 'Resumo', consent })
    expect(ok.body.ok).toBe(true)
    expect(x.emails).toEqual([['a@b.com']])
    expect((await runCamerasRequest(x.d, LAERCIO, { op: 'email', requestId: CAM, to: ['a@b.com', 'b@b.com', 'c@b.com', 'd@b.com'], text: 'x', consent })).body.error).toBe('invalid_recipients')
    const capped = deps(ON, { rateLimit: async (_u, bucket) => bucket !== 'vcam_email_day' })
    expect((await runCamerasRequest(capped.d, LAERCIO, { op: 'email', requestId: CAM, to: ['a@b.com'], text: 'x', consent })).body.error).toBe('email_daily_cap')
  })
  it('registro: sem a tabela proposta, responde sem quebrar', async () => {
    const r = await runCamerasRequest(deps(ON).d, LAERCIO, { op: 'audit', entries: [{ action: 'view', cameraId: CAM }, { action: 'hack' }] })
    expect(r.body).toMatchObject({ ok: true, stored: 0, serverAudit: false })
  })
})

// ─── ferramenta do chat ────────────────────────────────────────────────────
describe('ferramenta "cameras" do Vertal Chat', () => {
  it('só entra quando a conversa fala de câmera/gravar', () => {
    expect(wantsCameras(['grave tudo da entrada'])).toBe(true)
    expect(wantsCameras(['quero ligar a câmera do caixa'])).toBe(true)
    expect(wantsCameras(['record the front door'])).toBe(true)
    expect(wantsCameras(['faça um site de padaria'])).toBe(false)
    expect(CAMERAS_TOOL_PROMPT).toMatch(/"tool":"cameras"/)
  })
  it('valida as ações do modelo', () => {
    expect(parseCamerasAction({ op: 'record_start' })).toEqual({ tool: 'cameras', op: 'record_start', mode: 'video' })
    expect(parseCamerasAction({ op: 'record_start', mode: 'both', minutes: 30, camera: 'Caixa' })).toEqual({ tool: 'cameras', op: 'record_start', mode: 'both', minutes: 30, camera: 'Caixa' })
    expect(parseCamerasAction({ op: 'rule_add' })).toBeNull()
    expect(parseCamerasAction({ op: 'rule_remove', ruleId: 'x' })).toBeNull()
    expect(parseCamerasAction({ op: 'delete_everything' })).toBeNull()
  })
})

// ─── cadastro, ponte Chat→Hub e execução no navegador ──────────────────────
function pairedChannels(): MakeChannel {
  const rooms = new Map<string, Set<{ onmessage: ((e: MessageEvent) => void) | null }>>()
  return (name) => {
    const self: { onmessage: ((e: MessageEvent) => void) | null; postMessage: (d: unknown) => void; close: () => void } = {
      onmessage: null,
      postMessage: (data) => { for (const p of rooms.get(name) ?? []) if (p !== self) queueMicrotask(() => p.onmessage?.({ data } as MessageEvent)) },
      close: () => { rooms.get(name)?.delete(self) },
    }
    if (!rooms.has(name)) rooms.set(name, new Set())
    rooms.get(name)!.add(self)
    return self
  }
}

describe('cadastro e chat → Hub', () => {
  it('guarda por conta, acha câmera pelo nome sem acento e limita o registro', () => {
    const st = memStorage()
    const reg: CamerasRegistry = { ...emptyRegistry(), cameras: [{ id: CAM, name: 'Salão Principal', kind: 'device', sourceKey: 'main', secret: newRoomSecret(), audio: false, addedAt: '' }] }
    saveRegistry(LAERCIO, withAudit(reg, { action: 'pair' }), st)
    const back = loadRegistry(LAERCIO, st)
    expect(back.audit).toHaveLength(1)
    expect(findCamera(back, 'salao')?.id).toBe(CAM)
    expect(findCamera(back, 'cozinha')).toBeNull()
    expect(loadRegistry(OTHER, st).cameras).toHaveLength(0)
  })
  it('pedido chega ao Hub aberto e volta; Hub fechado → hub_closed', async () => {
    const make = pairedChannels()
    const stop = serveHub(LAERCIO, async (req) => ({ id: req.id, ok: true, result: { summary: `ok:${req.cmd}` } }), make)
    const r = await requestHub(LAERCIO, 'status', {}, { make })
    expect(r).toMatchObject({ ok: true, result: { summary: 'ok:status' } })
    stop()
    const closed = await requestHub(LAERCIO, 'status', {}, { make, timeoutMs: 3_000 })
    expect(closed).toMatchObject({ ok: false, error: 'hub_closed' })
  })
  it('runCameras: lista, recusa regra sem checklist (abre o painel), cria regra com checklist', async () => {
    const st = memStorage()
    let opened = 0
    const ctx = { userId: LAERCIO, storage: st, make: pairedChannels(), openHub: () => { opened++ } }
    expect((await runCameras({ tool: 'cameras', op: 'list' }, ctx)).result.summary).toMatch(/Nenhuma câmera/)
    const denied = await runCameras({ tool: 'cameras', op: 'rule_add', text: 'avisar quando alguém entrar depois das 22h' }, ctx)
    expect(denied.result.ok).toBe(false)
    expect(opened).toBe(1)
    saveRegistry(LAERCIO, { ...emptyRegistry(), template: 'padaria', consent: consentFor('padaria') }, st)
    const ok = await runCameras({ tool: 'cameras', op: 'rule_add', text: 'avisar quando alguém entrar depois das 22h' }, ctx)
    expect(ok.result.ok).toBe(true)
    expect(loadRegistry(LAERCIO, st).rules).toHaveLength(1)
    const face = await runCameras({ tool: 'cameras', op: 'describe', text: 'reconheça o rosto de quem está no caixa' }, ctx)
    expect(face.result.ok).toBe(false)
  })
})

// ─── detectores puros ──────────────────────────────────────────────────────
describe('mapear (puro)', () => {
  it('pessoa entrou só depois de 2 leituras seguidas', () => {
    const t = new PeopleTracker()
    expect(t.feed(1).enter).toBe(false)
    expect(t.feed(1).enter).toBe(true)
    expect(t.feed(2).enter).toBe(false)
    t.feed(0)
    t.feed(1)
    expect(t.feed(1).enter).toBe(true)
    expect(countPeople([{ label: 'person', score: 0.9 }, { label: 'cup', score: 0.9 }, { label: 'person', score: 0.2 }])).toBe(1)
  })
  it('conversa termina após o silêncio e ignora barulho curto', () => {
    const c = new ConversationTracker({ gapMs: 20_000, minMs: 5_000 })
    expect(c.feed(0.1, 1_000).started).toBe(true)
    for (let t = 1_250; t <= 11_000; t += 250) c.feed(0.1, t)
    expect(c.feed(0, 25_000).ended).toBeUndefined()
    expect(c.feed(0, 31_500).ended?.durationSec).toBe(31)
    const short = new ConversationTracker({ gapMs: 1_000, minMs: 5_000 })
    short.feed(0.1, 0)
    short.feed(0.1, 500)
    expect(short.feed(0, 3_000).ended).toBeUndefined()
  })
  it('movimento = fração de pixels que mudaram', () => {
    const a = new Uint8ClampedArray([0, 0, 0, 0])
    const b = new Uint8ClampedArray([0, 100, 0, 100])
    expect(motionScore(null, a)).toBe(0)
    expect(motionScore(a, b)).toBe(0.5)
  })
  it('gravação: trilhas pelo modo, formato suportado e prazo de guarda', () => {
    const v = { kind: 'video' } as MediaStreamTrack
    const au = { kind: 'audio' } as MediaStreamTrack
    const s = { getVideoTracks: () => [v], getAudioTracks: () => [au] } as unknown as MediaStream
    expect(tracksForMode(s, 'video')).toEqual([v])
    expect(tracksForMode(s, 'audio')).toEqual([au])
    expect(tracksForMode(s, 'both')).toEqual([v, au])
    expect(pickMime('audio', (m) => m === 'audio/mp4')).toBe('audio/mp4')
    expect(pickMime('video', () => false)).toBe('')
    expect(isExpired({ endedAt: 0 }, 7, 8 * 86_400_000)).toBe(true)
    expect(isExpired({ endedAt: 0 }, 7, 6 * 86_400_000)).toBe(false)
  })
})
