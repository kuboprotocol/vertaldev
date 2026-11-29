// Conector nativo SniperPay (Pix e boleto) no front: cartão em Conectores (módulo puro, sem '@/':
// o vite.config importa o catálogo). O acesso (fetch/hook) fica em ./access.ts.
// Quem decide é o SERVIDOR (VERTAL_SNIPERPAY_ENABLED + VERTAL_SNIPERPAY_USER_IDS no VERTAL_GPU_CONFIG),
// pela rota POST /functions/v1/dona-maria-pix/sniperpay-access. Falha fechada: carregando/erro = sem cartão.
// A chave é do PRÓPRIO Dev, colada no campo mascarado de /connectors/sniperpay/setup (cifrada; espelho no Cofre).
import { QrCode } from 'lucide-react'
import type { ConnectorConfig } from '../connectorsConfig'
import {
  SNIPERPAY_DEFAULT_FEES,
  SNIPERPAY_DOCS_URL,
  SNIPERPAY_HOW_TO_GET_KEY,
  SNIPERPAY_SLUG,
  formatCentsBRL,
  sniperpayModeFromHint,
} from '../../../supabase/functions/_shared/sniperpay'

export { SNIPERPAY_SLUG, sniperpayModeFromHint }

const PRICE = `Pix ${formatCentsBRL(SNIPERPAY_DEFAULT_FEES.pixCents)} · boleto ${formatCentsBRL(SNIPERPAY_DEFAULT_FEES.boletoCents)}`

/** Cartão do conector (texto pt-BR; o inglês fica em connectorsCopyEn). */
export const sniperpayConnector: ConnectorConfig = {
  name: 'SniperPay',
  slug: SNIPERPAY_SLUG,
  icon: QrCode,
  color: '#4ADE80',
  authType: 'api_key',
  category: 'payments',
  pinned: true,
  badge: `Pix e boleto · ${PRICE}`,
  description: 'Receba por Pix e boleto no app que você criou. Padrão para apps brasileiros.',
  longDescription:
    `Conector nativo do Vertal para apps brasileiros: o app cria Pix (QR Code e copia e cola) e boleto e recebe a confirmação. Para você: ${PRICE}, cobrados só quando o pagamento é pago. A sua chave fica cifrada no Cofre do Vertal e nunca vai para o chat nem para o app publicado. Chave sp_test_ = Modo teste (nenhum dinheiro real); para cobrar de verdade, cole a chave sp_live_ no mesmo campo, sem mudar código.`,
  features: ['Pix com QR Code e copia e cola', 'Boleto com Pix embutido', 'Modo teste com chave sp_test_', 'Chave cifrada no Cofre'],
  docsUrl: SNIPERPAY_DOCS_URL,
  status: 'available',
  apiKeyLabel: 'Chave SniperPay',
  apiKeyPlaceholder: 'sp_test_... (teste) ou sp_live_... (produção)',
  apiKeyHelp: SNIPERPAY_HOW_TO_GET_KEY,
  apiKeyDocsUrl: SNIPERPAY_DOCS_URL,
  setupSteps: [
    { title: 'Peça a sua chave', description: 'Por enquanto a chave SniperPay é liberada pela equipe Vertal (o cadastro automático ainda não está pronto). Peça pelo suporte do Vertal Dev.' },
    { title: 'Comece pelo teste', description: 'A chave sp_test_ cria Pix e boleto de teste, sem dinheiro real. A tela mostra "Modo teste".' },
    { title: 'Cole a chave aqui', description: 'O Vertal confere e cifra a chave. Para ir para produção, cole a chave sp_live_ no mesmo campo: nenhum código muda.' },
  ],
}

export type SniperPayAccess = { state: 'checking' | 'enabled' | 'disabled'; connected?: boolean; testMode?: boolean }

/** Catálogo /connectors: o cartão SniperPay entra (fixado no topo) só com o servidor liberando. */
export function withSniperPayConnector<T extends { slug: string }>(list: T[], card: T, access: SniperPayAccess): T[] {
  const base = list.filter((c) => c.slug !== SNIPERPAY_SLUG)
  return access.state === 'enabled' ? [card, ...base] : base
}
