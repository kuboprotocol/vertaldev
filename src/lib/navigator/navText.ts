// Textos do painel do Vertal Navigator em pt/en/es (só com a flag: ver navLang.ts).
// navText(null) devolve EXATAMENTE os textos de sempre (português), para quem está fora da flag.
import type { NavLang } from './navLang';

export interface NavText {
  status: Record<string, string>;
  opening: string;
  placeholder: string;
  liveTitle: string;
  lastShotAlt: string;
  finalShotAlt: string;
  takeoverNote: string;
  steps: string;
  stepsEmpty: string;
  planning: string;
  now: string;
  code: string;
  asked: string;
  answer: string;
  send: string;
  codeNote: string;
  totpGen: string;
  filling: string;
  fromVault: string;
  openBrowser: string;
  takeover: string;
  release: string;
  close: string;
  finalPage: string;
  liveAria: string;
  resultAria: string;
  checking: string;
  interrupted: string;
  taskDone: string;
  taskNotDone: string;
  minLabel: string;
  creditPerMin: string;
  receiptsAria: string;
  receiptPaid: (total: string, store?: string, recurring?: boolean, source?: string, limit?: string) => string;
  receiptConfirmed: (target: string) => string;
  // Som
  soundLabel: string;
  soundAria: string;
  soundModes: Record<'cloud' | 'device' | 'off', { label: string; hint: string }>;
  hearCloud: string;
  hearPhone: string;
  connecting: string;
  stopAudio: string;
  unmute: string;
  mute: string;
  volumeAria: string;
  playingCloud: string;
  tapAgain: (label: string) => string;
  audioStopped: (label: string) => string;
  noSound: string;
  noPlayer: string;
  playHere: (label: string) => string;
  playTabNow: string;
  openInApp: (label: string) => string;
  closePlayer: string;
  playingDevice: string;
  pauseUnconfirmed: string;
  playerTitle: (label: string) => string;
  // Vibe Code (cartão do navegador)
  expand: string;
  collapse: string;
  expandAria: string;
  collapseAria: string;
  openElsewhere: string;
  openElsewhereAria: string;
  openElsewhereTitle: string;
  // Aprovação de pagamento (cartão inline)
  payTitle: string;
  payLead: string;
  payStrong: string;
  payAt: string;
  payTail: string;
  payApprove: string;
  reject: string;
}

