// Vertal Trade AI · Fase 8 · textos (pt/en/es). Só testnet: tokens de teste não têm valor de mercado.
import type { TradeLang } from './i18n'

const pt = {
  tabs: { unified: 'Histórico unificado', permissions: 'Permissões de tokens' },
  unified: {
    title: 'Todas as redes num histórico só',
    lead: 'Propostas e trocas de todas as redes de teste, com a taxa e o recibo conferido na rede. "Conferir na rede" lê cada transação no explorador público e diz se o registro bate.',
    all: 'Todas as redes', csv: 'Baixar CSV', check: 'Conferir na rede', checking: 'Conferindo…', empty: 'Nada no histórico ainda.',
    when: 'Quando', chain: 'Rede', op: 'Operação', value: 'Valor', state: 'Estado', fee: 'Taxa', receipt: 'Recibo', tx: 'Transação', integrity: 'Na rede',
    feeNone: '—', receiptPending: 'aguardando conferência',
  },
  states: { awaiting_approval: 'aguardando aprovação', approved: 'aprovada', submitted: 'enviada', confirmed: 'confirmada', failed: 'falhou', cancelled: 'cancelada', rejected: 'recusada', expired: 'expirou' } as Record<string, string>,
  feeStatus: { collected: 'cobrada', recorded_not_collected: 'calculada, não cobrada', waived_failed: 'isenta (falhou)' } as Record<string, string>,
  verdict: { ok: 'bate', mismatch: 'NÃO bate', behind: 'registro atrasado', pending: 'aguardando a rede', not_found: 'não achada na rede', unverifiable: 'não deu para conferir' } as Record<string, string>,
  perms: {
    title: 'Permissões que a sua carteira deu',
    lead: 'Quando você vende um token numa DEX, a carteira autoriza um contrato a gastar esse token. Aqui você vê o que continua autorizado nas redes de teste ligadas e pode revogar — a revogação é uma transação que VOCÊ assina na MetaMask.',
    scan: 'Verificar permissões', scanning: 'Verificando…', none: 'Nenhuma permissão aberta nas redes de teste ligadas.', noWallet: 'Conecte a MetaMask na aba Carteira para ver as permissões.',
    token: 'Token', spender: 'Contrato autorizado', amount: 'Quanto pode gastar', unlimited: 'ilimitado', revoke: 'Revogar', revoking: 'Assinando…', revoked: 'Revogada (aguarde a confirmação da rede)',
    suspicious: 'Atenção: este endereço está numa lista pública de golpes. Revogue.', listOff: 'Lista pública de golpes indisponível agora — isso não quer dizer que é seguro.',
    custom: 'Conferir outro contrato (endereço 0x…)', add: 'Adicionar',
    labels: { uniswap_v3_router: 'Uniswap v3 (roteador)', permit2: 'Permit2 (Uniswap)', custom: 'informado por você' } as Record<string, string>,
    simFail: 'A simulação da revogação falhou; confira o saldo de teste para a taxa.',
  },
  errors: { generic: 'Não deu certo agora. Tente de novo.', wallet: 'Conecte a carteira primeiro.', nothing: 'Nada para revogar: a permissão já é zero.' },
}

