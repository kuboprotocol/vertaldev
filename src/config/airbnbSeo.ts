/**
 * Busca de hospedagens no Airbnb com o Vertal Chat · páginas públicas de SEO (pt-BR na raiz, inglês em /en/,
 * espanhol em /es/). HTML estático gerado no build por `vite-plugins/airbnbSeo.ts` (sem o bundle do React).
 *
 * Interruptor próprio, separado da ferramenta: VERTAL_AIRBNB_SEO no ambiente do build.
 *   "true"  → gera as 3 páginas e as entradas do sitemap (com hreflang);
 *   "false" → tira tudo (kill switch);
 *   vazio   → segue AIRBNB_SEO_DEFAULT_ON (hoje DESLIGADO: a ferramenta só está ligada para a conta do Laércio,
 *             e a página não pode prometer a quem chega uma coisa que ainda não abre para ele). Ligar junto com
 *             VERTAL_AIRBNB_USER_IDS="*".
 *
 * Regras de texto (docs/AIRBNB-CONECTOR.md):
 * - uso nominativo da marca: "Airbnb" só para dizer onde a busca acontece; sem logo, sem cores do Airbnb, sem
 *   sugerir parceria; aviso "Vertal não é afiliada, patrocinada ou endossada pela Airbnb, Inc." em todas as páginas;
 * - só o que o código faz: o Vertal monta a busca com os filtros, mostra até 6 opções quando consegue e sempre
 *   entrega o link; quem confirma preço e reserva é o Airbnb; o Vertal não faz login nem reserva;
 * - nenhum preço, nota, número de anúncios ou "o mais barato garantido".
 */
/** Mesmo valor de AIRBNB_CHAT_ROUTE (src/lib/airbnb/flags.ts; o teste confere). Sem import: o build roda isto no Node. */
export const AIRBNB_SEO_CHAT_PATH = '/creative/chat'

export const AIRBNB_SEO_DEFAULT_ON = false

export function isAirbnbSeoEnabled(
  env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {},
): boolean {
  const v = (env.VERTAL_AIRBNB_SEO ?? '').trim().toLowerCase()
  if (v === 'false' || v === '0' || v === 'off') return false
  if (v === 'true' || v === '1' || v === 'on') return true
  return AIRBNB_SEO_DEFAULT_ON
}

export type AirbnbSeoLang = 'pt-BR' | 'en' | 'es'

export interface AirbnbSeoCopy {
  lang: AirbnbSeoLang
  ogLocale: string
  path: string
  authLang: 'pt' | 'en' | 'es'
  title: string
  description: string
  /** Buscas reais que a página responde (linha "Também pesquisado como" + keywords). */
  searches: string[]
  h1: string
  lead: string
  cta: string
  ctaNote: string
  exampleTitle: string
  example: string
  exampleResult: string[]
  featuresTitle: string
  features: [string, string][]
  howTitle: string
  how: string[]
  limitsTitle: string
  limits: string[]
  faqTitle: string
  faq: [string, string][]
  alsoSearched: string
  trademark: string
  langLabel: string
  home: string
}

