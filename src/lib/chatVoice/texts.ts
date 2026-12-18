// Vertal Chat · Voz — textos da tela (pt/en/es; outros idiomas usam o inglês), pelo idioma do app.
import { voiceServerLang } from '@/lib/voiceClone/i18n';

const T = {
  pt: {
    listen: 'Ouvir', stop: 'Parar', voice: 'Voz', settingsTitle: 'Voz do Vertal Chat',
    settingsIntro: 'O Vertal Chat pode ler as respostas em voz alta, no idioma da conversa.',
    auto: 'Falar as respostas automaticamente', autoHint: 'Cada resposta nova é lida assim que fica pronta.',
    mine: 'Minha voz', mineNone: 'Você ainda não clonou sua voz.', clone: 'Clonar minha voz', cloneAnother: 'Clonar outra voz',
    presets: 'Vozes prontas', sample: 'Ouvir amostra', browser: 'Voz do navegador', browserHint: 'Grátis e instantânea; som robótico. Usada também como reserva.',
    price: '{c} crédito(s) a cada 1.500 caracteres da resposta. Se falhar, o crédito volta.', priceFree: 'Sem custo para a sua conta.',
    preparing: 'Preparando a voz…', preparingCold: 'Preparando a voz… o motor está ligando (pode levar até 2 min).',
    useBrowserNow: 'Ouvir já com a voz do navegador', playing: 'Falando com {v}', fallback: 'Voz do navegador (reserva)',
    fallbackWhy: 'A voz do Vertal demorou ou falhou; li com a voz do navegador. Crédito devolvido se nada foi ouvido.',
    tapToPlay: 'Toque em Ouvir para tocar o áudio.', noSpeech: 'Este navegador não tem voz para ler em voz alta.',
    truncated: 'Resposta longa: li os primeiros {n} caracteres.', noCredits: 'Créditos insuficientes para a voz. Li com a voz do navegador.',
    synthetic: 'Áudio sintético', engineOff: 'O motor de voz está desligado agora; usando a voz do navegador.', close: 'Fechar',
    voiceOff: 'A voz do Vertal está fora do ar agora e este aparelho não tem voz própria para ler. A resposta continua escrita aqui; tente Ouvir de novo em alguns minutos.',
  },
  en: {
    listen: 'Listen', stop: 'Stop', voice: 'Voice', settingsTitle: 'Vertal Chat voice',
    settingsIntro: 'Vertal Chat can read replies out loud, in the language of the conversation.',
    auto: 'Speak replies automatically', autoHint: 'Each new reply is read as soon as it is ready.',
    mine: 'My voice', mineNone: "You haven't cloned your voice yet.", clone: 'Clone my voice', cloneAnother: 'Clone another voice',
    presets: 'Ready-made voices', sample: 'Play sample', browser: 'Browser voice', browserHint: 'Free and instant; robotic sound. Also used as a backup.',
    price: '{c} credit(s) per 1,500 characters of the reply. Refunded if it fails.', priceFree: 'No cost for your account.',
    preparing: 'Preparing the voice…', preparingCold: 'Preparing the voice… the engine is starting (can take up to 2 min).',
    useBrowserNow: 'Listen now with the browser voice', playing: 'Speaking with {v}', fallback: 'Browser voice (backup)',
    fallbackWhy: 'The Vertal voice was slow or failed, so I read it with the browser voice. Credit refunded if nothing was heard.',
    tapToPlay: 'Tap Listen to play the audio.', noSpeech: 'This browser has no voice to read aloud.',
    truncated: 'Long reply: I read the first {n} characters.', noCredits: 'Not enough credits for the voice. I used the browser voice.',
    synthetic: 'Synthetic audio', engineOff: 'The voice engine is off right now; using the browser voice.', close: 'Close',
    voiceOff: 'The Vertal voice is down right now and this device has no voice of its own to read aloud. The reply is still written here; try Listen again in a few minutes.',
  },
  es: {
    listen: 'Escuchar', stop: 'Detener', voice: 'Voz', settingsTitle: 'Voz de Vertal Chat',
    settingsIntro: 'Vertal Chat puede leer las respuestas en voz alta, en el idioma de la conversación.',
    auto: 'Leer las respuestas automáticamente', autoHint: 'Cada respuesta nueva se lee en cuanto está lista.',
    mine: 'Mi voz', mineNone: 'Todavía no clonaste tu voz.', clone: 'Clonar mi voz', cloneAnother: 'Clonar otra voz',
    presets: 'Voces listas', sample: 'Escuchar muestra', browser: 'Voz del navegador', browserHint: 'Gratis e instantánea; suena robótica. También se usa como respaldo.',
    price: '{c} crédito(s) cada 1.500 caracteres de la respuesta. Si falla, se devuelve.', priceFree: 'Sin costo para tu cuenta.',
    preparing: 'Preparando la voz…', preparingCold: 'Preparando la voz… el motor está arrancando (puede tardar hasta 2 min).',
    useBrowserNow: 'Escuchar ya con la voz del navegador', playing: 'Hablando con {v}', fallback: 'Voz del navegador (respaldo)',
    fallbackWhy: 'La voz de Vertal tardó o falló; la leí con la voz del navegador. Crédito devuelto si no se escuchó nada.',
    tapToPlay: 'Toca Escuchar para reproducir el audio.', noSpeech: 'Este navegador no tiene voz para leer en voz alta.',
    truncated: 'Respuesta larga: leí los primeros {n} caracteres.', noCredits: 'Créditos insuficientes para la voz. Usé la voz del navegador.',
    synthetic: 'Audio sintético', engineOff: 'El motor de voz está apagado ahora; uso la voz del navegador.', close: 'Cerrar',
    voiceOff: 'La voz de Vertal está caída ahora y este dispositivo no tiene voz propia para leer. La respuesta sigue escrita aquí; prueba Escuchar de nuevo en unos minutos.',
  },
} as const;

export type ChatVoiceTextKey = keyof (typeof T)['pt'];
export function chatVoiceUiLang(): 'pt' | 'en' | 'es' {
  return voiceServerLang();
}
export function tv(key: ChatVoiceTextKey, vars: Record<string, string | number> = {}, lang = chatVoiceUiLang()): string {
  let s: string = T[lang][key] ?? T.pt[key];
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}
