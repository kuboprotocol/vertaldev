// Textos da subpágina Dona Maria Pix (pt-BR, en, es). Idioma: ?lang= → navegador (mesma regra do Mobile Studio).
export type DmLang = 'pt' | 'en' | 'es'

export function dmLang(hint: string | null | undefined): DmLang {
  const s = (hint ?? '').toLowerCase()
  if (s.startsWith('es')) return 'es'
  if (s.startsWith('en')) return 'en'
  return 'pt'
}

export interface DmTexts {
  greeting: (name?: string) => string
  placeholder: string
  disclaimer: string
  payTitle: string
  payHint: string
  connected: string
  notConnected: string
  testMode: string
  connect: string
  chosen: string
  choose: string
  publishTitle: string
  publishHint: string
  demo: string
  /** Maria Pay principal / outros opcionais. */
  main: string
  optional: string
  promoTitle: string
  promoText: string
  /** Subpágina com o app real (iframe). */
  frameTitle: string
  back: string
  openNewTab: string
  brazilOnly: string
  cookiesBlocked: string
  starters: Array<{ label: string; text: string }>
  suggestions: Array<{ title: string; text: string }>
}

const pt: DmTexts = {
  greeting: (name) => (name ? `Oi, ${name}! Eu sou a Dona Maria Pix.` : 'Oi! Eu sou a Dona Maria Pix.') + ' O que você vende?',
  placeholder: 'Escreva do seu jeito. Ex.: vendo bolo, quero loja de roupa…',
  disclaimer: 'A Dona Maria Pix pode errar. Confira os preços antes de publicar. Cada criação usa os créditos da ferramenta.',
  payTitle: 'Receber pagamentos',
  payHint: 'Escolha por onde o dinheiro entra. Você pode trocar quando quiser.',
  connected: 'Conectado',
  notConnected: 'Não conectado',
  testMode: 'Modo Teste',
  connect: 'Conectar',
  chosen: 'Em uso',
  choose: 'Usar este',
  publishTitle: 'Publicar a loja',
  publishHint: 'A loja vai para a internet pelo botão Publicar do Vertal.',
  demo: 'Ver exemplo pronto',
  main: 'principal',
  optional: 'opcional',
  promoTitle: 'Dona Maria Pix',
  promoText: 'O app da Dona Maria aqui dentro: loja, Pix e boleto conversando. Por enquanto, só para quem mora no Brasil.',
  frameTitle: 'Dona Maria Pix',
  back: 'Voltar',
  openNewTab: 'Abrir em nova aba',
  brazilOnly: 'Por enquanto, disponível apenas para quem mora no Brasil.',
  cookiesBlocked: 'Seu navegador não deixou o app guardar o login aqui dentro. Abra em nova aba para usar.',
  starters: [
    { label: 'Loja de comida', text: 'Eu vendo comida caseira: ' },
    { label: 'Loja de roupas', text: 'Eu vendo roupas: ' },
    { label: 'Artesanato', text: 'Eu faço artesanato: ' },
    { label: 'Serviços', text: 'Eu presto serviço de ' },
  ],
  suggestions: [
    { title: 'Bolos e doces', text: 'Eu vendo bolos caseiros. Bolo de cenoura R$ 25, bolo de chocolate R$ 30 e brigadeiro R$ 2.' },
    { title: 'Marmitas', text: 'Eu vendo marmitas: marmita P R$ 18, marmita G R$ 24, suco R$ 6.' },
    { title: 'Roupas', text: 'Eu vendo roupas: camiseta R$ 49, calça jeans R$ 119, boné R$ 39.' },
    { title: 'Manicure', text: 'Eu sou manicure: pé e mão R$ 50, só mão R$ 30, esmaltação em gel R$ 70.' },
  ],
}

