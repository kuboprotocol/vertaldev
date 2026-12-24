// @vitest-environment node
// WHATSAPP_NEGOCIO: o Vertal Chat recebe e responde no WhatsApp Business do próprio cliente (API oficial da Meta).
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { WHATSAPP_NEGOCIO_FLAGGED, WHATSAPP_NEGOCIO_LINE, whatsappNegocioAllow } from '../../../scripts/vertal-code-ai/engine-guard.mjs'
import {
  deriveVerifyToken, negocioReadinessLine, newHookId, onlyPhone, tokenStateOf, validateHookInput, wantsWhatsApp,
  WHATSAPP_ALWAYS_RULE, webhookUrl, whatsappNegocioAllowed, whatsappNegocioFlagOn,
} from '../../../supabase/functions/_shared/whatsappNegocio/core'
import { parseWhatsAppWebhook } from '../../../supabase/functions/_shared/virtualChat/whatsapp'

const U = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const OTHER = '11111111-2222-3333-4444-555555555555'
const env = (vars: Record<string, string>) => (k: string) => vars[k]
const root = path.resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(path.join(root, p), 'utf8')

function waBody(phoneId: string, from = '5511988887777', id = 'wamid.A1') {
  return {
    object: 'whatsapp_business_account',
    entry: [{
      id: 'WABA',
      changes: [{
        field: 'messages',
        value: {
          messaging_product: 'whatsapp',
          metadata: { display_phone_number: '551130000000', phone_number_id: phoneId },
          contacts: [{ wa_id: from, profile: { name: 'Cliente' } }],
          messages: [{ from, id, timestamp: '1766550000', type: 'text', text: { body: 'qual o preço?' } }],
        },
      }],
    }],
  }
}

describe('flag (desligada por padrão)', () => {
  it('sem variáveis: ninguém', () => {
    expect(whatsappNegocioFlagOn(env({}))).toBe(false)
    expect(whatsappNegocioAllowed(env({}), U)).toBe(false)
  })
  it('flag ligada sem lista: ninguém (falha fechada)', () => {
    expect(whatsappNegocioAllowed(env({ VERTAL_WHATSAPP_NEGOCIO: 'on' }), U)).toBe(false)
  })
  it('lista com a conta ou "*"', () => {
    const e = env({ VERTAL_WHATSAPP_NEGOCIO: 'on', VERTAL_WHATSAPP_NEGOCIO_USER_IDS: U })
    expect(whatsappNegocioAllowed(e, U)).toBe(true)
    expect(whatsappNegocioAllowed(e, OTHER)).toBe(false)
    expect(whatsappNegocioAllowed(env({ VERTAL_WHATSAPP_NEGOCIO: 'true', VERTAL_WHATSAPP_NEGOCIO_USER_IDS: '*' }), OTHER)).toBe(true)
  })
  it('lista sem a flag não liga', () => {
    expect(whatsappNegocioAllowed(env({ VERTAL_WHATSAPP_NEGOCIO_USER_IDS: '*' }), U)).toBe(false)
  })
})

describe('webhook por cliente', () => {
  it('hook_id: 32 hex aleatórios', () => {
    const a = newHookId(); const b = newHookId()
    expect(a).toMatch(/^[a-f0-9]{32}$/)
    expect(a).not.toBe(b)
  })
  it('token de verificação: estável, depende da chave e do hook', async () => {
    const h = 'a'.repeat(32)
    const t1 = await deriveVerifyToken(h, 'chave-1')
    expect(t1).toMatch(/^vertal_[a-f0-9]{32}$/)
    expect(await deriveVerifyToken(h, 'chave-1')).toBe(t1)
    expect(await deriveVerifyToken(h, 'chave-2')).not.toBe(t1)
    expect(await deriveVerifyToken('b'.repeat(32), 'chave-1')).not.toBe(t1)
    await expect(deriveVerifyToken('curto', 'chave-1')).rejects.toThrow()
    await expect(deriveVerifyToken(h, '')).rejects.toThrow()
  })
  it('endereço do webhook', () => {
    expect(webhookUrl('https://x.supabase.co/', 'f'.repeat(32))).toBe(`https://x.supabase.co/functions/v1/whatsapp-negocio-webhook?h=${'f'.repeat(32)}`)
  })
  it('valida o número e o App Secret', () => {
    expect(validateHookInput({ phoneNumberId: ' 123456789012345 ', appSecret: 'a1'.repeat(16) }))
      .toEqual({ ok: true, value: { phoneNumberId: '123456789012345', appSecret: 'a1'.repeat(16) } })
    expect(validateHookInput({ phoneNumberId: '+55 11', appSecret: 'x' })).toEqual({ ok: false, errors: ['phone_number_id', 'app_secret'] })
    expect(validateHookInput(null)).toEqual({ ok: false, errors: ['phone_number_id', 'app_secret'] })
  })
  it('só as mensagens do número do cliente entram na caixa dele', () => {
    const mine = parseWhatsAppWebhook(onlyPhone(waBody('1001'), '1001'))
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ channel: 'whatsapp', externalUserId: '5511988887777', text: 'qual o preço?', displayName: 'Cliente' })
    expect(parseWhatsAppWebhook(onlyPhone(waBody('2002'), '1001'))).toEqual([])
    expect(parseWhatsAppWebhook(onlyPhone({ nada: true }, '1001'))).toEqual([])
  })
})

