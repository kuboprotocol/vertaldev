// WHATSAPP_NEGOCIO · "Receber mensagens no Vertal Chat" (Conectores → WhatsApp): chamadas e textos da tela.
// O servidor (edge function whatsapp-negocio) decide se a conta tem o recurso; fora da flag → 404 e a seção some.
import { supabase } from '@/integrations/supabase/client'

export type WaLangR = 'pt' | 'en' | 'es'
export interface NegocioHookView { webhookUrl: string; verifyToken: string; phoneNumberId: string; lastEventAt: string | null }
export interface NegocioStatus { token: 'connected' | 'pending' | 'missing'; hook: NegocioHookView | null }
export type NegocioCall<T> = { ok: true; data: T } | { ok: false; code: string; fields?: string[] }

export async function callWhatsAppNegocio<T>(body: Record<string, unknown>): Promise<NegocioCall<T>> {
  let res: { data: unknown; error: unknown }
  try {
    res = await supabase.functions.invoke('whatsapp-negocio', { body })
  } catch {
    return { ok: false, code: 'unreachable' }
  }
  const { data, error } = res ?? { data: null, error: { context: null } }
  if (!error) return { ok: true, data: data as T }
  const ctx = (error as { context?: unknown }).context
  const parsed = ctx && typeof (ctx as Response).json === 'function'
    ? await (ctx as Response).clone().json().catch(() => null) as { error?: string; fields?: string[] } | null
    : null
  return { ok: false, code: parsed?.error ?? 'error', ...(parsed?.fields ? { fields: parsed.fields } : {}) }
}

export const APP_SECRET_PATTERN = /^[A-Za-z0-9]{16,128}$/
export const PHONE_ID_PATTERN = /^\d{5,25}$/

export const RECEIVE_UI: Record<WaLangR, {
  title: string; intro: string; on: string; off: string; phone: string; secret: string; secretHelp: string
  save: string; saving: string; remove: string; url: string; token: string; copy: string; copied: string
  lastEvent: (when: string) => string; noEvent: string; steps: string[]; errors: Record<string, string>; saved: string; removed: string
}> = {
  pt: {
    title: 'Receber mensagens no Vertal Chat',
    intro: 'Com isto, o Vertal Chat lê o que seus clientes mandam para o seu número e responde (você aprova cada resposta). É a API oficial da Meta: sem WhatsApp Web, sem risco de banimento por automação.',
    on: 'Recebendo', off: 'Desligado',
    phone: 'ID do número (Phone number ID)', secret: 'App Secret do seu app na Meta',
    secretHelp: 'Meta for Developers → seu app → Configurações do app → Básico → Chave secreta do app. Fica criptografado no Vertal.',
    save: 'Ligar recebimento', saving: 'Salvando…', remove: 'Desligar recebimento',
    url: 'Endereço do webhook (Callback URL)', token: 'Token de verificação (Verify token)', copy: 'Copiar', copied: 'Copiado',
    lastEvent: (w) => `Último aviso da Meta: ${w}`, noEvent: 'Ainda não chegou nenhum aviso da Meta.',
    steps: [
      'Na Meta: seu app → WhatsApp → Configuração → Webhook → Editar.',
      'Cole o endereço e o token de verificação acima e clique em Verificar e salvar.',
      'Em Campos do webhook, assine "messages".',
      'Mande um "oi" de outro celular para o seu número e peça no Vertal Chat: "o que chegou no WhatsApp?".',
    ],
    errors: { phone_number_id: 'O ID do número tem só dígitos (5 a 25).', app_secret: 'A chave secreta tem letras e números (normalmente 32).', encryption_not_configured: 'O Vertal ainda não pode guardar chaves com segurança. Tente mais tarde.', generic: 'Não foi possível salvar agora.' },
    saved: 'Recebimento ligado. Agora configure o webhook na Meta.', removed: 'Recebimento desligado.',
  },
  en: {
    title: 'Receive messages in Vertal Chat',
    intro: 'Vertal Chat reads what your customers send to your number and replies (you approve each reply). Official Meta API: no WhatsApp Web, no ban risk from automation.',
    on: 'Receiving', off: 'Off',
    phone: 'Phone number ID', secret: 'App Secret of your Meta app',
    secretHelp: 'Meta for Developers → your app → App settings → Basic → App secret. Stored encrypted in Vertal.',
    save: 'Turn on receiving', saving: 'Saving…', remove: 'Turn off receiving',
    url: 'Webhook address (Callback URL)', token: 'Verify token', copy: 'Copy', copied: 'Copied',
    lastEvent: (w) => `Last event from Meta: ${w}`, noEvent: 'No event from Meta yet.',
    steps: [
      'In Meta: your app → WhatsApp → Configuration → Webhook → Edit.',
      'Paste the address and verify token above and click Verify and save.',
      'Under Webhook fields, subscribe to "messages".',
      'Send "hi" from another phone to your number and ask Vertal Chat: "what came in on WhatsApp?".',
    ],
    errors: { phone_number_id: 'The phone number ID has digits only (5 to 25).', app_secret: 'The app secret has letters and numbers (usually 32).', encryption_not_configured: 'Vertal cannot store keys securely yet. Try later.', generic: 'Could not save now.' },
    saved: 'Receiving is on. Now set up the webhook in Meta.', removed: 'Receiving is off.',
  },
  es: {
    title: 'Recibir mensajes en Vertal Chat',
    intro: 'Vertal Chat lee lo que tus clientes envían a tu número y responde (apruebas cada respuesta). API oficial de Meta: sin WhatsApp Web, sin riesgo de bloqueo por automatización.',
    on: 'Recibiendo', off: 'Apagado',
    phone: 'ID del número (Phone number ID)', secret: 'App Secret de tu app en Meta',
    secretHelp: 'Meta for Developers → tu app → Configuración de la app → Básica → Clave secreta. Se guarda cifrada en Vertal.',
    save: 'Activar recepción', saving: 'Guardando…', remove: 'Desactivar recepción',
    url: 'Dirección del webhook (Callback URL)', token: 'Token de verificación (Verify token)', copy: 'Copiar', copied: 'Copiado',
    lastEvent: (w) => `Último aviso de Meta: ${w}`, noEvent: 'Todavía no llegó ningún aviso de Meta.',
    steps: [
      'En Meta: tu app → WhatsApp → Configuración → Webhook → Editar.',
      'Pega la dirección y el token de verificación de arriba y haz clic en Verificar y guardar.',
      'En Campos del webhook, suscribe "messages".',
      'Envía "hola" desde otro teléfono a tu número y pide en Vertal Chat: "¿qué llegó por WhatsApp?".',
    ],
    errors: { phone_number_id: 'El ID del número tiene solo dígitos (5 a 25).', app_secret: 'La clave secreta tiene letras y números (normalmente 32).', encryption_not_configured: 'Vertal todavía no puede guardar claves de forma segura. Intenta más tarde.', generic: 'No se pudo guardar ahora.' },
    saved: 'Recepción activada. Ahora configura el webhook en Meta.', removed: 'Recepción desactivada.',
  },
}
