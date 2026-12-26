// Textos da Fase 5 do Vertal Trade AI em pt-BR, en e es (mesmas chaves nos três; teste confere).
import type { TradeLang } from './i18n'

const pt = {
  tabs: { beta: 'Beta' },
  onboarding: {
    title: 'Antes de começar',
    stepOf: 'Passo {n} de {t}',
    steps: {
      non_custody: { h: 'Suas chaves ficam com você', p: 'A Vertal não guarda seu dinheiro nem suas chaves. Nunca pedimos frase-semente ou chave privada — se alguém pedir em nosso nome, é golpe. Você conecta a sua carteira e só ela assina.' },
      approval: { h: 'Nada acontece sem você', p: 'Os agentes analisam e montam a operação. Você vê o valor, a taxa, o gás e o deslizamento, aprova e assina na sua carteira. A IA nunca assina e o servidor nunca envia.' },
      testnet_paper: { h: 'Por enquanto, só teste', p: 'Tudo roda em redes de teste (testnet), onde as moedas não têm valor, ou na conta simulada (paper) com US$ 10.000 virtuais a preços reais. Dinheiro real não está disponível.' },
      risk: { h: 'Risco de verdade', p: 'Cripto é volátil. Resultados passados, de backtest ou simulados não garantem resultados futuros, e nada aqui é recomendação de investimento. Quando houver dinheiro real, só use o que pode perder.' },
      faucets: { h: 'Moedas de teste', p: 'Para testar, pegue moedas de teste nas torneiras oficiais de cada rede. Elas são gratuitas e não têm valor.' },
    },
    next: 'Continuar', back: 'Voltar', done: 'Entendi', later: 'Agora não', saving: 'Salvando…',
  },
  notify: {
    title: 'Avisos', note: 'Só avisam. Nunca criam, aprovam, assinam ou enviam uma operação.',
    inApp: 'No app (número no botão Trade AI)', browser: 'Notificação do navegador enquanto o Trade AI estiver aberto', email: 'Por e-mail',
    emailUnavailable: 'E-mail ainda não liberado.', dailyMax: 'Máximo de e-mails por dia', save: 'Salvar', saved: 'Salvo.', denied: 'O navegador bloqueou as notificações.',
  },
  schedule: {
    title: 'Agentes agendados', note: 'Os agentes rodam sozinhos no horário escolhido, só na conta simulada. Nunca tocam numa posição que você abriu e nunca usam dinheiro real.',
    enabled: 'Ligar agendamento', every: 'A cada', assets: 'Ativos (até 3)', save: 'Salvar', saved: 'Salvo.',
    last: 'Última execução', next: 'Próxima', never: 'nunca',
    intervals: { 60: '1 hora', 240: '4 horas', 720: '12 horas', 1440: '1 dia' },
  },
  metrics: {
    title: 'Métricas (24 h)', requests: 'Chamadas', errorRate: 'Erros do servidor', approvals: 'Aprovações', last24: '24 h', last7: '7 dias',
    op: 'Operação', count: 'Qtde', p50: 'p50', p95: 'p95', errors: 'Erros', limited: 'Limitadas', sources: 'Fontes que falharam', none: 'Nada registrado.',
  },
  admin: {
    title: 'Beta privado', note: 'A lista principal fica na configuração do servidor. Aqui você só acrescenta contas e aperta limites; cada mudança fica registrada.',
    root: 'Lista principal (configuração)', added: 'Liberadas por aqui', none: 'Ninguém liberado por aqui.',
    userId: 'ID da conta', status: 'Situação', allowed: 'Liberada', revoked: 'Bloqueada', noteLabel: 'Observação',
    limits: 'Limites (só podem ser menores que os globais)', maxTradeUsd: 'Por operação (US$)', dailyUsd: 'Por dia (US$)', dailyCount: 'Operações por dia', maxSlippageBps: 'Deslizamento máx. (bps)',
    save: 'Salvar', confirmAllow: 'Liberar o Trade AI para esta conta? Ela poderá usar testnet e a conta simulada.', audit: 'Registro de mudanças', saved: 'Salvo.', global: 'Global',
    actions: { beta_allow: 'liberou', beta_revoke: 'bloqueou', beta_limits: 'mudou limites de', beta_note: 'anotou em' },
  },
  errors: {
    rate_limited: 'Muitas tentativas seguidas. Espere um minuto.', migration_pending: 'Este recurso ainda está sendo preparado.', feature_disabled: 'Recurso desligado.',
    invalid_user_id: 'ID de conta inválido.', root_allowlist_managed_by_config: 'Esta conta está na lista principal e é gerenciada pela configuração.', limit_above_global: 'O limite não pode passar do global.',
    invalid_limits: 'Limite inválido.', ambiguous_amount: 'Não ficou claro quanto você quer pagar. Ex.: "compra USDC com 0,001 ETH na Base Sepolia".', generic: 'Não deu certo. Tente de novo.',
  },
}