const en: typeof pt = {
  tabs: { unified: 'Unified history', permissions: 'Token permissions' },
  unified: {
    title: 'Every network in one history',
    lead: 'Proposals and swaps across all test networks, with the fee and the on-chain receipt. "Check on chain" reads each transaction on the public explorer and tells you whether the record matches.',
    all: 'All networks', csv: 'Download CSV', check: 'Check on chain', checking: 'Checking…', empty: 'Nothing in the history yet.',
    when: 'When', chain: 'Network', op: 'Trade', value: 'Value', state: 'State', fee: 'Fee', receipt: 'Receipt', tx: 'Transaction', integrity: 'On chain',
    feeNone: '—', receiptPending: 'awaiting check',
  },
  states: { awaiting_approval: 'awaiting approval', approved: 'approved', submitted: 'sent', confirmed: 'confirmed', failed: 'failed', cancelled: 'cancelled', rejected: 'refused', expired: 'expired' },
  feeStatus: { collected: 'charged', recorded_not_collected: 'computed, not charged', waived_failed: 'waived (failed)' },
  verdict: { ok: 'matches', mismatch: 'does NOT match', behind: 'record behind', pending: 'waiting for network', not_found: 'not found on chain', unverifiable: 'could not check' },
  perms: {
    title: 'Permissions your wallet granted',
    lead: 'When you sell a token on a DEX, your wallet lets a contract spend that token. Here you see what is still allowed on the enabled test networks and can revoke it — revoking is a transaction YOU sign in MetaMask.',
    scan: 'Check permissions', scanning: 'Checking…', none: 'No open permissions on the enabled test networks.', noWallet: 'Connect MetaMask in the Wallet tab to see permissions.',
    token: 'Token', spender: 'Allowed contract', amount: 'Can spend', unlimited: 'unlimited', revoke: 'Revoke', revoking: 'Signing…', revoked: 'Revoked (wait for network confirmation)',
    suspicious: 'Warning: this address is on a public scam list. Revoke it.', listOff: 'Public scam list unavailable right now — that does not mean it is safe.',
    custom: 'Check another contract (0x… address)', add: 'Add',
    labels: { uniswap_v3_router: 'Uniswap v3 (router)', permit2: 'Permit2 (Uniswap)', custom: 'entered by you' },
    simFail: 'The revoke simulation failed; check your test balance for the fee.',
  },
  errors: { generic: "Didn't work just now. Try again.", wallet: 'Connect the wallet first.', nothing: 'Nothing to revoke: the permission is already zero.' },
}

const es: typeof pt = {
  tabs: { unified: 'Historial unificado', permissions: 'Permisos de tokens' },
  unified: {
    title: 'Todas las redes en un solo historial',
    lead: 'Propuestas y swaps de todas las redes de prueba, con la comisión y el recibo verificado en la red. "Verificar en la red" lee cada transacción en el explorador público y dice si el registro coincide.',
    all: 'Todas las redes', csv: 'Descargar CSV', check: 'Verificar en la red', checking: 'Verificando…', empty: 'Nada en el historial todavía.',
    when: 'Cuándo', chain: 'Red', op: 'Operación', value: 'Valor', state: 'Estado', fee: 'Comisión', receipt: 'Recibo', tx: 'Transacción', integrity: 'En la red',
    feeNone: '—', receiptPending: 'esperando verificación',
  },
  states: { awaiting_approval: 'esperando aprobación', approved: 'aprobada', submitted: 'enviada', confirmed: 'confirmada', failed: 'falló', cancelled: 'cancelada', rejected: 'rechazada', expired: 'venció' },
  feeStatus: { collected: 'cobrada', recorded_not_collected: 'calculada, no cobrada', waived_failed: 'exenta (falló)' },
  verdict: { ok: 'coincide', mismatch: 'NO coincide', behind: 'registro atrasado', pending: 'esperando la red', not_found: 'no encontrada en la red', unverifiable: 'no se pudo verificar' },
  perms: {
    title: 'Permisos que dio tu billetera',
    lead: 'Cuando vendes un token en un DEX, tu billetera autoriza a un contrato a gastar ese token. Aquí ves lo que sigue autorizado en las redes de prueba activas y puedes revocarlo — revocar es una transacción que TÚ firmas en MetaMask.',
    scan: 'Revisar permisos', scanning: 'Revisando…', none: 'Ningún permiso abierto en las redes de prueba activas.', noWallet: 'Conecta MetaMask en la pestaña Billetera para ver los permisos.',
    token: 'Token', spender: 'Contrato autorizado', amount: 'Puede gastar', unlimited: 'ilimitado', revoke: 'Revocar', revoking: 'Firmando…', revoked: 'Revocado (espera la confirmación de la red)',
    suspicious: 'Atención: esta dirección está en una lista pública de estafas. Revócala.', listOff: 'Lista pública de estafas no disponible ahora — eso no significa que sea seguro.',
    custom: 'Revisar otro contrato (dirección 0x…)', add: 'Agregar',
    labels: { uniswap_v3_router: 'Uniswap v3 (router)', permit2: 'Permit2 (Uniswap)', custom: 'ingresado por ti' },
    simFail: 'La simulación de la revocación falló; revisa tu saldo de prueba para la comisión.',
  },
  errors: { generic: 'No funcionó ahora. Intenta de nuevo.', wallet: 'Conecta la billetera primero.', nothing: 'Nada que revocar: el permiso ya es cero.' },
}

export const TRADE_P8_UI: Record<TradeLang, typeof pt> = { pt, en, es }