const PT: NavText = {
  status: {
    none: 'Fechado', idle: 'Pronto', running: 'Trabalhando…', paused: 'Pausado (você no controle)', waiting: 'Esperando você',
    done: 'Concluído', failed: 'Falhou', stopped: 'Parado',
  },
  opening: 'Abrindo o navegador na nuvem…',
  placeholder: 'O navegador aparece aqui.',
  liveTitle: 'Tela ao vivo do Vertal Navigator',
  lastShotAlt: 'Última captura do navegador',
  finalShotAlt: 'Tela final do navegador',
  takeoverNote: 'Você está no controle: o agente está pausado. Faça login à mão se quiser; clique em “Devolver ao agente” quando terminar.',
  steps: 'Passos do agente',
  stepsEmpty: 'Os passos do agente aparecem aqui.',
  planning: 'O agente está planejando…',
  now: 'Agora:',
  code: 'Código de verificação',
  asked: 'O agente perguntou',
  answer: 'Resposta',
  send: 'Enviar',
  codeNote: 'O código é digitado direto no site, sem passar pela IA.',
  totpGen: 'Gerando código 2FA do autenticador',
  filling: 'Preenchendo',
  fromVault: 'do cofre…',
  openBrowser: 'Abrir navegador',
  takeover: 'Assumir controle',
  release: 'Devolver ao agente',
  close: 'Fechar (salva o login)',
  finalPage: 'Página final:',
  liveAria: 'Vertal Navigator ao vivo',
  resultAria: 'Resultado do navegador',
  checking: 'Conferindo a tarefa do navegador…',
  interrupted: 'A tarefa do navegador foi interrompida quando a página recarregou. Peça de novo se precisar.',
  taskDone: 'Tarefa concluída.',
  taskNotDone: 'A tarefa não foi concluída.',
  minLabel: 'min',
  creditPerMin: 'crédito/min',
  receiptsAria: 'Recibos das ações automáticas',
  receiptPaid: (total, store, recurring, source, limit) =>
    `Recibo: paguei ${total}${store ? ` em ${store}` : ''}${recurring ? ' (assinatura)' : ''}${source ? ` · ${source}` : ''} — dentro do seu teto${limit ? ` de ${limit}` : ''}.`,
  receiptConfirmed: (target) => `Recibo: confirmei “${target}” sozinho (modo automatizar tudo).`,
  soundLabel: 'Som:',
  soundAria: 'Som do navegador',
  soundModes: {
    cloud: { label: 'Som da nuvem', hint: 'Ouvir aqui o som que o navegador da nuvem está tocando.' },
    device: { label: 'Tocar no meu aparelho', hint: 'Abrir o vídeo/música no player oficial, direto no seu aparelho.' },
    off: { label: 'Sem som', hint: 'Não tocar som.' },
  },
  hearCloud: 'Ouvir som da nuvem',
  hearPhone: 'Ouvir no celular',
  connecting: 'Conectando…',
  stopAudio: 'Parar áudio',
  unmute: 'Ativar som',
  mute: 'Mudo',
  volumeAria: 'Volume do som da nuvem',
  playingCloud: 'Tocando o áudio do navegador',
  tapAgain: (label) => `Toque em “${label}” de novo para liberar o som neste aparelho.`,
  audioStopped: (label) => `O áudio parou. Toque em “${label}” para reconectar.`,
  noSound: 'Sem som. Escolha “Som da nuvem” ou “Tocar no meu aparelho” quando quiser ouvir.',
  noPlayer: 'Esta página não tem um player oficial para tocar no seu aparelho. Funciona com YouTube, YouTube Music, Spotify, SoundCloud e Vimeo; nas outras páginas use “Som da nuvem”.',
  playHere: (label) => `Tocar aqui (${label})`,
  playTabNow: 'Tocar o que está na aba agora',
  openInApp: (label) => `Abrir no app do ${label}`,
  closePlayer: 'Fechar player',
  playingDevice: 'Tocando no seu aparelho pelo player oficial. A aba na nuvem foi pausada.',
  pauseUnconfirmed: 'Não consegui confirmar a pausa na nuvem; se ouvir eco, pause o vídeo na tela ao vivo.',
  playerTitle: (label) => `Player oficial do ${label}`,
  expand: 'Expandir',
  collapse: 'Recolher',
  expandAria: 'Expandir o navegador em tela cheia',
  collapseAria: 'Recolher o navegador (Esc)',
  openElsewhere: 'Abrir em outra tela',
  openElsewhereAria: 'Abrir o navegador em outra tela',
  openElsewhereTitle: 'Abre uma página só do navegador, em outra aba',
  payTitle: 'Aprovar ação de pagamento?',
  payLead: 'O navegador parou antes de clicar num botão que pode ',
  payStrong: 'pagar, comprar ou confirmar um pedido',
  payAt: ' em ',
  payTail: '. Nada foi clicado ainda.',
  payApprove: 'Aprovar e clicar',
  reject: 'Recusar',
};

