// NEGOCIO_AUTOMACOES · tela "Automações" (Conectores → WhatsApp): chamadas e textos. O servidor (edge function
// whatsapp-negocio) decide se a conta tem o recurso; fora da flag → 404 e a seção some.
import { callWhatsAppNegocio, type WaLangR } from '@/lib/whatsappNegocio/receive'

export interface AutoSettings {
  auto_reply: boolean
  instructions: string
  daily_limit: number
  sheet_spreadsheet_id: string | null
  sheet_worksheet_id: string | null
  booking: boolean
  booking_minutes: number
  timezone: string
}
export interface Booking {
  id: string; channel: 'whatsapp' | 'telegram'; contact_id: string; display_name: string | null
  starts_at: string; ends_at: string; title: string; request_text: string | null; status: 'pending' | 'confirmed' | 'declined'
}
export interface AutoStatus {
  settings: AutoSettings
  usedToday: number
  telegram: { username: string; lastEventAt: string | null } | null
  connections: Array<{ app_key: string; status: string }>
  bookings: Booking[]
}

export const callAutomacoes = callWhatsAppNegocio

export const TELEGRAM_TOKEN_PATTERN = /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/

export function connState(conns: AutoStatus['connections'], app: string): 'connected' | 'pending' | 'missing' {
  const mine = conns.filter((c) => c.app_key === app)
  if (mine.some((c) => c.status === 'connected')) return 'connected'
  return mine.length ? 'pending' : 'missing'
}

type T = {
  title: string; intro: string; save: string; saving: string; saved: string
  reply: { title: string; on: string; instructions: string; instructionsHelp: string; limit: string; used: (n: number, max: number) => string; cost: string }
  sheet: { title: string; help: string; load: string; pick: string; pickTab: string; none: string; notConnected: string; clear: string }
  booking: { title: string; on: string; minutes: string; help: string; empty: string; confirm: string; decline: string; confirmed: string; declined: string; notNotified: string }
  summary: { title: string; help: string; prompt: string; copy: string; copied: string }
  telegram: { title: string; help: string; token: string; connect: string; connecting: string; disconnect: string; connected: (u: string) => string; botfather: string }
  meta: { title: string; help: string; connected: string; pending: string; missing: string }
  errors: Record<string, string>
}

