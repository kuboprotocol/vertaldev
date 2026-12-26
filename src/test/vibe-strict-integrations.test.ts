// @vitest-environment node
// VIBE_STRICT_INTEGRATIONS (07/12/2026): "landing page simples de padaria" pedia Maria Pay e Twilio sem motivo.
import { describe, expect, it } from 'vitest'
import { detectRequirements } from '../../supabase/functions/_shared/connectorCatalog'
import { resolveSniperPayState, loadSniperPayConfig } from '../../supabase/functions/_shared/sniperpay'
import {
  dropUnneededRequirements,
  keepSniperPay,
  needsInAppPayment,
  needsMessagingApi,
  strictIntegrationsAllowed,
  STRICT_INTEGRATIONS_OWNER_IDS,
} from '../../supabase/functions/_shared/vibeStrictIntegrations'
import { VIBE_STRICT_INTEGRATIONS_LINE } from '../../scripts/vertal-code-ai/engine-guard.mjs'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const OWNER = STRICT_INTEGRATIONS_OWNER_IDS[0]
const OTHER = '11111111-2222-3333-4444-555555555555'
const BAKERY = 'Crie uma landing page simples para a minha padaria Pão Quente em São Paulo, com cardápio, fotos, endereço e um botão para fazer pedidos pelo WhatsApp.'
const BAKERY_CODE = { 'src/App.tsx': '<a href="https://wa.me/5511999999999">Peça pelo WhatsApp</a><h2>Cardápio</h2><p>Pão francês R$ 1,00</p>' }

describe('Vibe Code · só integração que o app precisa', () => {
  it('flag: sem valor = só a conta dele; "false" desliga; "*" todos', () => {
    expect(strictIntegrationsAllowed({}, OWNER)).toBe(true)
    expect(strictIntegrationsAllowed({}, OTHER)).toBe(false)
    expect(strictIntegrationsAllowed({ VERTAL_VIBE_STRICT_INTEGRATIONS: 'false' }, OWNER)).toBe(false)
    expect(strictIntegrationsAllowed({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_STRICT_INTEGRATIONS: 'true', VERTAL_VIBE_STRICT_INTEGRATIONS_USER_IDS: '*' }) }, OTHER)).toBe(true)
  })

  it('reproduz o bug: o catálogo acha Twilio na landing da padaria', () => {
    const found = detectRequirements(BAKERY, BAKERY_CODE).map((r) => r.slug)
    expect(found).toContain('twilio')
  })

  it('reproduz o bug: Maria Pay ficava pendente na landing da padaria', () => {
    const cfg = loadSniperPayConfig({ VERTAL_SNIPERPAY_ENABLED: 'true', VERTAL_SNIPERPAY_USER_IDS: OWNER })
    const st = resolveSniperPayState({ cfg, userId: OWNER, prompt: BAKERY, hasKey: false })
    // Com a flag do SniperPay ligada para a conta, "cardápio/pedidos" bastava para pedir a chave.
    expect(st.mode).toBe('pending')
    expect(keepSniperPay(BAKERY, false)).toBe(false)
  })

  it('landing de padaria: sem Twilio e sem pagamento', () => {
    const reqs = detectRequirements(BAKERY, BAKERY_CODE)
    const kept = dropUnneededRequirements(reqs, BAKERY, BAKERY_CODE).map((r) => r.slug)
    expect(kept).not.toContain('twilio')
    expect(kept).not.toContain('stripe')
    expect(kept).not.toContain('mercadopago')
    expect(needsInAppPayment(BAKERY)).toBe(false)
    expect(needsMessagingApi(BAKERY, BAKERY_CODE['src/App.tsx'])).toBe(false)
  })

  it('continua pedindo quando o app precisa', () => {
    expect(needsMessagingApi('App que envia SMS de confirmação para o cliente')).toBe(true)
    expect(needsMessagingApi('Notificar o cliente por WhatsApp quando o pedido sair')).toBe(true)
    expect(needsMessagingApi('use Twilio para verificação')).toBe(true)
    expect(needsMessagingApi('', 'fetch("https://api.twilio.com/2010-04-01/Accounts")')).toBe(true)
    expect(needsInAppPayment('Loja virtual de pães com carrinho e pagamento por Pix')).toBe(true)
    expect(needsInAppPayment('Online store with checkout')).toBe(true)
    expect(keepSniperPay('qualquer coisa', true)).toBe(true)
    const p = 'Loja online da padaria com checkout e notificar por SMS'
    const kept = dropUnneededRequirements(detectRequirements(p, {}), p, {}).map((r) => r.slug)
    expect(kept).toContain('twilio')
    expect(kept).toContain('stripe')
  })

  it('engine guard: linhas novas no vibe-code-agent têm o marcador no começo', () => {
    const src = readFileSync(resolve(__dirname, '../../supabase/functions/vibe-code-agent/index.ts'), 'utf8')
    const lines = src.split('\n').filter((l) => /vibeStrictIntegrations|strictIntegrationsAllowed|dropUnneededRequirements|keepSniperPay/.test(l))
    expect(lines.length).toBe(3)
    for (const l of lines) expect(VIBE_STRICT_INTEGRATIONS_LINE.test(l.trim().slice(0, 120))).toBe(true)
  })
})
