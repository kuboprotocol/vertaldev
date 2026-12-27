// @vitest-environment node
// WEB_PUSH · notificação por push do vertal.dev (docs/PUSH-VERTAL-DEV.md).
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  b64urlDecode, b64urlEncode, buildPayload, DEFAULT_PUSH_SETTINGS, deriveVapid, encryptPayload, inboundMessage, kindEnabled,
  normalizeSettings, p256PublicFromPrivate, parseSubscription, plainText, resolveVapid, safePath, sendToSubscription,
  vapidAuthorization, vapidSigningKey, webPushAllowed, webPushFlagOn,
} from '../../../supabase/functions/_shared/webPush/core'
import { isDbFlagName } from '../../../supabase/functions/_shared/vertalFlags/core'
import { b64urlToBytes, deviceLabel } from './client'

const U = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const OTHER = '00000000-0000-4000-8000-000000000000'
const root = path.resolve(__dirname, '../../..')
const read = (f: string) => readFileSync(path.join(root, f), 'utf8')
const envOf = (vars: Record<string, string | undefined>) => (k: string) => vars[k]
const enc = new TextEncoder()

async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, n: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, n * 8))
}

/** Lado do aparelho (RFC 8291): decifra o que o servidor mandou. */
async function decrypt(body: Uint8Array<ArrayBuffer>, ua: CryptoKeyPair, auth: Uint8Array<ArrayBuffer>) {
  const salt = body.slice(0, 16)
  const idlen = body[20]
  const asPublic = body.slice(21, 21 + idlen)
  const cipher = body.slice(21 + idlen)
  const uaPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey))
  const asKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256))
  const ikm = await hkdf(auth, ecdh, new Uint8Array([...enc.encode('WebPush: info\0'), ...uaPublic, ...asPublic]), 32)
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12)
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt'])
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, cipher))
  expect(plain[plain.length - 1]).toBe(2)
  return new TextDecoder().decode(plain.slice(0, -1))
}

async function device() {
  const ua = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const auth = crypto.getRandomValues(new Uint8Array(16))
  const p256dh = b64urlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey)))
  return { ua, auth, sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh, auth: b64urlEncode(auth) } }
}

describe('flag (desligado por padrão)', () => {
  it('sem flag ninguém; com flag só quem está na lista; "*" = todos', () => {
    expect(webPushFlagOn(envOf({}))).toBe(false)
    expect(webPushAllowed(envOf({ VERTAL_WEB_PUSH_USER_IDS: U }), U)).toBe(false)
    expect(webPushAllowed(envOf({ VERTAL_WEB_PUSH: 'on' }), U)).toBe(false)
    expect(webPushAllowed(envOf({ VERTAL_WEB_PUSH: 'on', VERTAL_WEB_PUSH_USER_IDS: U }), U)).toBe(true)
    expect(webPushAllowed(envOf({ VERTAL_WEB_PUSH: 'on', VERTAL_WEB_PUSH_USER_IDS: U }), OTHER)).toBe(false)
    expect(webPushAllowed(envOf({ VERTAL_WEB_PUSH: 'on', VERTAL_WEB_PUSH_USER_IDS: '*' }), OTHER)).toBe(true)
    expect(webPushAllowed(envOf({ VERTAL_WEB_PUSH: 'off', VERTAL_WEB_PUSH_USER_IDS: '*' }), U)).toBe(false)
  })
  it('as duas flags podem ficar na tabela vertal_flags; as chaves VAPID nunca', () => {
    expect(isDbFlagName('VERTAL_WEB_PUSH')).toBe(true)
    expect(isDbFlagName('VERTAL_WEB_PUSH_USER_IDS')).toBe(true)
    expect(isDbFlagName('VERTAL_WEB_PUSH_VAPID_PRIVATE_KEY')).toBe(false)
    expect(isDbFlagName('VERTAL_WEB_PUSH_VAPID_PUBLIC_KEY')).toBe(false)
  })
})