export const AIRBNB_SEO_PT: AirbnbSeoCopy = {
  lang: 'pt-BR',
  ogLocale: 'pt_BR',
  path: '/buscar-airbnb-com-ia',
  authLang: 'pt',
  title: 'Buscar Airbnb com IA: hospedagem pelo chat | Vertal',
  description:
    'Diga destino, datas, pessoas e orçamento em uma frase. O Vertal Chat monta a busca no Airbnb com os filtros certos e mostra as opções. Você reserva no Airbnb.',
  searches: [
    'buscar Airbnb com IA',
    'Airbnb chat',
    'achar hospedagem Airbnb barata',
    'buscar hospedagem com inteligência artificial',
    'assistente para encontrar Airbnb',
  ],
  h1: 'Busque hospedagem no Airbnb conversando, do seu jeito',
  lead:
    'Escreva como falaria com um amigo: "casa inteira em Florianópolis para 2 pessoas, de 20 a 27 de dezembro, até R$ 600 a diária, com piscina". O Vertal Chat entende o pedido, monta a busca no Airbnb com datas, hóspedes, faixa de preço, tipo de lugar e comodidades, e mostra até seis opções quando consegue. A reserva é sempre no Airbnb.',
  cta: 'Criar conta grátis e abrir o Vertal Chat',
  ctaNote: 'Não precisa de conta no Airbnb para buscar. Para reservar, você entra no Airbnb normalmente.',
  exampleTitle: 'Um pedido, a busca pronta',
  example: 'Acha um apartamento barato em Lisboa para 3 pessoas, de 10 a 15 de março, com cozinha e wi-fi.',
  exampleResult: [
    'Destino: Lisboa',
    'Datas: 10 a 15 de março',
    'Hóspedes: 3',
    'Tipo: lugar inteiro',
    'Comodidades: cozinha e wi-fi',
    'Botão "Abrir no Airbnb" com tudo isso já filtrado',
  ],
  featuresTitle: 'O que o Vertal Chat faz por você',
  features: [
    ['Entende o pedido em linguagem comum', 'Datas como "fim de semana que vem" ou "20 a 27 de dezembro", número de adultos, crianças e pets, orçamento por noite.'],
    ['Aplica os filtros do Airbnb', 'Faixa de preço, casa inteira ou quarto, quartos mínimos e comodidades como wi-fi, piscina, estacionamento, cozinha e ar-condicionado.'],
    ['Mostra opções na conversa', 'Até seis hospedagens com nome, nota e link. O preço aparece quando o próprio Airbnb mostrou para as suas datas; quando não, o cartão diz onde ver.'],
    ['Abre a busca completa no Airbnb', 'Um toque e você está no Airbnb com todos os filtros aplicados, para comparar, conferir o preço final e reservar.'],
  ],
  howTitle: 'Como usar',
  how: [
    'Crie sua conta grátis no Vertal Dev e abra o Vertal Chat.',
    'Peça a hospedagem com destino, datas, pessoas e orçamento. Pode ser em português, inglês ou espanhol.',
    'Veja as opções no cartão e toque em "Abrir no Airbnb" para conferir e reservar.',
  ],
  limitsTitle: 'O que ele não faz',
  limits: [
    'Não faz login na sua conta do Airbnb e não reserva nada por você.',
    'Não inventa preço: o valor final, as taxas e a disponibilidade são os que o Airbnb mostrar.',
    'Às vezes só consegue entregar o link da busca, sem as opções na conversa. O link sempre funciona.',
  ],
  faqTitle: 'Perguntas frequentes',
  faq: [
    ['O Vertal é do Airbnb ou parceiro do Airbnb?', 'Não. O Vertal Chat é feito pela Vertal e não é afiliado, patrocinado ou endossado pela Airbnb, Inc. Ele só ajuda você a montar a busca no site do Airbnb.'],
    ['Preciso ter conta no Airbnb?', 'Para buscar, não. Para reservar, sim: a reserva acontece no próprio Airbnb, com a sua conta.'],
    ['O preço que aparece é o final?', 'O Vertal só mostra o preço quando o Airbnb mostrou para as suas datas. O valor final, com taxas, é o que aparece no Airbnb na hora de reservar.'],
    ['Quanto custa?', 'Criar a conta é grátis e o plano grátis inclui mensagens no chat. Quando as opções aparecem na conversa, a busca pode usar 1 crédito, que volta se nada aparecer. Buscar só o link não custa crédito.'],
    ['Funciona para qualquer cidade?', 'Funciona para qualquer destino que o Airbnb aceite na busca: cidade, bairro, praia ou região.'],
    ['Dá para pedir hospedagem barata?', 'Sim. Diga o máximo por noite ("até R$ 300") e o filtro de preço vai junto na busca do Airbnb.'],
  ],
  alsoSearched: 'Também pesquisado como',
  trademark: 'Airbnb é marca da Airbnb, Inc. Vertal não é afiliada, patrocinada ou endossada pela Airbnb, Inc. O nome aparece só para dizer onde a busca acontece.',
  langLabel: 'Idioma',
  home: 'Vertal Dev',
}