const EN: NavText = {
  status: {
    none: 'Closed', idle: 'Ready', running: 'Working…', paused: 'Paused (you are in control)', waiting: 'Waiting for you',
    done: 'Done', failed: 'Failed', stopped: 'Stopped',
  },
  opening: 'Opening the cloud browser…',
  placeholder: 'The browser shows up here.',
  liveTitle: 'Vertal Navigator live screen',
  lastShotAlt: 'Latest browser screenshot',
  finalShotAlt: 'Final browser screen',
  takeoverNote: 'You are in control: the agent is paused. Sign in by hand if you want; click “Give back to agent” when you are done.',
  steps: 'Agent steps',
  stepsEmpty: 'The agent steps show up here.',
  planning: 'The agent is planning…',
  now: 'Now:',
  code: 'Verification code',
  asked: 'The agent asked',
  answer: 'Answer',
  send: 'Send',
  codeNote: 'The code is typed straight into the site, without going through the AI.',
  totpGen: 'Generating the authenticator 2FA code',
  filling: 'Filling in',
  fromVault: 'from the vault…',
  openBrowser: 'Open browser',
  takeover: 'Take control',
  release: 'Give back to agent',
  close: 'Close (keeps the login)',
  finalPage: 'Final page:',
  liveAria: 'Vertal Navigator live',
  resultAria: 'Browser result',
  checking: 'Checking the browser task…',
  interrupted: 'The browser task was interrupted when the page reloaded. Ask again if you need it.',
  taskDone: 'Task done.',
  taskNotDone: 'The task was not completed.',
  minLabel: 'min',
  creditPerMin: 'credit/min',
  receiptsAria: 'Receipts for automatic actions',
  receiptPaid: (total, store, recurring, source, limit) =>
    `Receipt: I paid ${total}${store ? ` at ${store}` : ''}${recurring ? ' (subscription)' : ''}${source ? ` · ${source}` : ''} — within your limit${limit ? ` of ${limit}` : ''}.`,
  receiptConfirmed: (target) => `Receipt: I confirmed “${target}” on my own (automate everything mode).`,
  soundLabel: 'Sound:',
  soundAria: 'Browser sound',
  soundModes: {
    cloud: { label: 'Cloud sound', hint: 'Hear here the sound the cloud browser is playing.' },
    device: { label: 'Play on my device', hint: 'Open the video/music in the official player, right on your device.' },
    off: { label: 'No sound', hint: "Don't play sound." },
  },
  hearCloud: 'Hear cloud sound',
  hearPhone: 'Listen on my phone',
  connecting: 'Connecting…',
  stopAudio: 'Stop audio',
  unmute: 'Unmute',
  mute: 'Mute',
  volumeAria: 'Cloud sound volume',
  playingCloud: 'Playing the browser audio',
  tapAgain: (label) => `Tap “${label}” again to allow sound on this device.`,
  audioStopped: (label) => `The audio stopped. Tap “${label}” to reconnect.`,
  noSound: 'No sound. Choose “Cloud sound” or “Play on my device” when you want to listen.',
  noPlayer: 'This page has no official player to play on your device. It works with YouTube, YouTube Music, Spotify, SoundCloud and Vimeo; on other pages use “Cloud sound”.',
  playHere: (label) => `Play here (${label})`,
  playTabNow: "Play what's on the tab now",
  openInApp: (label) => `Open in the ${label} app`,
  closePlayer: 'Close player',
  playingDevice: 'Playing on your device with the official player. The cloud tab was paused.',
  pauseUnconfirmed: "I couldn't confirm the pause in the cloud; if you hear an echo, pause the video on the live screen.",
  playerTitle: (label) => `Official ${label} player`,
  expand: 'Expand',
  collapse: 'Collapse',
  expandAria: 'Expand the browser to full screen',
  collapseAria: 'Collapse the browser (Esc)',
  openElsewhere: 'Open in another screen',
  openElsewhereAria: 'Open the browser in another screen',
  openElsewhereTitle: 'Opens a browser-only page in another tab',
  payTitle: 'Approve payment action?',
  payLead: 'The browser stopped before clicking a button that may ',
  payStrong: 'pay, buy or confirm an order',
  payAt: ' on ',
  payTail: '. Nothing has been clicked yet.',
  payApprove: 'Approve and click',
  reject: 'Decline',
};