describe('preferências', () => {
  it('padrão: tudo ligado, sem texto da mensagem na tela bloqueada', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_PUSH_SETTINGS)
    expect(DEFAULT_PUSH_SETTINGS.show_preview).toBe(false)
    const s = normalizeSettings({ messages: false, builds: 'sim', extra: true })
    expect(s.messages).toBe(false)
    expect(s.builds).toBe(true)
    expect(s).not.toHaveProperty('extra')
    expect(kindEnabled(s, 'messages')).toBe(false)
    expect(kindEnabled(s, 'reminders')).toBe(true)
  })
})

describe('assinatura do aparelho', () => {
  it('aceita a do navegador e recusa host desconhecido ou chave errada', async () => {
    const d = await device()
    const ok = parseSubscription({ endpoint: d.sub.endpoint, keys: { p256dh: d.sub.p256dh, auth: d.sub.auth } })
    expect(ok).toEqual({ endpoint: d.sub.endpoint, p256dh: d.sub.p256dh, auth: d.sub.auth })
    expect(parseSubscription({ endpoint: 'https://web.push.apple.com/x', keys: { p256dh: d.sub.p256dh, auth: d.sub.auth } })).not.toBeNull()
    expect(parseSubscription({ endpoint: 'https://evil.example.com/x', keys: { p256dh: d.sub.p256dh, auth: d.sub.auth } })).toBeNull()
    expect(parseSubscription({ endpoint: 'http://fcm.googleapis.com/x', keys: { p256dh: d.sub.p256dh, auth: d.sub.auth } })).toBeNull()
    expect(parseSubscription({ endpoint: d.sub.endpoint, keys: { p256dh: 'abc', auth: d.sub.auth } })).toBeNull()
    expect(parseSubscription(null)).toBeNull()
  })
})

describe('mensagem', () => {
  it('só caminhos internos', () => {
    expect(safePath('/dashboard')).toBe('/dashboard')
    expect(safePath('/profile#notificacoes')).toBe('/profile#notificacoes')
    expect(safePath('//evil.com')).toBe('/dashboard')
    expect(safePath('https://evil.com')).toBe('/dashboard')
    expect(safePath('javascript:alert(1)')).toBe('/dashboard')
    expect(safePath(undefined)).toBe('/dashboard')
  })
  it('tira Markdown, corta e exige título', () => {
    expect(plainText('**Oi** [link](https://x.y) `a`')).toBe('Oi link a')
    const p = buildPayload({ kind: 'chat_tasks', title: '🗓️ **Tarefa**', body: 'x'.repeat(500), url: '//evil' })!
    expect(p.title).toBe('🗓️ Tarefa')
    expect(p.body.length).toBeLessThanOrEqual(240)
    expect(p.url).toBe('/dashboard')
    expect(p.tag).toBe('vertal-chat_tasks')
    expect(buildPayload({ kind: 'reminders', title: '   ' })).toBeNull()
  })
  it('mensagem do WhatsApp: sem "mostrar texto", o texto do cliente não aparece', () => {
    const off = inboundMessage({ channel: 'whatsapp', displayName: 'Ana', contact: '+55 11 9999', text: 'meu CPF é 123', showPreview: false })
    expect(off.title).toBe('Nova mensagem no WhatsApp')
    expect(off.body).toContain('Ana')
    expect(off.body).not.toContain('CPF')
    expect(off.tag).toBe('msg:whatsapp:55119999')
    const on = inboundMessage({ channel: 'telegram', displayName: null, contact: '42', text: 'Oi, tudo bem?', showPreview: true })
    expect(on.title).toBe('Nova mensagem no Telegram')
    expect(on.body).toBe('um contato: Oi, tudo bem?')
  })
})

