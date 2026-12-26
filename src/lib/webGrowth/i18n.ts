// Crescer na internet · textos fixos da tela e do chat (pt/en/es; outros idiomas caem para inglês na interface,
// mas os rascunhos saem no idioma do usuário pelo modelo). Linguagem simples, sem jargão.
import type { UiLang } from '../../../supabase/functions/_shared/webGrowth/core';

export const GROWTH_UI = {
  pt: {
    title: 'Crescer na internet',
    lead: 'O radar acha conversas do seu nicho que estão indo bem agora. Você escolhe o que responder e o que postar. Nada sai sem você aprovar.',
    setup: 'Seu nicho', niche: 'Do que você fala', topics: 'Tópicos (separe por vírgula)', voice: 'Seu jeito de escrever', langs: 'Idiomas (ex.: pt-BR, en)',
    channels: 'Onde crescer', watch: 'Contas do X para acompanhar (sem @)', handleX: 'Seu @ no X', site: 'Seu site', goalFollowers: 'Meta de seguidores', goalDate: 'Até quando',
    repliesPerDay: 'Respostas por dia (teto)', save: 'Salvar', saved: 'Salvo.',
    radar: 'Rodar o radar', running: 'Lendo…', opportunities: 'Oportunidades', none: 'Nada fora da curva agora. Tente outros tópicos ou volte mais tarde.',
    angles: 'Ângulos', approveOpen: 'Aprovar e abrir para postar', copyOpen: 'Aprovar, copiar e abrir', skip: 'Pular', markSent: 'Já postei', draft: 'Escrever ângulos',
    why: 'Por que apareceu', score: 'Força', today: 'Hoje', of: 'de', replies: 'respostas',
    posts: 'Posts próprios', makeDrafts: 'Escrever rascunhos', publish: 'Publicar', publishBrowser: 'Publicar pelo navegador', sources: 'Fontes',
    articles: 'Ideias para o seu site', makeArticles: 'Achar ideias de artigo',
    report: 'Relatório', readMetrics: 'Ler minhas métricas no X', paste: 'Colar números de um post', pasteUrl: 'Link do post', pasteText: 'Ex.: 1.240 impressões, 33 curtidas, 9 salvos', add: 'Guardar',
    nightly: 'Lembrete do relatório toda noite', nightlyDone: 'Lembrete criado no Agendador.', squad: 'Chamar o Esquadrão de Marketing com estes dados',
    real: 'Real', simulated: 'Simulado', planned: 'Depende de outra liberação', read: 'Lê', publishS: 'Publica', measure: 'Mede',
    confirmPublish: 'Publicar este texto agora na sua conta?', confirmReply: 'Aprovar esta resposta? Você mesmo vai postar no link que abre.',
    safety: 'Sem seguidores falsos, sem bots, sem várias contas. Respostas são suas, uma por autor por dia.',
    notEnabled: 'Esta tela ainda não está liberada para a sua conta.',
    login: 'O Navigator pediu login nessa rede. Entre pelo Navigator e rode de novo.',
  },
  en: {
    title: 'Grow online',
    lead: 'The radar finds conversations in your niche that are doing well right now. You choose what to reply to and what to post. Nothing goes out without your approval.',
    setup: 'Your niche', niche: 'What you talk about', topics: 'Topics (comma separated)', voice: 'How you write', langs: 'Languages (e.g. en, pt-BR)',
    channels: 'Where to grow', watch: 'X accounts to follow (no @)', handleX: 'Your X handle', site: 'Your website', goalFollowers: 'Follower goal', goalDate: 'By when',
    repliesPerDay: 'Replies per day (cap)', save: 'Save', saved: 'Saved.',
    radar: 'Run the radar', running: 'Reading…', opportunities: 'Opportunities', none: 'Nothing above the curve right now. Try other topics or come back later.',
    angles: 'Angles', approveOpen: 'Approve and open to post', copyOpen: 'Approve, copy and open', skip: 'Skip', markSent: 'I posted it', draft: 'Write angles',
    why: 'Why it showed up', score: 'Strength', today: 'Today', of: 'of', replies: 'replies',
    posts: 'Your own posts', makeDrafts: 'Write drafts', publish: 'Publish', publishBrowser: 'Publish via browser', sources: 'Sources',
    articles: 'Ideas for your website', makeArticles: 'Find article ideas',
    report: 'Report', readMetrics: 'Read my X metrics', paste: 'Paste numbers from a post', pasteUrl: 'Post link', pasteText: 'E.g. 1,240 impressions, 33 likes, 9 bookmarks', add: 'Save',
    nightly: 'Nightly report reminder', nightlyDone: 'Reminder created in the Scheduler.', squad: 'Call the Marketing Squad with this data',
    real: 'Real', simulated: 'Simulated', planned: 'Needs another release', read: 'Reads', publishS: 'Publishes', measure: 'Measures',
    confirmPublish: 'Publish this text now on your account?', confirmReply: 'Approve this reply? You post it yourself on the link that opens.',
    safety: 'No fake followers, no bots, no multiple accounts. Replies are yours, one per author per day.',
    notEnabled: 'This page is not enabled for your account yet.',
    login: 'The Navigator asked for a login on this network. Sign in through the Navigator and run it again.',
  },
  es: {
    title: 'Crecer en internet',
    lead: 'El radar encuentra conversaciones de tu nicho que van bien ahora. Tú eliges qué responder y qué publicar. Nada sale sin tu aprobación.',
    setup: 'Tu nicho', niche: 'De qué hablas', topics: 'Temas (separados por coma)', voice: 'Cómo escribes', langs: 'Idiomas (ej.: es, en)',
    channels: 'Dónde crecer', watch: 'Cuentas de X a seguir (sin @)', handleX: 'Tu @ en X', site: 'Tu sitio', goalFollowers: 'Meta de seguidores', goalDate: 'Para cuándo',
    repliesPerDay: 'Respuestas por día (tope)', save: 'Guardar', saved: 'Guardado.',
    radar: 'Correr el radar', running: 'Leyendo…', opportunities: 'Oportunidades', none: 'Nada fuera de lo normal ahora. Prueba otros temas o vuelve más tarde.',
    angles: 'Ángulos', approveOpen: 'Aprobar y abrir para publicar', copyOpen: 'Aprobar, copiar y abrir', skip: 'Saltar', markSent: 'Ya lo publiqué', draft: 'Escribir ángulos',
    why: 'Por qué apareció', score: 'Fuerza', today: 'Hoy', of: 'de', replies: 'respuestas',
    posts: 'Tus posts', makeDrafts: 'Escribir borradores', publish: 'Publicar', publishBrowser: 'Publicar por el navegador', sources: 'Fuentes',
    articles: 'Ideas para tu sitio', makeArticles: 'Buscar ideas de artículos',
    report: 'Informe', readMetrics: 'Leer mis métricas en X', paste: 'Pegar números de un post', pasteUrl: 'Enlace del post', pasteText: 'Ej.: 1.240 impresiones, 33 me gusta, 9 guardados', add: 'Guardar',
    nightly: 'Recordatorio del informe cada noche', nightlyDone: 'Recordatorio creado en el Programador.', squad: 'Llamar al Escuadrón de Marketing con estos datos',
    real: 'Real', simulated: 'Simulado', planned: 'Depende de otra habilitación', read: 'Lee', publishS: 'Publica', measure: 'Mide',
    confirmPublish: '¿Publicar este texto ahora en tu cuenta?', confirmReply: '¿Aprobar esta respuesta? Tú la publicas en el enlace que se abre.',
    safety: 'Sin seguidores falsos, sin bots, sin varias cuentas. Las respuestas son tuyas, una por autor por día.',
    notEnabled: 'Esta página aún no está habilitada para tu cuenta.',
    login: 'El Navigator pidió iniciar sesión en esta red. Entra por el Navigator y vuelve a correrlo.',
  },
} as const satisfies Record<UiLang, Record<string, string>>;