const ES: NavText = {
  status: {
    none: 'Cerrado', idle: 'Listo', running: 'Trabajando…', paused: 'En pausa (tú tienes el control)', waiting: 'Esperándote',
    done: 'Listo', failed: 'Falló', stopped: 'Detenido',
  },
  opening: 'Abriendo el navegador en la nube…',
  placeholder: 'El navegador aparece aquí.',
  liveTitle: 'Pantalla en vivo de Vertal Navigator',
  lastShotAlt: 'Última captura del navegador',
  finalShotAlt: 'Pantalla final del navegador',
  takeoverNote: 'Tienes el control: el agente está en pausa. Inicia sesión a mano si quieres; haz clic en “Devolver al agente” cuando termines.',
  steps: 'Pasos del agente',
  stepsEmpty: 'Los pasos del agente aparecen aquí.',
  planning: 'El agente está planificando…',
  now: 'Ahora:',
  code: 'Código de verificación',
  asked: 'El agente preguntó',
  answer: 'Respuesta',
  send: 'Enviar',
  codeNote: 'El código se escribe directo en el sitio, sin pasar por la IA.',
  totpGen: 'Generando el código 2FA del autenticador',
  filling: 'Rellenando',
  fromVault: 'desde la bóveda…',
  openBrowser: 'Abrir navegador',
  takeover: 'Tomar el control',
  release: 'Devolver al agente',
  close: 'Cerrar (guarda el inicio de sesión)',
  finalPage: 'Página final:',
  liveAria: 'Vertal Navigator en vivo',
  resultAria: 'Resultado del navegador',
  checking: 'Revisando la tarea del navegador…',
  interrupted: 'La tarea del navegador se interrumpió al recargar la página. Pídela de nuevo si la necesitas.',
  taskDone: 'Tarea completada.',
  taskNotDone: 'La tarea no se completó.',
  minLabel: 'min',
  creditPerMin: 'crédito/min',
  receiptsAria: 'Recibos de las acciones automáticas',
  receiptPaid: (total, store, recurring, source, limit) =>
    `Recibo: pagué ${total}${store ? ` en ${store}` : ''}${recurring ? ' (suscripción)' : ''}${source ? ` · ${source}` : ''} — dentro de tu límite${limit ? ` de ${limit}` : ''}.`,
  receiptConfirmed: (target) => `Recibo: confirmé “${target}” por mi cuenta (modo automatizar todo).`,
  soundLabel: 'Sonido:',
  soundAria: 'Sonido del navegador',
  soundModes: {
    cloud: { label: 'Sonido de la nube', hint: 'Escuchar aquí el sonido que reproduce el navegador en la nube.' },
    device: { label: 'Reproducir en mi dispositivo', hint: 'Abrir el video/música en el reproductor oficial, directo en tu dispositivo.' },
    off: { label: 'Sin sonido', hint: 'No reproducir sonido.' },
  },
  hearCloud: 'Escuchar sonido de la nube',
  hearPhone: 'Escuchar en el celular',
  connecting: 'Conectando…',
  stopAudio: 'Detener audio',
  unmute: 'Activar sonido',
  mute: 'Silenciar',
  volumeAria: 'Volumen del sonido de la nube',
  playingCloud: 'Reproduciendo el audio del navegador',
  tapAgain: (label) => `Toca “${label}” otra vez para permitir el sonido en este dispositivo.`,
  audioStopped: (label) => `El audio se detuvo. Toca “${label}” para reconectar.`,
  noSound: 'Sin sonido. Elige “Sonido de la nube” o “Reproducir en mi dispositivo” cuando quieras escuchar.',
  noPlayer: 'Esta página no tiene un reproductor oficial para tu dispositivo. Funciona con YouTube, YouTube Music, Spotify, SoundCloud y Vimeo; en otras páginas usa “Sonido de la nube”.',
  playHere: (label) => `Reproducir aquí (${label})`,
  playTabNow: 'Reproducir lo que está en la pestaña ahora',
  openInApp: (label) => `Abrir en la app de ${label}`,
  closePlayer: 'Cerrar reproductor',
  playingDevice: 'Reproduciendo en tu dispositivo con el reproductor oficial. La pestaña en la nube se pausó.',
  pauseUnconfirmed: 'No pude confirmar la pausa en la nube; si oyes eco, pausa el video en la pantalla en vivo.',
  playerTitle: (label) => `Reproductor oficial de ${label}`,
  expand: 'Expandir',
  collapse: 'Contraer',
  expandAria: 'Expandir el navegador a pantalla completa',
  collapseAria: 'Contraer el navegador (Esc)',
  openElsewhere: 'Abrir en otra pantalla',
  openElsewhereAria: 'Abrir el navegador en otra pantalla',
  openElsewhereTitle: 'Abre una página solo del navegador, en otra pestaña',
  payTitle: '¿Aprobar acción de pago?',
  payLead: 'El navegador se detuvo antes de hacer clic en un botón que puede ',
  payStrong: 'pagar, comprar o confirmar un pedido',
  payAt: ' en ',
  payTail: '. Todavía no se hizo clic en nada.',
  payApprove: 'Aprobar y hacer clic',
  reject: 'Rechazar',
};

const TEXT: Record<NavLang, NavText> = { pt: PT, en: EN, es: ES };

/** Textos do painel. null/undefined (flag desligada) = os de sempre. */
export function navText(lang?: NavLang | null): NavText {
  return lang ? TEXT[lang] : PT;
}

// ---------------------------------------------------------------------------
// Linhas dos eventos do agente ("Passos do agente")
// ---------------------------------------------------------------------------

