// Textos (pt/en/es) e preferências locais dos comandos "/" (guia ligado/desligado, alvos dispensados).
export const GUIDE_OFF_KEY = 'vertal-guide-off';
export const GUIDE_DISMISSED_KEY = 'vertal-guide-dismissed';

export const T = {
  pt: {
    keyTitle: 'Guardar chave no cofre',
    keyDesc: 'A chave vai direto para o seu cofre cifrado. Ela não aparece no chat e o agente só vê “conectado”.',
    varName: 'Nome da variável',
    value: 'Chave',
    save: 'Salvar no cofre',
    discard: 'Descartar',
    saved: (n: string, m: string) => `${n} conectado — guardado no cofre (${m}). Pode pedir de novo.`,
    pasted: 'Isso parece uma chave de API. Não enviei para o chat: guarde no cofre ou descarte.',
    helpTitle: 'Comandos',
    helpDesc: 'Digite / na caixa de mensagem para ver e filtrar. Chaves nunca vão para o chat.',
    guideToggle: 'Sugestões do guia',
    guideHint: 'No máximo uma dica por mensagem, nunca bloqueia.',
    connect: 'Conectar',
    notAgain: 'Não sugerir mais',
    unknownTarget: 'Não conheço esse conector. Abri a lista de conectores.',
    vertalAiOn: 'Vertal AI ativada neste projeto. Peça a IA no app e eu conecto sozinho.',
    forgetConfirm: 'Apagar tudo o que a Vertal lembra de você (incluindo as lições)? Não dá para desfazer.',
    forgot: (n: number) => `Esqueci ${n} item(ns).`,
    forgotAll: 'Memória apagada.',
    credits: (n: number) => `Você tem ${n} crédito(s).`,
    noCredits: 'Sem assinatura ativa: veja os planos e recargas.',
    topUp: 'Recarregar',
    needArg: (h: string, n: string) => `Escreva ${h} depois de ${n}.`,
    invalidVar: 'Use letras maiúsculas, números e _ (ex.: STRIPE_SECRET_KEY).',
    webPrompt: (q: string) => `Pesquise na web e me responda com as fontes: ${q}`,
    failed: 'Não deu certo agora. Tente de novo em instantes.',
  },
  en: {
    keyTitle: 'Save key to your vault',
    keyDesc: 'The key goes straight to your encrypted vault. It never shows in the chat and the agent only sees “connected”.',
    varName: 'Variable name',
    value: 'Key',
    save: 'Save to vault',
    discard: 'Discard',
    saved: (n: string, m: string) => `${n} connected — saved in your vault (${m}). You can ask again.`,
    pasted: 'That looks like an API key. I did not send it to the chat: save it in your vault or discard it.',
    helpTitle: 'Commands',
    helpDesc: 'Type / in the message box to see and filter them. Keys never go to the chat.',
    guideToggle: 'Guide suggestions',
    guideHint: 'At most one tip per message, never blocking.',
    connect: 'Connect',
    notAgain: "Don't suggest again",
    unknownTarget: "I don't know that connector. I opened the connector list.",
    vertalAiOn: 'Vertal AI is on for this project. Ask for AI in the app and I wire it up.',
    forgetConfirm: 'Delete everything Vertal remembers about you (including lessons)? This cannot be undone.',
    forgot: (n: number) => `Forgot ${n} item(s).`,
    forgotAll: 'Memory deleted.',
    credits: (n: number) => `You have ${n} credit(s).`,
    noCredits: 'No active plan: see plans and top-ups.',
    topUp: 'Top up',
    needArg: (h: string, n: string) => `Type ${h} after ${n}.`,
    invalidVar: 'Use uppercase letters, numbers and _ (e.g. STRIPE_SECRET_KEY).',
    webPrompt: (q: string) => `Search the web and answer with sources: ${q}`,
    failed: 'That did not work right now. Try again in a moment.',
  },
  es: {
    keyTitle: 'Guardar clave en la bóveda',
    keyDesc: 'La clave va directo a tu bóveda cifrada. No aparece en el chat y el agente solo ve “conectado”.',
    varName: 'Nombre de la variable',
    value: 'Clave',
    save: 'Guardar en la bóveda',
    discard: 'Descartar',
    saved: (n: string, m: string) => `${n} conectado — guardado en la bóveda (${m}). Puedes pedir de nuevo.`,
    pasted: 'Eso parece una clave de API. No la envié al chat: guárdala en la bóveda o descártala.',
    helpTitle: 'Comandos',
    helpDesc: 'Escribe / en el mensaje para verlos y filtrarlos. Las claves nunca van al chat.',
    guideToggle: 'Sugerencias de la guía',
    guideHint: 'Como máximo una sugerencia por mensaje, nunca bloquea.',
    connect: 'Conectar',
    notAgain: 'No sugerir más',
    unknownTarget: 'No conozco ese conector. Abrí la lista de conectores.',
    vertalAiOn: 'Vertal AI activada en este proyecto. Pide IA en la app y la conecto.',
    forgetConfirm: '¿Borrar todo lo que Vertal recuerda de ti (incluidas las lecciones)? No se puede deshacer.',
    forgot: (n: number) => `Olvidé ${n} elemento(s).`,
    forgotAll: 'Memoria borrada.',
    credits: (n: number) => `Tienes ${n} crédito(s).`,
    noCredits: 'Sin plan activo: mira los planes y recargas.',
    topUp: 'Recargar',
    needArg: (h: string, n: string) => `Escribe ${h} después de ${n}.`,
    invalidVar: 'Usa mayúsculas, números y _ (ej.: STRIPE_SECRET_KEY).',
    webPrompt: (q: string) => `Busca en la web y respóndeme con las fuentes: ${q}`,
    failed: 'No funcionó ahora. Inténtalo de nuevo en un momento.',
  },
} as const;

export function readList(key: string): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function guideIsOff(): boolean {
  try {
    return window.localStorage.getItem(GUIDE_OFF_KEY) === 'on';
  } catch {
    return false;
  }
}