const en: DmTexts = {
  greeting: (name) => (name ? `Hi, ${name}! I'm Dona Maria Pix.` : "Hi! I'm Dona Maria Pix.") + ' What do you sell?',
  placeholder: 'Write it your way. E.g.: I sell cakes, I want a clothing store…',
  disclaimer: 'Dona Maria Pix can make mistakes. Check the prices before you publish. Each creation uses the tool credits.',
  payTitle: 'Get paid',
  payHint: 'Choose where the money comes in. You can change it any time.',
  connected: 'Connected',
  notConnected: 'Not connected',
  testMode: 'Test mode',
  connect: 'Connect',
  chosen: 'In use',
  choose: 'Use this one',
  publishTitle: 'Publish the store',
  publishHint: 'The store goes online through the Vertal Publish button.',
  demo: 'See a finished example',
  main: 'main',
  optional: 'optional',
  promoTitle: 'Dona Maria Pix',
  promoText: 'The Dona Maria app right here: store, Pix and boleto by chatting. For now, only for people living in Brazil.',
  frameTitle: 'Dona Maria Pix',
  back: 'Back',
  openNewTab: 'Open in a new tab',
  brazilOnly: 'For now, available only to people living in Brazil.',
  cookiesBlocked: 'Your browser did not let the app keep you signed in here. Open it in a new tab to use it.',
  starters: [
    { label: 'Food store', text: 'I sell homemade food: ' },
    { label: 'Clothing store', text: 'I sell clothes: ' },
    { label: 'Crafts', text: 'I make crafts: ' },
    { label: 'Services', text: 'I offer ' },
  ],
  suggestions: [
    { title: 'Cakes and sweets', text: 'I sell homemade cakes. Carrot cake R$ 25, chocolate cake R$ 30 and brigadeiro R$ 2.' },
    { title: 'Lunch boxes', text: 'I sell lunch boxes: small R$ 18, large R$ 24, juice R$ 6.' },
    { title: 'Clothes', text: 'I sell clothes: T-shirt R$ 49, jeans R$ 119, cap R$ 39.' },
    { title: 'Nails', text: "I'm a manicurist: hands and feet R$ 50, hands only R$ 30, gel polish R$ 70." },
  ],
}

const es: DmTexts = {
  greeting: (name) => (name ? `¡Hola, ${name}! Soy Dona Maria Pix.` : '¡Hola! Soy Dona Maria Pix.') + ' ¿Qué vendes?',
  placeholder: 'Escríbelo a tu manera. Ej.: vendo tortas, quiero tienda de ropa…',
  disclaimer: 'Dona Maria Pix puede equivocarse. Revisa los precios antes de publicar. Cada creación usa los créditos de la herramienta.',
  payTitle: 'Recibir pagos',
  payHint: 'Elige por dónde entra el dinero. Puedes cambiarlo cuando quieras.',
  connected: 'Conectado',
  notConnected: 'No conectado',
  testMode: 'Modo de prueba',
  connect: 'Conectar',
  chosen: 'En uso',
  choose: 'Usar este',
  publishTitle: 'Publicar la tienda',
  publishHint: 'La tienda sale a internet con el botón Publicar de Vertal.',
  demo: 'Ver un ejemplo listo',
  main: 'principal',
  optional: 'opcional',
  promoTitle: 'Dona Maria Pix',
  promoText: 'La app de Dona Maria aquí dentro: tienda, Pix y boleto conversando. Por ahora, solo para quien vive en Brasil.',
  frameTitle: 'Dona Maria Pix',
  back: 'Volver',
  openNewTab: 'Abrir en una pestaña nueva',
  brazilOnly: 'Por ahora, disponible solo para quien vive en Brasil.',
  cookiesBlocked: 'Tu navegador no dejó que la app guarde el inicio de sesión aquí. Ábrela en una pestaña nueva.',
  starters: [
    { label: 'Tienda de comida', text: 'Vendo comida casera: ' },
    { label: 'Tienda de ropa', text: 'Vendo ropa: ' },
    { label: 'Artesanías', text: 'Hago artesanías: ' },
    { label: 'Servicios', text: 'Ofrezco el servicio de ' },
  ],
  suggestions: [
    { title: 'Tortas y dulces', text: 'Vendo tortas caseras. Torta de zanahoria R$ 25, torta de chocolate R$ 30 y brigadeiro R$ 2.' },
    { title: 'Viandas', text: 'Vendo viandas: chica R$ 18, grande R$ 24, jugo R$ 6.' },
    { title: 'Ropa', text: 'Vendo ropa: remera R$ 49, jean R$ 119, gorra R$ 39.' },
    { title: 'Manicura', text: 'Soy manicura: manos y pies R$ 50, solo manos R$ 30, esmaltado en gel R$ 70.' },
  ],
}

export const DM_UI: Record<DmLang, DmTexts> = { pt, en, es }