describe('chave VAPID sem chave nova (derivada da CONNECTOR_ENC_KEY)', () => {
  it('a chave pública calculada é a mesma do WebCrypto', async () => {
    for (let i = 0; i < 4; i++) {
      const k = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
      const jwk = await crypto.subtle.exportKey('jwk', k.privateKey)
      const raw = new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey))
      expect(b64urlEncode(p256PublicFromPrivate(b64urlDecode(jwk.d!)))).toBe(b64urlEncode(raw))
    }
  })
  it('mesma semente → mesma chave; outra semente → outra; assina e a pública confere', async () => {
    const seed = new Uint8Array(32).fill(7)
    const a = await deriveVapid(seed)
    const b = await deriveVapid(seed)
    const c = await deriveVapid(new Uint8Array(32).fill(8))
    expect(a).toEqual(b)
    expect(a.publicKey).not.toBe(c.publicKey)
    expect(a.source).toBe('derived')
    expect(b64urlDecode(a.publicKey).length).toBe(65)
    const key = await vapidSigningKey(a)
    const h = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', a.publicKey, key, 'mailto:contato@vertal.dev', 1_000)
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h)!
    expect(m[4]).toBe(a.publicKey)
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(m[2])))
    expect(claims).toEqual({ aud: 'https://fcm.googleapis.com', exp: 1_000 + 12 * 3600, sub: 'mailto:contato@vertal.dev' })
    const verifyKey = await crypto.subtle.importKey('raw', b64urlDecode(a.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verifyKey, b64urlDecode(m[3]), enc.encode(`${m[1]}.${m[2]}`))
    expect(ok).toBe(true)
  })
  it('chaves próprias, se existirem, valem primeiro; sem nada → null', async () => {
    const own = await resolveVapid(envOf({ VERTAL_WEB_PUSH_VAPID_PUBLIC_KEY: 'pub', VERTAL_WEB_PUSH_VAPID_PRIVATE_KEY: 'priv' }), new Uint8Array(32))
    expect(own).toEqual({ publicKey: 'pub', privateD: 'priv', source: 'secret' })
    expect(await resolveVapid(envOf({}), null)).toBeNull()
    expect(await resolveVapid(envOf({}), new Uint8Array(16))).toBeNull()
    expect((await resolveVapid(envOf({}), new Uint8Array(32).fill(1)))?.source).toBe('derived')
  })
})

describe('envio (RFC 8291 + 8292)', () => {
  it('o aparelho decifra o aviso', async () => {
    const d = await device()
    const body = await encryptPayload(d.sub, enc.encode('{"title":"Oi"}'))
    expect(await decrypt(body, d.ua, d.auth)).toBe('{"title":"Oi"}')
  })
  it('201 = enviado; 404/410 = aparelho saiu; 500 ou erro de rede = falhou', async () => {
    const d = await device()
    const v = await deriveVapid(new Uint8Array(32).fill(3))
    const vapid = { publicKey: v.publicKey, key: await vapidSigningKey(v), subject: 'mailto:a@b.c' }
    const f = (status: number) => vi.fn(async () => new Response(null, { status })) as unknown as typeof fetch
    const ok = f(201)
    expect(await sendToSubscription(d.sub, { title: 'x' }, vapid, ok)).toEqual({ outcome: 'sent', status: 201 })
    const call = (ok as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0]
    const headers = call[1].headers as Record<string, string>
    expect(call[0]).toBe(d.sub.endpoint)
    expect(headers['Content-Encoding']).toBe('aes128gcm')
    expect(headers.Authorization.startsWith('vapid t=')).toBe(true)
    expect(await decrypt(call[1].body as Uint8Array<ArrayBuffer>, d.ua, d.auth)).toBe('{"title":"x"}')
    expect((await sendToSubscription(d.sub, {}, vapid, f(410))).outcome).toBe('gone')
    expect((await sendToSubscription(d.sub, {}, vapid, f(404))).outcome).toBe('gone')
    expect((await sendToSubscription(d.sub, {}, vapid, f(500))).outcome).toBe('failed')
    const boom = vi.fn(async () => { throw new Error('net') }) as unknown as typeof fetch
    expect(await sendToSubscription(d.sub, {}, vapid, boom)).toEqual({ outcome: 'failed', status: 0 })
  })
})