type Copy = typeof pt

const en: Copy = {
  tabs: { beta: 'Beta' },
  onboarding: {
    title: 'Before you start',
    stepOf: 'Step {n} of {t}',
    steps: {
      non_custody: { h: 'Your keys stay with you', p: 'Vertal never holds your money or your keys. We never ask for a seed phrase or private key — if anyone asks in our name, it is a scam. You connect your own wallet and only it signs.' },
      approval: { h: 'Nothing happens without you', p: 'The agents analyse and prepare the trade. You see the value, the fee, gas and slippage, then approve and sign in your wallet. The AI never signs and the server never sends.' },
      testnet_paper: { h: 'Test only, for now', p: 'Everything runs on test networks (testnet), where coins have no value, or on the simulated account (paper) with US$10,000 of virtual money at real prices. Real money is not available.' },
      risk: { h: 'Real risk', p: 'Crypto is volatile. Past, backtested or simulated results do not guarantee future results, and nothing here is investment advice. When real money is possible, only use what you can afford to lose.' },
      faucets: { h: 'Test coins', p: 'To test, get test coins from each network’s official faucet. They are free and have no value.' },
    },
    next: 'Continue', back: 'Back', done: 'Got it', later: 'Not now', saving: 'Saving…',
  },
  notify: {
    title: 'Notices', note: 'Notices only. They never create, approve, sign or send a trade.',
    inApp: 'In the app (badge on the Trade AI button)', browser: 'Browser notification while Trade AI is open', email: 'By email',
    emailUnavailable: 'Email is not available yet.', dailyMax: 'Maximum emails per day', save: 'Save', saved: 'Saved.', denied: 'The browser blocked notifications.',
  },
  schedule: {
    title: 'Scheduled agents', note: 'The agents run on their own at the chosen interval, on the simulated account only. They never touch a position you opened and never use real money.',
    enabled: 'Turn on schedule', every: 'Every', assets: 'Assets (up to 3)', save: 'Save', saved: 'Saved.',
    last: 'Last run', next: 'Next', never: 'never',
    intervals: { 60: '1 hour', 240: '4 hours', 720: '12 hours', 1440: '1 day' },
  },
  metrics: {
    title: 'Metrics (24 h)', requests: 'Calls', errorRate: 'Server errors', approvals: 'Approvals', last24: '24 h', last7: '7 days',
    op: 'Operation', count: 'Count', p50: 'p50', p95: 'p95', errors: 'Errors', limited: 'Limited', sources: 'Sources that failed', none: 'Nothing recorded.',
  },
  admin: {
    title: 'Private beta', note: 'The main list lives in the server configuration. Here you can only add accounts and tighten limits; every change is logged.',
    root: 'Main list (configuration)', added: 'Added here', none: 'Nobody added here.',
    userId: 'Account ID', status: 'Status', allowed: 'Allowed', revoked: 'Blocked', noteLabel: 'Note',
    limits: 'Limits (can only be lower than the global ones)', maxTradeUsd: 'Per trade (US$)', dailyUsd: 'Per day (US$)', dailyCount: 'Trades per day', maxSlippageBps: 'Max slippage (bps)',
    save: 'Save', confirmAllow: 'Allow Trade AI for this account? It will be able to use testnet and the simulated account.', audit: 'Change log', saved: 'Saved.', global: 'Global',
    actions: { beta_allow: 'allowed', beta_revoke: 'blocked', beta_limits: 'changed limits for', beta_note: 'noted on' },
  },
  errors: {
    rate_limited: 'Too many attempts in a row. Wait a minute.', migration_pending: 'This feature is still being set up.', feature_disabled: 'Feature turned off.',
    invalid_user_id: 'Invalid account ID.', root_allowlist_managed_by_config: 'This account is on the main list and is managed by the configuration.', limit_above_global: 'The limit cannot be above the global one.',
    invalid_limits: 'Invalid limit.', ambiguous_amount: 'It is not clear how much you want to pay. E.g. "buy USDC with 0.001 ETH on Base Sepolia".', generic: 'That did not work. Try again.',
  },
}