export const AIRBNB_SEO_EN: AirbnbSeoCopy = {
  lang: 'en',
  ogLocale: 'en_US',
  path: '/en/airbnb-search-ai',
  authLang: 'en',
  title: 'Airbnb search with AI: find stays by chat | Vertal',
  description:
    'Say where, when, who and your budget in one sentence. Vertal Chat builds the Airbnb search with the right filters and shows options. You book on Airbnb.',
  searches: [
    'Airbnb search AI',
    'AI Airbnb finder',
    'find cheap Airbnb with AI',
    'Airbnb chat search',
    'AI assistant to find a place to stay',
  ],
  h1: 'Search Airbnb stays by just saying what you want',
  lead:
    'Write it the way you would tell a friend: "a whole place in Lisbon for 3 people, March 10 to 15, under $150 a night, with a kitchen". Vertal Chat understands the request, builds the Airbnb search with dates, guests, price range, type of place and amenities, and shows up to six options when it can. Booking always happens on Airbnb.',
  cta: 'Create a free account and open Vertal Chat',
  ctaNote: 'You do not need an Airbnb account to search. To book, you sign in to Airbnb as usual.',
  exampleTitle: 'One message, the search is ready',
  example: 'Find a cheap apartment in Mexico City for 2, January 10 to 14, with wifi and a workspace.',
  exampleResult: [
    'Destination: Mexico City',
    'Dates: January 10 to 14',
    'Guests: 2',
    'Type: entire place',
    'Amenities: wifi and dedicated workspace',
    'An "Open on Airbnb" button with all of it already filtered',
  ],
  featuresTitle: 'What Vertal Chat does for you',
  features: [
    ['Understands plain language', 'Dates like "next weekend" or "Dec 20 to 27", adults, kids and pets, and a budget per night.'],
    ['Applies Airbnb filters', 'Price range, entire place or private room, minimum bedrooms and amenities such as wifi, pool, parking, kitchen and air conditioning.'],
    ['Shows options in the chat', 'Up to six stays with name, rating and link. Prices show when Airbnb itself showed them for your dates; otherwise the card tells you where to see them.'],
    ['Opens the full search on Airbnb', 'One tap and you are on Airbnb with every filter applied, to compare, check the final price and book.'],
  ],
  howTitle: 'How to use it',
  how: [
    'Create your free Vertal Dev account and open Vertal Chat.',
    'Ask for a place to stay with destination, dates, guests and budget. English, Portuguese or Spanish all work.',
    'Look at the options in the card and tap "Open on Airbnb" to check and book.',
  ],
  limitsTitle: 'What it does not do',
  limits: [
    'It does not sign in to your Airbnb account and never books anything for you.',
    'It does not make up prices: the final price, fees and availability are whatever Airbnb shows.',
    'Sometimes it can only give you the search link, without options in the chat. The link always works.',
  ],
  faqTitle: 'Questions',
  faq: [
    ['Is Vertal part of Airbnb or an Airbnb partner?', 'No. Vertal Chat is built by Vertal and is not affiliated with, sponsored by or endorsed by Airbnb, Inc. It only helps you set up your search on the Airbnb site.'],
    ['Do I need an Airbnb account?', 'Not to search. To book, yes: booking happens on Airbnb with your own account.'],
    ['Is the price I see the final price?', 'Vertal only shows a price when Airbnb showed it for your dates. The final price, with fees, is the one Airbnb shows when you book.'],
    ['How much does it cost?', 'The account is free and the free plan includes chat messages. When options show up in the chat, the search may use 1 credit, returned if nothing shows up. A search that only gives you the link uses no credits.'],
    ['Does it work for any city?', 'It works for any destination Airbnb accepts in its search: a city, a neighborhood, a beach or a region.'],
    ['Can I ask for cheap places?', 'Yes. Say your maximum per night ("under $100") and the price filter goes into the Airbnb search.'],
  ],
  alsoSearched: 'Also searched as',
  trademark: 'Airbnb is a trademark of Airbnb, Inc. Vertal is not affiliated with, sponsored by or endorsed by Airbnb, Inc. The name is used only to say where the search happens.',
  langLabel: 'Language',
  home: 'Vertal Dev',
}

