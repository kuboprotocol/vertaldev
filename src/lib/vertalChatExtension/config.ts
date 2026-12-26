/**
 * Vertal Chat · extensão do navegador (aditivo, dez/2026). Front DESLIGADO por padrão: VITE_VERTAL_CHAT_EXTENSION.
 * Liga só a página /extension/connect, onde a pessoa (já logada no vertal.dev) autoriza a extensão com um clique.
 * Quem pode de fato é decidido no servidor (vertal-code-ai, ação "chat_extension": VERTAL_CHAT_EXTENSION_ENABLED +
 * VERTAL_CHAT_EXTENSION_USER_IDS no VERTAL_GPU_CONFIG). A extensão nunca recebe senha: recebe um código de uso único
 * que ela troca por uma sessão própria.
 */
export const CHAT_EXTENSION_CONNECT_ROUTE = '/extension/connect'

export function isVertalChatExtensionEnabled(env: Record<string, unknown> = import.meta.env as Record<string, unknown>): boolean {
  const v = String(env?.VITE_VERTAL_CHAT_EXTENSION ?? '').trim().toLowerCase()
  return v === 'true' || v === '1' || v === 'on'
}

/** Mensagens entre a página e o script da extensão (mesma origem; a extensão confere a origem e o código da vez). */
export const EXT_MSG = {
  ping: 'VERTAL_EXT_PING', // página → extensão: está aí? (a página pode montar depois do script)
  hello: 'VERTAL_EXT_HELLO', // extensão → página: estou instalada (com o código da vez)
  pair: 'VERTAL_EXT_PAIR', // página → extensão: código de uso único
  paired: 'VERTAL_EXT_PAIRED', // extensão → página: sessão aberta (ou erro)
} as const

/** O código da vez vem na URL que a própria extensão abriu (?n=…). Só letras/números, 16–64. */
export function readNonce(search: string): string | null {
  const n = new URLSearchParams(search).get('n') ?? ''
  return /^[A-Za-z0-9_-]{16,64}$/.test(n) ? n : null
}

export type ConnectLang = 'pt' | 'en' | 'es'
export function connectLang(nav: string | undefined): ConnectLang {
  const l = String(nav ?? '').toLowerCase()
  if (l.startsWith('es')) return 'es'
  if (l.startsWith('en')) return 'en'
  return 'pt'
}

export const CONNECT_TEXT: Record<ConnectLang, Record<string, string>> = {
  pt: {
    title: 'Conectar a extensão Vertal Chat',
    lead: 'A extensão vai usar a sua conta do vertal.dev: o mesmo chat, a mesma memória e os mesmos modelos. Ela nunca recebe a sua senha.',
    account: 'Conta',
    connect: 'Conectar extensão',
    cancel: 'Agora não',
    waiting: 'Procurando a extensão neste navegador…',
    noExtension: 'Não encontramos a extensão. Abra esta página pelo botão "Entrar" dentro da extensão Vertal Chat.',
    notAllowed: 'A extensão ainda não está liberada para a sua conta.',
    working: 'Conectando…',
    done: 'Pronto. A extensão está conectada. Pode fechar esta aba.',
    failed: 'Não deu para conectar agora. Tente de novo pela extensão.',
    revoke: 'Para desconectar, use "Sair" na extensão.',
  },
  en: {
    title: 'Connect the Vertal Chat extension',
    lead: 'The extension will use your vertal.dev account: same chat, same memory, same models. It never receives your password.',
    account: 'Account',
    connect: 'Connect extension',
    cancel: 'Not now',
    waiting: 'Looking for the extension in this browser…',
    noExtension: 'We could not find the extension. Open this page from the "Sign in" button inside the Vertal Chat extension.',
    notAllowed: 'The extension is not enabled for your account yet.',
    working: 'Connecting…',
    done: 'Done. The extension is connected. You can close this tab.',
    failed: 'Could not connect right now. Try again from the extension.',
    revoke: 'To disconnect, use "Sign out" in the extension.',
  },
  es: {
    title: 'Conectar la extensión Vertal Chat',
    lead: 'La extensión usará tu cuenta de vertal.dev: el mismo chat, la misma memoria y los mismos modelos. Nunca recibe tu contraseña.',
    account: 'Cuenta',
    connect: 'Conectar extensión',
    cancel: 'Ahora no',
    waiting: 'Buscando la extensión en este navegador…',
    noExtension: 'No encontramos la extensión. Abre esta página desde el botón "Entrar" dentro de la extensión Vertal Chat.',
    notAllowed: 'La extensión todavía no está habilitada para tu cuenta.',
    working: 'Conectando…',
    done: 'Listo. La extensión está conectada. Puedes cerrar esta pestaña.',
    failed: 'No se pudo conectar ahora. Inténtalo de nuevo desde la extensión.',
    revoke: 'Para desconectar, usa "Salir" en la extensión.',
  },
}