describe('regra do Vertal Chat', () => {
  it('entra só quando a conversa fala de WhatsApp', () => {
    expect(wantsWhatsApp(['manda pelo WhatsApp pro cliente'])).toBe(true)
    expect(wantsWhatsApp(['responde no zap'])).toBe(true)
    expect(wantsWhatsApp(['entra no whatsapp business pelo navegador'])).toBe(true)
    expect(wantsWhatsApp(['faz um logo azul'])).toBe(false)
  })
  it('estado do token pelo motor', () => {
    expect(tokenStateOf([])).toBe('missing')
    expect(tokenStateOf([{ app_key: 'whatsapp-cloud', status: 'pending' }])).toBe('pending')
    expect(tokenStateOf([{ app_key: 'whatsapp-cloud', status: 'connected' }, { app_key: 'x', status: 'connected' }])).toBe('connected')
    expect(tokenStateOf([{ app_key: 'whatsapp', status: 'connected' }])).toBe('missing')
  })
  it('sempre proíbe WhatsApp Web por script e diz o que falta', () => {
    const missing = negocioReadinessLine({ allowed: true, token: 'missing', receiving: false, lastEventAt: null })
    expect(missing).toContain(WHATSAPP_ALWAYS_RULE)
    expect(missing).toMatch(/Nunca abra nem automatize o WhatsApp Web/)
    expect(missing).toMatch(/Conectores → WhatsApp/)
    expect(missing).not.toMatch(/sendText/)
  })
  it('token conectado: envio pronto (texto em 24 h, template fora) e falta o webhook', () => {
    const line = negocioReadinessLine({ allowed: true, token: 'connected', receiving: false, lastEventAt: null })
    expect(line).toMatch(/sendText/)
    expect(line).toMatch(/sendTemplate/)
    expect(line).toMatch(/listTemplates/)
    expect(line).toMatch(/Receber mensagens no Vertal Chat/)
  })
  it('recebendo: usa channel_inbox e channel_send', () => {
    const line = negocioReadinessLine({ allowed: true, token: 'connected', receiving: true, lastEventAt: null })
    expect(line).toMatch(/channel_inbox/)
    expect(line).toMatch(/channel_send/)
    expect(line).not.toMatch(/falta ligar o webhook/)
  })
})

describe('servidor', () => {
  it('webhook do cliente: assina, filtra pelo número e não responde sozinho', () => {
    const src = read('supabase/functions/whatsapp-negocio-webhook/index.ts')
    expect(src).toMatch(/verifyWhatsAppSignature/)
    expect(src).toMatch(/onlyPhone\(body, hook\.phone_number_id\)/)
    expect(src).toMatch(/owner_user_id: hook\.user_id/)
    expect(src).not.toMatch(/callLlm|sendOwnText|postGraph/)
    expect(read('supabase/config.toml')).toMatch(/\[functions\.whatsapp-negocio-webhook\]\n\s+verify_jwt = false/)
  })
  it('channel-send e channel-inbox: sem a flag, o caminho do operador fica igual', () => {
    const send = read('supabase/functions/channel-send/index.ts')
    expect(send).toMatch(/if \(!negocio\) await requireChannelOwner\(req\);/)
    expect(send).toMatch(/whatsappNegocioFlagOn\(\(k\) => Deno\.env\.get\(k\)\) \? \{ userId: null \} : undefined/)
    expect(send).toMatch(/hint: "use_template"/)
    const inbox = read('supabase/functions/channel-inbox/index.ts')
    expect(inbox).toMatch(/\.eq\("owner_user_id", userId\)/)
    expect(read('supabase/functions/_shared/whatsappNegocio/edge.ts')).toMatch(/if \(!whatsappNegocioFlagOn\(env\)\) return null;/)
  })
  it('migration: tabela com RLS e GRANT, coluna nova anulável (só aditivo)', () => {
    const sql = read('supabase/migrations/20261224060000_whatsapp_negocio.sql')
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/)
    expect(sql).toMatch(/GRANT ALL ON public\.whatsapp_negocio_hooks TO service_role/)
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS owner_user_id UUID/)
    expect(sql).not.toMatch(/\bDROP\b|ALTER COLUMN/i)
  })
})

describe('engine guard', () => {
  it('só o creative-router, e só linhas marcadas', () => {
    expect(WHATSAPP_NEGOCIO_FLAGGED).toEqual(['supabase/functions/creative-router/index.ts'])
    const v = [
      'supabase/functions/creative-router/index.ts: linha nova fora do VERTAL Code AI: const whatsappNegocioLine = 1 // WHATSAPP_NEGOCIO',
      'supabase/functions/creative-router/index.ts: linha nova fora do VERTAL Code AI: const outra = 2',
      'supabase/functions/_shared/chatAgent.ts: linha nova fora do VERTAL Code AI: x // WHATSAPP_NEGOCIO',
    ]
    expect(whatsappNegocioAllow([...v])).toEqual(v.slice(1))
  })
  it('as linhas novas do creative-router têm o marcador', () => {
    const lines = read('supabase/functions/creative-router/index.ts').split('\n').filter((l) => /whatsappNegocio|wantsWhatsApp/.test(l))
    expect(lines.length).toBe(3)
    for (const l of lines) expect(WHATSAPP_NEGOCIO_LINE.test(l)).toBe(true)
  })
})