export const AIRBNB_SEO_ES: AirbnbSeoCopy = {
  lang: 'es',
  ogLocale: 'es_ES',
  path: '/es/buscar-airbnb-con-ia',
  authLang: 'es',
  title: 'Buscar Airbnb con IA: alojamiento por chat | Vertal',
  description:
    'Di destino, fechas, personas y presupuesto en una frase. Vertal Chat arma la búsqueda en Airbnb con los filtros correctos y muestra opciones. Reservas en Airbnb.',
  searches: [
    'buscar Airbnb con IA',
    'chat para Airbnb',
    'encontrar alojamiento Airbnb barato',
    'buscador de Airbnb con inteligencia artificial',
    'asistente para encontrar alojamiento',
  ],
  h1: 'Busca alojamiento en Airbnb conversando, a tu manera',
  lead:
    'Escríbelo como se lo dirías a un amigo: "un departamento entero en Buenos Aires para 2 personas, del 10 al 14 de enero, hasta 80 dólares la noche, con wifi". Vertal Chat entiende el pedido, arma la búsqueda en Airbnb con fechas, huéspedes, rango de precio, tipo de lugar y comodidades, y muestra hasta seis opciones cuando puede. La reserva siempre es en Airbnb.',
  cta: 'Crear cuenta gratis y abrir Vertal Chat',
  ctaNote: 'No necesitas cuenta de Airbnb para buscar. Para reservar, entras a Airbnb como siempre.',
  exampleTitle: 'Un mensaje, la búsqueda lista',
  example: 'Busca una casa en Cancún para 4 personas del 3 al 8 de febrero, con piscina y estacionamiento.',
  exampleResult: [
    'Destino: Cancún',
    'Fechas: del 3 al 8 de febrero',
    'Huéspedes: 4',
    'Tipo: alojamiento entero',
    'Comodidades: piscina y estacionamiento',
    'Botón "Abrir en Airbnb" con todo ya filtrado',
  ],
  featuresTitle: 'Lo que Vertal Chat hace por ti',
  features: [
    ['Entiende el lenguaje de todos los días', 'Fechas como "el fin de semana que viene" o "del 20 al 27 de diciembre", adultos, niños y mascotas, y un presupuesto por noche.'],
    ['Aplica los filtros de Airbnb', 'Rango de precio, alojamiento entero o habitación, habitaciones mínimas y comodidades como wifi, piscina, estacionamiento, cocina y aire acondicionado.'],
    ['Muestra opciones en el chat', 'Hasta seis alojamientos con nombre, calificación y enlace. El precio aparece cuando el propio Airbnb lo mostró para tus fechas; si no, la tarjeta te dice dónde verlo.'],
    ['Abre la búsqueda completa en Airbnb', 'Un toque y estás en Airbnb con todos los filtros aplicados, para comparar, ver el precio final y reservar.'],
  ],
  howTitle: 'Cómo usarlo',
  how: [
    'Crea tu cuenta gratis en Vertal Dev y abre Vertal Chat.',
    'Pide el alojamiento con destino, fechas, personas y presupuesto. En español, portugués o inglés.',
    'Mira las opciones en la tarjeta y toca "Abrir en Airbnb" para revisar y reservar.',
  ],
  limitsTitle: 'Lo que no hace',
  limits: [
    'No entra a tu cuenta de Airbnb y nunca reserva nada por ti.',
    'No inventa precios: el precio final, las tarifas y la disponibilidad son los que muestre Airbnb.',
    'A veces solo puede darte el enlace de la búsqueda, sin opciones en el chat. El enlace siempre funciona.',
  ],
  faqTitle: 'Preguntas frecuentes',
  faq: [
    ['¿Vertal es de Airbnb o socio de Airbnb?', 'No. Vertal Chat está hecho por Vertal y no está afiliado, patrocinado ni respaldado por Airbnb, Inc. Solo te ayuda a armar la búsqueda en el sitio de Airbnb.'],
    ['¿Necesito una cuenta de Airbnb?', 'Para buscar, no. Para reservar, sí: la reserva se hace en Airbnb con tu propia cuenta.'],
    ['¿El precio que veo es el final?', 'Vertal solo muestra un precio cuando Airbnb lo mostró para tus fechas. El precio final, con tarifas, es el que Airbnb muestra al reservar.'],
    ['¿Cuánto cuesta?', 'La cuenta es gratis y el plan gratis incluye mensajes en el chat. Cuando aparecen opciones en el chat, la búsqueda puede usar 1 crédito, que se devuelve si no aparece nada. Una búsqueda que solo da el enlace no usa créditos.'],
    ['¿Funciona en cualquier ciudad?', 'Funciona en cualquier destino que Airbnb acepte en su búsqueda: ciudad, barrio, playa o región.'],
    ['¿Puedo pedir alojamiento barato?', 'Sí. Di el máximo por noche ("hasta 50 dólares") y el filtro de precio va en la búsqueda de Airbnb.'],
  ],
  alsoSearched: 'También buscado como',
  trademark: 'Airbnb es una marca de Airbnb, Inc. Vertal no está afiliada, patrocinada ni respaldada por Airbnb, Inc. El nombre solo se usa para decir dónde ocurre la búsqueda.',
  langLabel: 'Idioma',
  home: 'Vertal Dev',
}

export const AIRBNB_SEO_COPY = [AIRBNB_SEO_PT, AIRBNB_SEO_EN, AIRBNB_SEO_ES] as const

const LANG_NAME: Record<AirbnbSeoLang, string> = { 'pt-BR': 'Português', en: 'English', es: 'Español' }
export const airbnbSeoLangName = (l: AirbnbSeoLang) => LANG_NAME[l]

/** Cadastro que volta direto para o Vertal Chat, no idioma da página. */
export function airbnbSeoSignupPath(c: AirbnbSeoCopy): string {
  return `/auth?redirect=${encodeURIComponent(AIRBNB_SEO_CHAT_PATH)}&mode=signup&lang=${c.authLang}`
}