describe('navegador', () => {
  it('chave base64url → bytes e nome do aparelho sem dado pessoal', () => {
    expect(Array.from(b64urlToBytes(b64urlEncode(new Uint8Array([1, 250, 3]))))).toEqual([1, 250, 3])
    const nav = (ua: string) => ({ userAgent: ua, platform: '', maxTouchPoints: 0 }) as unknown as Navigator
    expect(deviceLabel(nav('Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile'))).toBe('Chrome · Android')
    expect(deviceLabel(nav('Mozilla/5.0 (Windows NT 10.0) Edg/131'))).toBe('Edge · Windows')
    expect(deviceLabel(nav('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604'))).toBe('Safari · iPhone/iPad')
  })
})

describe('ligações no código (sem a flag nada muda)', () => {
  it('função nova declarada no config.toml com JWT', () => {
    expect(read('supabase/config.toml')).toMatch(/\[functions\.web-push\]\s*\n\s*verify_jwt = true/)
  })
  it('migração: tabelas novas com RLS, navegador só lê/apaga o que é dele', () => {
    const sql = read('supabase/migrations/20261227070000_web_push.sql')
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.web_push_subscriptions')
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.web_push_settings')
    expect(sql.match(/ENABLE ROW LEVEL SECURITY/g)?.length).toBe(2)
    expect(sql).toContain('USING (user_id = auth.uid())')
    expect(sql).not.toMatch(/GRANT (INSERT|UPDATE)[^;]*TO authenticated/)
    expect(sql).not.toMatch(/ALTER TABLE public\.(?!web_push_)/)
  })
  it('service worker do site carrega o push e só abre caminhos do vertal.dev', () => {
    expect(read('vite.config.ts')).toContain("importScripts: ['push-sw.js']")
    const sw = read('public/push-sw.js')
    expect(sw).toContain("addEventListener('push'")
    expect(sw).toContain("addEventListener('notificationclick'")
    expect(sw).toContain('self.location.origin')
    expect(sw).toMatch(/\^\\\/\(\?!\\\/\)/)
  })
  it('gatilhos: lembretes/tarefas, mensagens, pedido de horário e builds', () => {
    const sched = read('supabase/functions/vertal-chat-scheduler/engine.ts')
    expect(sched).toContain('import { notifyUser } from "../_shared/webPush/server.ts"')
    expect(sched).toContain('kind: "reminders"')
    // 3 de antes + aviso de conta Gmail vencida (pauseForReconnect) + notify_owner (Agendador com Gmail, PR #704).
    expect(sched.match(/kind: "chat_tasks"/g)?.length).toBe(5)
    expect(read('supabase/functions/whatsapp-negocio-webhook/index.ts')).toContain('if (fresh) await notifyInbound(admin, hook.user_id')
    expect(read('supabase/functions/telegram-negocio-webhook/index.ts')).toContain('if (fresh) await notifyInbound(admin, bot.user_id')
    expect(read('supabase/functions/_shared/negocioAutomacoes/server.ts')).toContain('title: "📅 Pedido de horário"')
    expect(read('supabase/functions/cloud-sessions/index.ts')).toContain('kind: "builds"')
  })
  it('notifyUser confere a flag antes de tudo e não grava o texto de mensagem de cliente', () => {
    const server = read('supabase/functions/_shared/webPush/server.ts')
    const fn = server.slice(server.indexOf('export async function notifyUser'))
    expect(fn.indexOf('webPushAllowed(flagEnv, userId)')).toBeLessThan(fn.indexOf('loadPushSettings'))
    expect(server).toContain('body: msg.kind === "messages" ? "" : payload.body')
  })
  it('tela só aparece com a flag do servidor', () => {
    const card = read('src/components/push/PushNotificationsCard.tsx')
    expect(card).toContain('if (!shown || !status?.publicKey) return null')
    expect(read('src/pages/ProfilePage.tsx')).toContain('<PushNotificationsCard />')
    expect(read('src/components/vertal-shell/ProfileSheet.tsx')).toContain('{pushOn ? <Row icon={Bell}')
  })
})
