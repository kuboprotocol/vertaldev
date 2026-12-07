// Dona Maria Pix: subpágina do Painel Criativo (/creative/dona-maria-pix) + conector AbacatePay.
// Flag VITE_DONA_MARIA_PIX (padrão: desligada). Desligada: nenhuma rota, cartão ou conector novo aparece.
// A lógica de dinheiro e o prompt do agente ficam no módulo compartilhado com o servidor.
import { QrCode } from 'lucide-react'
import type { ConnectorConfig } from '../connectorsConfig'
export {
  CATALOG_MARKER,
  DONA_MARIA_PAYMENT_PROVIDERS,
  DONA_MARIA_PERSONA,
  DONA_MARIA_PUBLISH_TARGETS,
  checkPaymentKey,
  choosePaymentProvider,
  extractCatalogFromAppPrompt,
  formatBRL,
  isPaymentProvider,
  isTestKey,
  type DonaMariaPaymentProvider,
  type DonaMariaProduct,
  type DonaMariaPublishTarget,
} from '../../../supabase/functions/_shared/donaMariaPix'

export const DONA_MARIA_ROUTE = '/creative/dona-maria-pix'
/** Demo pública do projeto do Hack Brasil (só link; o código daquele repositório não entra aqui). */
export const DONA_MARIA_DEMO_URL = 'https://dona-maria-pix.up.railway.app'
export const ABACATEPAY_SLUG = 'abacatepay'
/** O app de verdade da Dona Maria Pix (repo kuboprotocol/dona-maria, Railway dona-maria/web), mostrado num iframe. */
export const DONA_MARIA_APP_URL = 'https://donamariapix.app/'
export const DONA_MARIA_APP_ORIGIN = 'https://donamariapix.app'
/** Mensagens da ponte de login com o app (ver docs/EMBED-VERTAL-DEV.md no repo dona-maria). */
export const DM_MSG = {
  ready: 'dona-maria:ready',
  session: 'vertal:session',
  blocked: 'dona-maria:cookies-blocked',
} as const

export function isDonaMariaPixEnabled(env: Record<string, unknown> = import.meta.env as Record<string, unknown>): boolean {
  const v = String(env?.VITE_DONA_MARIA_PIX ?? '').trim().toLowerCase()
  return v === 'true' || v === '1' || v === 'on'
}

/** Conector AbacatePay (API v2, Pix transparente). A chave vai cifrada para api_credentials, como os outros conectores. */
export const abacatePayConnector: ConnectorConfig = {
  name: 'AbacatePay',
  slug: ABACATEPAY_SLUG,
  icon: QrCode,
  color: '#22C55E',
  authType: 'api_key',
  category: 'payments',
  badge: 'Pix',
  description: 'Receba por Pix com QR Code e copia e cola, direto no app que você criou.',
  longDescription:
    'A AbacatePay é uma plataforma brasileira de pagamentos. Com o conector, o app criado no Vertal (por exemplo, a loja da Dona Maria Pix) gera um Pix com QR Code e copia e cola na hora, sem levar o cliente para outra página, e recebe a confirmação do pagamento. A sua chave fica cifrada no servidor do Vertal e nunca vai para o app publicado.',
  features: ['Pix com QR Code e copia e cola', 'Modo Teste (sandbox) sem dinheiro real', 'Confirmação por webhook', 'Chave cifrada (AES-256-GCM)'],
  docsUrl: 'https://docs.abacatepay.com',
  status: 'available',
  apiKeyLabel: 'Chave de API da AbacatePay',
  apiKeyPlaceholder: 'abc_dev_... (teste) ou abc_...',
  apiKeyHelp: 'Use a chave de API (não a chave pública pk_). Para testar sem dinheiro real, crie a chave no Modo Teste. Ela precisa da permissão TRANSPARENT:CREATE e TRANSPARENT:READ.',
  apiKeyDocsUrl: 'https://docs.abacatepay.com/pages/comecar/chaves-de-api',
  setupSteps: [
    { title: 'Abra a AbacatePay', description: 'Entre na sua conta (ou crie uma). Para começar sem risco, ligue o Modo Teste.' },
    { title: 'Crie uma chave de API', description: 'Em Integrações → Chaves de API, crie uma chave com as permissões TRANSPARENT:CREATE e TRANSPARENT:READ.' },
    { title: 'Cole a chave aqui', description: 'A Vertal testa e cifra a chave antes de guardar. Ela nunca aparece no chat nem no app publicado.' },
  ],
}

export function donaMariaPixCatalog(env?: Record<string, unknown>): ConnectorConfig[] {
  return isDonaMariaPixEnabled(env) ? [abacatePayConnector] : []
}