export interface NavEventText {
  step: (n: string, goal: string, actions: string) => string;
  analyzing: string;
  askedApproval: (what: string) => string;
  paymentAction: string;
  granted: string;
  /** Recusa: pagamento × envio/confirmação de formulário (navd manda category "write" na 2ª). */
  deniedPayment: string;
  deniedWrite: string;
  question: (q: string) => string;
  fillingSecret: (name: string, host: string) => string;
  credential: string;
  secretFilled: (name: string) => string;
  totp: (name: string, host: string) => string;
  totpFilled: string;
  pageRead: (chars: string) => string;
  takeover: string;
  released: string;
  done: (r: string) => string;
  timeout: string;
}

const EV_PT: NavEventText = {
  step: (n, goal, actions) => `Passo ${n}: ${goal}${actions ? ` (${actions})` : ''}`,
  analyzing: 'analisando a página',
  askedApproval: (what) => `Pediu aprovação para: ${what}`,
  paymentAction: 'ação de pagamento',
  granted: 'Você aprovou a ação.',
  deniedPayment: 'Ação de pagamento recusada.',
  deniedWrite: 'Envio/confirmação recusado: nada foi enviado.',
  question: (q) => `Pergunta: ${q}`,
  fillingSecret: (name, host) => `Preenchendo ${name} do cofre em ${host}`,
  credential: 'credencial',
  secretFilled: (name) => `Credencial ${name} preenchida (o valor não passa pela IA).`,
  totp: (name, host) => `Gerando código 2FA do autenticador (${name}) para ${host}`,
  totpFilled: 'Código 2FA do autenticador digitado (gerado no servidor, sem passar pela IA).',
  pageRead: (chars) => `Lendo o texto da página (${chars} caracteres).`,
  takeover: 'Você assumiu o controle.',
  released: 'Controle devolvido ao agente.',
  done: (r) => `Fim: ${r}`,
  timeout: 'Pedido expirou sem resposta.',
};

const EV_EN: NavEventText = {
  step: (n, goal, actions) => `Step ${n}: ${goal}${actions ? ` (${actions})` : ''}`,
  analyzing: 'analyzing the page',
  askedApproval: (what) => `Asked for approval: ${what}`,
  paymentAction: 'payment action',
  granted: 'You approved the action.',
  deniedPayment: 'Payment action declined.',
  deniedWrite: 'Form submission/confirmation declined: nothing was sent.',
  question: (q) => `Question: ${q}`,
  fillingSecret: (name, host) => `Filling in ${name} from the vault on ${host}`,
  credential: 'credential',
  secretFilled: (name) => `Credential ${name} filled in (the value never goes through the AI).`,
  totp: (name, host) => `Generating the authenticator 2FA code (${name}) for ${host}`,
  totpFilled: 'Authenticator 2FA code typed (generated on the server, never through the AI).',
  pageRead: (chars) => `Reading the page text (${chars} characters).`,
  takeover: 'You took control.',
  released: 'Control given back to the agent.',
  done: (r) => `End: ${r}`,
  timeout: 'The request expired without an answer.',
};

const EV_ES: NavEventText = {
  step: (n, goal, actions) => `Paso ${n}: ${goal}${actions ? ` (${actions})` : ''}`,
  analyzing: 'analizando la página',
  askedApproval: (what) => `Pidió aprobación para: ${what}`,
  paymentAction: 'acción de pago',
  granted: 'Aprobaste la acción.',
  deniedPayment: 'Acción de pago rechazada.',
  deniedWrite: 'Envío/confirmación del formulario rechazado: no se envió nada.',
  question: (q) => `Pregunta: ${q}`,
  fillingSecret: (name, host) => `Rellenando ${name} desde la bóveda en ${host}`,
  credential: 'credencial',
  secretFilled: (name) => `Credencial ${name} rellenada (el valor no pasa por la IA).`,
  totp: (name, host) => `Generando el código 2FA del autenticador (${name}) para ${host}`,
  totpFilled: 'Código 2FA del autenticador escrito (generado en el servidor, sin pasar por la IA).',
  pageRead: (chars) => `Leyendo el texto de la página (${chars} caracteres).`,
  takeover: 'Tomaste el control.',
  released: 'Control devuelto al agente.',
  done: (r) => `Fin: ${r}`,
  timeout: 'La solicitud expiró sin respuesta.',
};

const EV: Record<NavLang, NavEventText> = { pt: EV_PT, en: EV_EN, es: EV_ES };

/** Textos dos eventos (só com idioma: a flag ligada). */
export function navEventText(lang: NavLang): NavEventText {
  return EV[lang];
}