export const AUTO_UI: Record<WaLangR, T> = {
  pt: {
    title: 'Automações', intro: 'Tudo pelas APIs oficiais (Meta, Telegram e Google). Nada de robô no navegador.',
    save: 'Salvar automações', saving: 'Salvando…', saved: 'Automações salvas.',
    reply: {
      title: 'Resposta automática', on: 'Responder sozinho no WhatsApp e no Telegram',
      instructions: 'Informações do seu negócio', instructionsHelp: 'O que a IA pode dizer: horários, endereço, preços, como pagar. Ela não inventa o que não estiver aqui e chama você quando não souber.',
      limit: 'Limite de respostas por dia', used: (n, max) => `Hoje: ${n} de ${max}.`, cost: 'Cada resposta usa 1 crédito do Vertal. No WhatsApp, a Meta pode cobrar a conversa.',
    },
    sheet: {
      title: 'Contatos na Planilha Google', help: 'Cada contato novo vira uma linha: data, canal, nome, número e a primeira mensagem.',
      load: 'Escolher planilha', pick: 'Planilha', pickTab: 'Aba', none: 'Desligado', notConnected: 'Conecte o Google Sheets em Conectores primeiro.', clear: 'Desligar',
    },
    booking: {
      title: 'Pedidos de horário', on: 'Quando o cliente pedir dia e hora, anotar o pedido para eu confirmar', minutes: 'Duração (minutos)',
      help: 'A IA responde que vai confirmar. Você confirma aqui: o evento vai para o Google Agenda (se o Gmail conectado tem agenda) ou para a agenda do Vertal, e o cliente recebe o aviso.',
      empty: 'Nenhum pedido ainda.', confirm: 'Confirmar', decline: 'Recusar', confirmed: 'Confirmado', declined: 'Recusado',
      notNotified: 'Feito, mas o aviso não saiu (no WhatsApp, passou de 24 h: mande um template pelo Vertal Chat).',
    },
    summary: {
      title: 'Resumo diário', help: 'O Agendador do Vertal Chat manda o resumo todo dia. Peça assim no Vertal Chat:',
      prompt: 'Todo dia às 8h, me mande um resumo do que chegou no WhatsApp, no Telegram e no meu e-mail, com o que precisa de resposta.',
      copy: 'Copiar pedido', copied: 'Copiado. Cole no Vertal Chat.',
    },
    telegram: {
      title: 'Bot do Telegram', help: 'Crie um bot no @BotFather (/newbot), copie o token e cole aqui. O Vertal liga o webhook sozinho.',
      token: 'Token do bot', connect: 'Conectar bot', connecting: 'Conectando…', disconnect: 'Desconectar', connected: (u) => `Conectado: @${u}`,
      botfather: 'Abrir o @BotFather',
    },
    meta: {
      title: 'Instagram e Facebook', help: 'Publicar e ler mensagens usa a Graph API oficial pelo Vertal Fluxos. A Meta exige um app aprovado (revisão) para mensagens do Instagram.',
      connected: 'Conectado', pending: 'Conexão pela metade', missing: 'Não conectado',
    },
    errors: {
      instructions: 'O texto passou de 4.000 caracteres.', instructions_required: 'Escreva as informações do negócio para ligar a resposta automática.',
      daily_limit: 'Use um limite entre 1 e 500.', booking_minutes: 'Use de 15 a 480 minutos.', booking_needs_auto_reply: 'Os pedidos de horário precisam da resposta automática ligada.',
      sheet: 'Escolha a planilha e a aba.', timezone: 'Fuso horário inválido.', token: 'Esse não parece um token do BotFather (123456:ABC…).',
      telegram_token_invalid: 'O Telegram não aceitou esse token.', telegram_webhook_failed: 'O Telegram não aceitou o webhook. Tente de novo.',
      already_decided: 'Esse pedido já foi respondido.', generic: 'Não foi possível agora. Tente de novo.',
    },
  },
  en: {
    title: 'Automations', intro: 'All through official APIs (Meta, Telegram and Google). No browser bots.',
    save: 'Save automations', saving: 'Saving…', saved: 'Automations saved.',
    reply: {
      title: 'Auto-reply', on: 'Reply on my own on WhatsApp and Telegram',
      instructions: 'About your business', instructionsHelp: 'What the AI may say: hours, address, prices, how to pay. It does not make up anything missing here and hands over to you when unsure.',
      limit: 'Replies per day', used: (n, max) => `Today: ${n} of ${max}.`, cost: 'Each reply uses 1 Vertal credit. On WhatsApp, Meta may charge for the conversation.',
    },
    sheet: {
      title: 'Contacts in Google Sheets', help: 'Each new contact becomes a row: date, channel, name, number and the first message.',
      load: 'Choose spreadsheet', pick: 'Spreadsheet', pickTab: 'Tab', none: 'Off', notConnected: 'Connect Google Sheets in Connectors first.', clear: 'Turn off',
    },
    booking: {
      title: 'Booking requests', on: 'When a customer asks for a day and time, save the request for me to confirm', minutes: 'Length (minutes)',
      help: 'The AI says it will confirm. You confirm here: the event goes to Google Calendar (if the connected Gmail has calendar access) or to the Vertal calendar, and the customer is notified.',
      empty: 'No requests yet.', confirm: 'Confirm', decline: 'Decline', confirmed: 'Confirmed', declined: 'Declined',
      notNotified: 'Done, but the notice did not go out (on WhatsApp, 24 h have passed: send a template from Vertal Chat).',
    },
    summary: {
      title: 'Daily summary', help: 'The Vertal Chat Scheduler sends the summary every day. Ask Vertal Chat like this:',
      prompt: 'Every day at 8am, send me a summary of what came in on WhatsApp, Telegram and my email, with what needs a reply.',
      copy: 'Copy request', copied: 'Copied. Paste it in Vertal Chat.',
    },
    telegram: {
      title: 'Telegram bot', help: 'Create a bot with @BotFather (/newbot), copy the token and paste it here. Vertal sets the webhook for you.',
      token: 'Bot token', connect: 'Connect bot', connecting: 'Connecting…', disconnect: 'Disconnect', connected: (u) => `Connected: @${u}`,
      botfather: 'Open @BotFather',
    },
    meta: {
      title: 'Instagram and Facebook', help: 'Posting and reading messages uses the official Graph API through Vertal Fluxos. Meta requires an approved app (review) for Instagram messages.',
      connected: 'Connected', pending: 'Half connected', missing: 'Not connected',
    },
    errors: {
      instructions: 'The text is over 4,000 characters.', instructions_required: 'Write about your business to turn on auto-reply.',
      daily_limit: 'Use a limit from 1 to 500.', booking_minutes: 'Use 15 to 480 minutes.', booking_needs_auto_reply: 'Booking requests need auto-reply on.',
      sheet: 'Choose the spreadsheet and the tab.', timezone: 'Invalid time zone.', token: 'That does not look like a BotFather token (123456:ABC…).',
      telegram_token_invalid: 'Telegram did not accept this token.', telegram_webhook_failed: 'Telegram did not accept the webhook. Try again.',
      already_decided: 'This request was already answered.', generic: 'Could not do it now. Try again.',
    },
  },
  es: {
    title: 'Automatizaciones', intro: 'Todo por APIs oficiales (Meta, Telegram y Google). Nada de robots en el navegador.',
    save: 'Guardar automatizaciones', saving: 'Guardando…', saved: 'Automatizaciones guardadas.',
    reply: {
      title: 'Respuesta automática', on: 'Responder solo en WhatsApp y Telegram',
      instructions: 'Información de tu negocio', instructionsHelp: 'Lo que la IA puede decir: horarios, dirección, precios, cómo pagar. No inventa lo que no esté aquí y te avisa cuando no sabe.',
      limit: 'Respuestas por día', used: (n, max) => `Hoy: ${n} de ${max}.`, cost: 'Cada respuesta usa 1 crédito de Vertal. En WhatsApp, Meta puede cobrar la conversación.',
    },
    sheet: {
      title: 'Contactos en Google Sheets', help: 'Cada contacto nuevo es una fila: fecha, canal, nombre, número y el primer mensaje.',
      load: 'Elegir hoja', pick: 'Hoja de cálculo', pickTab: 'Pestaña', none: 'Apagado', notConnected: 'Conecta Google Sheets en Conectores primero.', clear: 'Apagar',
    },
    booking: {
      title: 'Pedidos de horario', on: 'Cuando el cliente pida día y hora, guardar el pedido para que yo confirme', minutes: 'Duración (minutos)',
      help: 'La IA responde que va a confirmar. Tú confirmas aquí: el evento va a Google Calendar (si el Gmail conectado tiene agenda) o a la agenda de Vertal, y el cliente recibe el aviso.',
      empty: 'Ningún pedido aún.', confirm: 'Confirmar', decline: 'Rechazar', confirmed: 'Confirmado', declined: 'Rechazado',
      notNotified: 'Hecho, pero el aviso no salió (en WhatsApp pasaron 24 h: envía una plantilla desde Vertal Chat).',
    },
    summary: {
      title: 'Resumen diario', help: 'El Programador de Vertal Chat envía el resumen cada día. Pídelo así en Vertal Chat:',
      prompt: 'Todos los días a las 8h, envíame un resumen de lo que llegó por WhatsApp, Telegram y mi correo, con lo que necesita respuesta.',
      copy: 'Copiar pedido', copied: 'Copiado. Pégalo en Vertal Chat.',
    },
    telegram: {
      title: 'Bot de Telegram', help: 'Crea un bot en @BotFather (/newbot), copia el token y pégalo aquí. Vertal configura el webhook.',
      token: 'Token del bot', connect: 'Conectar bot', connecting: 'Conectando…', disconnect: 'Desconectar', connected: (u) => `Conectado: @${u}`,
      botfather: 'Abrir @BotFather',
    },
    meta: {
      title: 'Instagram y Facebook', help: 'Publicar y leer mensajes usa la Graph API oficial por Vertal Fluxos. Meta exige una app aprobada (revisión) para mensajes de Instagram.',
      connected: 'Conectado', pending: 'Conexión a medias', missing: 'No conectado',
    },
    errors: {
      instructions: 'El texto supera 4.000 caracteres.', instructions_required: 'Escribe la información del negocio para activar la respuesta automática.',
      daily_limit: 'Usa un límite entre 1 y 500.', booking_minutes: 'Usa de 15 a 480 minutos.', booking_needs_auto_reply: 'Los pedidos de horario necesitan la respuesta automática activada.',
      sheet: 'Elige la hoja y la pestaña.', timezone: 'Zona horaria inválida.', token: 'Eso no parece un token de BotFather (123456:ABC…).',
      telegram_token_invalid: 'Telegram no aceptó ese token.', telegram_webhook_failed: 'Telegram no aceptó el webhook. Inténtalo de nuevo.',
      already_decided: 'Ese pedido ya fue respondido.', generic: 'No se pudo ahora. Inténtalo de nuevo.',
    },
  },
}
