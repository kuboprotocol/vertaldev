// Vertal Trade AI · Fase 7 · textos (pt/en/es). Só testnet: tokens de teste não têm valor de mercado.
import type { TradeLang } from './i18n'

type Status = 'verified' | 'pending' | 'mismatch' | 'unverifiable' | 'failed_tx'

const pt = {
  tabs: { receipts: 'Recibos da taxa', feeadmin: 'Taxas (admin)' },
  realSwap: 'troca real na DEX de teste',
  receipts: {
    title: 'Taxa conferida na rede',
    lead: 'Depois que a operação confirma, a Vertal lê a própria transação na rede e confere se a taxa chegou à carteira da Vertal. Só "Conferida" conta como recebida. Operação que falhou ou foi cancelada não paga taxa.',
    run: 'Conferir agora', running: 'Conferindo…', empty: 'Nenhuma taxa cobrada ainda nesta conta.',
    when: 'Quando', chain: 'Rede', fee: 'Taxa', to: 'Carteira Vertal', tx: 'Transação', status: 'Na rede', how: 'Como',
  },
  status: { verified: 'Conferida', pending: 'Aguardando a rede', mismatch: 'Não confere', unverifiable: 'Não dá para provar neste nó', failed_tx: 'Transação falhou (sem taxa)' } as Record<Status, string>,
  method: { erc20_transfer_log: 'registro de transferência do token', native_balance_delta: 'saldo antes × depois do bloco', stellar_payment_op: 'operação de pagamento', system_transfer: 'transferência de SOL', none: '—', error: '—', evm: '—' } as Record<string, string>,
  admin: {
    title: 'Taxas por rede', lead: 'Só testnet. Tokens de teste não têm valor de mercado; o valor em US$ é o de referência no momento da operação.',
    refresh: 'Atualizar', reconcile: 'Conferir pendentes', csv: 'Baixar CSV', verified: 'Conferida', pending: 'Pendente', problems: 'Não confere', ops: 'operações', empty: 'Nenhuma taxa cobrada ainda.',
    asset: 'Ativo', recent: 'Últimos recibos',
  },
  errors: { generic: 'Não deu certo agora. Tente de novo.', migration: 'Falta aplicar a tabela de recibos no banco.' },
}

const en: typeof pt = {
  tabs: { receipts: 'Fee receipts', feeadmin: 'Fees (admin)' },
  realSwap: 'real swap on the testnet DEX',
  receipts: {
    title: 'Fee checked on chain',
    lead: 'After a trade confirms, Vertal reads that transaction on chain and checks that the fee reached the Vertal wallet. Only "Verified" counts as received. Failed or cancelled trades pay no fee.',
    run: 'Check now', running: 'Checking…', empty: 'No fees charged on this account yet.',
    when: 'When', chain: 'Network', fee: 'Fee', to: 'Vertal wallet', tx: 'Transaction', status: 'On chain', how: 'How',
  },
  status: { verified: 'Verified', pending: 'Waiting for the network', mismatch: 'Does not match', unverifiable: 'Cannot be proven on this node', failed_tx: 'Transaction failed (no fee)' },
  method: { erc20_transfer_log: 'token transfer log', native_balance_delta: 'balance before × after the block', stellar_payment_op: 'payment operation', system_transfer: 'SOL transfer', none: '—', error: '—', evm: '—' },
  admin: {
    title: 'Fees by network', lead: 'Testnet only. Test tokens have no market value; the US$ figure is the reference value at trade time.',
    refresh: 'Refresh', reconcile: 'Check pending', csv: 'Download CSV', verified: 'Verified', pending: 'Pending', problems: 'Does not match', ops: 'trades', empty: 'No fees charged yet.',
    asset: 'Asset', recent: 'Latest receipts',
  },
  errors: { generic: 'That didn’t work right now. Try again.', migration: 'The receipts table is not in the database yet.' },
}

const es: typeof pt = {
  tabs: { receipts: 'Recibos de comisión', feeadmin: 'Comisiones (admin)' },
  realSwap: 'swap real en el DEX de prueba',
  receipts: {
    title: 'Comisión verificada en la red',
    lead: 'Cuando la operación confirma, Vertal lee esa transacción en la red y verifica que la comisión llegó a la billetera de Vertal. Solo "Verificada" cuenta como recibida. Las operaciones fallidas o canceladas no pagan comisión.',
    run: 'Verificar ahora', running: 'Verificando…', empty: 'Todavía no se cobró ninguna comisión en esta cuenta.',
    when: 'Cuándo', chain: 'Red', fee: 'Comisión', to: 'Billetera Vertal', tx: 'Transacción', status: 'En la red', how: 'Cómo',
  },
  status: { verified: 'Verificada', pending: 'Esperando la red', mismatch: 'No coincide', unverifiable: 'No se puede probar en este nodo', failed_tx: 'La transacción falló (sin comisión)' },
  method: { erc20_transfer_log: 'registro de transferencia del token', native_balance_delta: 'saldo antes × después del bloque', stellar_payment_op: 'operación de pago', system_transfer: 'transferencia de SOL', none: '—', error: '—', evm: '—' },
  admin: {
    title: 'Comisiones por red', lead: 'Solo testnet. Los tokens de prueba no tienen valor de mercado; el valor en US$ es el de referencia en el momento de la operación.',
    refresh: 'Actualizar', reconcile: 'Verificar pendientes', csv: 'Descargar CSV', verified: 'Verificada', pending: 'Pendiente', problems: 'No coincide', ops: 'operaciones', empty: 'Todavía no se cobró ninguna comisión.',
    asset: 'Activo', recent: 'Últimos recibos',
  },
  errors: { generic: 'No funcionó ahora. Inténtalo de nuevo.', migration: 'Falta aplicar la tabla de recibos en la base de datos.' },
}

export const TRADE_P7_UI: Record<TradeLang, typeof pt> = { pt, en, es }

/** Valor em unidades-base → texto decimal exato (sem float), para mostrar a taxa. */
export function formatBaseUnits(base: string | null | undefined, decimals: number, lang: TradeLang): string {
  let v: bigint
  try { v = BigInt(String(base ?? '0')) } catch { return '—' }
  const s = (v < 0n ? -v : v).toString().padStart(decimals + 1, '0')
  const int = s.slice(0, s.length - decimals) || '0'
  const frac = decimals ? s.slice(s.length - decimals).replace(/0+$/, '') : ''
  const sep = lang === 'en' ? '.' : ','
  return `${v < 0n ? '-' : ''}${int}${frac ? sep + frac : ''}`
}