const es: Copy = {
  tabs: { beta: 'Beta' },
  onboarding: {
    title: 'Antes de empezar',
    stepOf: 'Paso {n} de {t}',
    steps: {
      non_custody: { h: 'Tus claves son tuyas', p: 'Vertal nunca guarda tu dinero ni tus claves. Nunca pedimos frase semilla ni clave privada — si alguien la pide en nuestro nombre, es una estafa. Conectas tu propia billetera y solo ella firma.' },
      approval: { h: 'Nada pasa sin ti', p: 'Los agentes analizan y preparan la operación. Ves el valor, la comisión, el gas y el deslizamiento, apruebas y firmas en tu billetera. La IA nunca firma y el servidor nunca envía.' },
      testnet_paper: { h: 'Por ahora, solo pruebas', p: 'Todo funciona en redes de prueba (testnet), donde las monedas no tienen valor, o en la cuenta simulada (paper) con US$ 10.000 virtuales a precios reales. El dinero real no está disponible.' },
      risk: { h: 'Riesgo real', p: 'Las criptomonedas son volátiles. Los resultados pasados, de backtest o simulados no garantizan resultados futuros, y nada aquí es asesoría de inversión. Cuando haya dinero real, usa solo lo que puedas perder.' },
      faucets: { h: 'Monedas de prueba', p: 'Para probar, consigue monedas de prueba en el faucet oficial de cada red. Son gratis y no tienen valor.' },
    },
    next: 'Continuar', back: 'Atrás', done: 'Entendido', later: 'Ahora no', saving: 'Guardando…',
  },
  notify: {
    title: 'Avisos', note: 'Solo avisan. Nunca crean, aprueban, firman ni envían una operación.',
    inApp: 'En la app (número en el botón Trade AI)', browser: 'Notificación del navegador mientras Trade AI esté abierto', email: 'Por correo',
    emailUnavailable: 'El correo todavía no está disponible.', dailyMax: 'Máximo de correos por día', save: 'Guardar', saved: 'Guardado.', denied: 'El navegador bloqueó las notificaciones.',
  },
  schedule: {
    title: 'Agentes programados', note: 'Los agentes funcionan solos en el horario elegido, solo en la cuenta simulada. Nunca tocan una posición que abriste tú y nunca usan dinero real.',
    enabled: 'Activar programación', every: 'Cada', assets: 'Activos (hasta 3)', save: 'Guardar', saved: 'Guardado.',
    last: 'Última ejecución', next: 'Próxima', never: 'nunca',
    intervals: { 60: '1 hora', 240: '4 horas', 720: '12 horas', 1440: '1 día' },
  },
  metrics: {
    title: 'Métricas (24 h)', requests: 'Llamadas', errorRate: 'Errores del servidor', approvals: 'Aprobaciones', last24: '24 h', last7: '7 días',
    op: 'Operación', count: 'Cant.', p50: 'p50', p95: 'p95', errors: 'Errores', limited: 'Limitadas', sources: 'Fuentes que fallaron', none: 'Nada registrado.',
  },
  admin: {
    title: 'Beta privada', note: 'La lista principal está en la configuración del servidor. Aquí solo puedes añadir cuentas y ajustar límites a la baja; cada cambio queda registrado.',
    root: 'Lista principal (configuración)', added: 'Añadidas aquí', none: 'Nadie añadido aquí.',
    userId: 'ID de la cuenta', status: 'Estado', allowed: 'Permitida', revoked: 'Bloqueada', noteLabel: 'Nota',
    limits: 'Límites (solo pueden ser menores que los globales)', maxTradeUsd: 'Por operación (US$)', dailyUsd: 'Por día (US$)', dailyCount: 'Operaciones por día', maxSlippageBps: 'Deslizamiento máx. (bps)',
    save: 'Guardar', confirmAllow: '¿Permitir Trade AI para esta cuenta? Podrá usar testnet y la cuenta simulada.', audit: 'Registro de cambios', saved: 'Guardado.', global: 'Global',
    actions: { beta_allow: 'permitió', beta_revoke: 'bloqueó', beta_limits: 'cambió límites de', beta_note: 'anotó en' },
  },
  errors: {
    rate_limited: 'Demasiados intentos seguidos. Espera un minuto.', migration_pending: 'Esta función todavía se está preparando.', feature_disabled: 'Función desactivada.',
    invalid_user_id: 'ID de cuenta no válido.', root_allowlist_managed_by_config: 'Esta cuenta está en la lista principal y se gestiona desde la configuración.', limit_above_global: 'El límite no puede superar el global.',
    invalid_limits: 'Límite no válido.', ambiguous_amount: 'No queda claro cuánto quieres pagar. Ej.: "compra USDC con 0,001 ETH en Base Sepolia".', generic: 'No funcionó. Inténtalo de nuevo.',
  },
}

export const TRADE_P5_UI: Record<TradeLang, Copy> = { pt, en, es }

export function p5Error(lang: TradeLang, code: string | undefined): string {
  const e = TRADE_P5_UI[lang].errors as Record<string, string>
  return (code && e[code]) || e.generic
}