export type GrowthUiText = (typeof GROWTH_UI)['pt'];

const REASONS: Record<UiLang, Record<string, string>> = {
  pt: { abnormal: 'muito acima do normal', above_median: 'acima da média', high_bookmark_rate: 'muita gente salvando', bookmarks: 'salvamentos', open_conversation: 'conversa aberta', fresh: 'recente', mid_size_author: 'autor de porte médio', on_topic: 'no seu tema', question: 'é uma pergunta' },
  en: { abnormal: 'far above normal', above_median: 'above average', high_bookmark_rate: 'many bookmarks', bookmarks: 'bookmarks', open_conversation: 'open conversation', fresh: 'fresh', mid_size_author: 'mid-size author', on_topic: 'on your topic', question: 'a question' },
  es: { abnormal: 'muy por encima de lo normal', above_median: 'sobre el promedio', high_bookmark_rate: 'muchos guardados', bookmarks: 'guardados', open_conversation: 'conversación abierta', fresh: 'reciente', mid_size_author: 'autor mediano', on_topic: 'en tu tema', question: 'es una pregunta' },
};

export function reasonLabel(lang: UiLang, r: string): string {
  return REASONS[lang][r] ?? r;
}

const ERR: Record<UiLang, Record<string, string>> = {
  pt: {
    not_found: GROWTH_UI.pt.notEnabled, setup_required: 'Configure seu nicho primeiro.', daily_reply_cap: 'Teto de respostas de hoje atingido.', author_cap: 'Você já respondeu esse autor hoje.',
    already_replied: 'Você já respondeu esse post.', duplicate_text: 'Esse texto já foi usado. Mude um pouco.', too_long: 'Texto longo demais para a rede.', too_many_mentions: 'No máximo 2 @.',
    too_many_hashtags: 'No máximo 2 hashtags.', link_only_reply: 'Em comunidade, link sozinho parece spam. Explique antes.', forbidden_growth: 'Isso é crescimento falso; não faço.',
    daily_post_cap: 'Teto de posts de hoje nessa rede atingido.', radar_rate_limited: 'Muitas rodadas nesta hora. Tente daqui a pouco.', insufficient_credits: 'Créditos insuficientes.',
    login_required: GROWTH_UI.pt.login, challenge: GROWTH_UI.pt.login, handle_required: 'Informe o seu @ no X.', navigator_unavailable: 'O Navigator não está disponível agora.',
    not_connected: 'Essa rede não está conectada em Conectores.', no_numbers: 'Não achei números no texto.', invalid_model_output: 'A IA não devolveu um rascunho válido. Tente de novo.',
    indexnow_key_not_found: 'A chave do IndexNow não está publicada no seu site.', generic: 'Não deu certo agora.',
  },
  en: {
    not_found: GROWTH_UI.en.notEnabled, setup_required: 'Set up your niche first.', daily_reply_cap: 'Today’s reply cap is reached.', author_cap: 'You already replied to this author today.',
    already_replied: 'You already replied to this post.', duplicate_text: 'This text was already used. Change it a little.', too_long: 'Too long for this network.', too_many_mentions: 'At most 2 mentions.',
    too_many_hashtags: 'At most 2 hashtags.', link_only_reply: 'In communities a bare link looks like spam. Explain first.', forbidden_growth: 'That is fake growth; I will not do it.',
    daily_post_cap: 'Today’s post cap for this network is reached.', radar_rate_limited: 'Too many runs this hour. Try again soon.', insufficient_credits: 'Not enough credits.',
    login_required: GROWTH_UI.en.login, challenge: GROWTH_UI.en.login, handle_required: 'Add your X handle.', navigator_unavailable: 'The Navigator is not available right now.',
    not_connected: 'This network is not connected in Connectors.', no_numbers: 'No numbers found in the text.', invalid_model_output: 'The AI did not return a valid draft. Try again.',
    indexnow_key_not_found: 'The IndexNow key is not published on your site.', generic: 'That did not work right now.',
  },
  es: {
    not_found: GROWTH_UI.es.notEnabled, setup_required: 'Configura tu nicho primero.', daily_reply_cap: 'Llegaste al tope de respuestas de hoy.', author_cap: 'Ya respondiste a este autor hoy.',
    already_replied: 'Ya respondiste este post.', duplicate_text: 'Ese texto ya se usó. Cámbialo un poco.', too_long: 'Demasiado largo para esta red.', too_many_mentions: 'Máximo 2 menciones.',
    too_many_hashtags: 'Máximo 2 hashtags.', link_only_reply: 'En comunidades un enlace solo parece spam. Explica antes.', forbidden_growth: 'Eso es crecimiento falso; no lo hago.',
    daily_post_cap: 'Llegaste al tope de posts de hoy en esta red.', radar_rate_limited: 'Demasiadas rondas en esta hora. Intenta pronto.', insufficient_credits: 'Créditos insuficientes.',
    login_required: GROWTH_UI.es.login, challenge: GROWTH_UI.es.login, handle_required: 'Agrega tu @ de X.', navigator_unavailable: 'El Navigator no está disponible ahora.',
    not_connected: 'Esta red no está conectada en Conectores.', no_numbers: 'No encontré números en el texto.', invalid_model_output: 'La IA no devolvió un borrador válido. Intenta de nuevo.',
    indexnow_key_not_found: 'La clave de IndexNow no está publicada en tu sitio.', generic: 'No funcionó ahora.',
  },
};

export function growthError(lang: UiLang, code: unknown): string {
  const c = String(code ?? '');
  return ERR[lang][c] ?? ERR[lang].generic;
}
