/**
 * Vigia de Mesas · página pública de SEO (pt-BR na raiz, inglês em /en/, espanhol em /es/).
 * HTML estático gerado no build por `vite-plugins/vigiaMesasSeo.ts` (sem o bundle do React).
 * A ferramenta em si fica em /creative/vigia-mesas (pede login); o botão da página leva ao cadastro
 * e volta direto para a ferramenta (/auth?redirect=/creative/vigia-mesas&mode=signup).
 *
 * Interruptor do build: VERTAL_VIGIA_MESAS_SEO=false tira as páginas e as entradas do sitemap
 * (ligado por padrão, como o CRM grátis).
 *
 * Regras de texto (docs/VIGIA-MESAS-SEO.md): só o que o código faz (docs/vigia-mesas/README.md).
 * A detecção do garçom é uma estimativa e a página diz isso. Sem notas, avaliações, número de
 * usuários ou preços de concorrentes. As telas da ferramenta estão em português e inglês.
 */
/** Mesmo valor de VIGIA_MESAS_ROUTE (src/lib/vigiaMesas/flags.ts; o teste confere). Sem import: o build do Vite roda este arquivo no Node. */
export const VIGIA_MESAS_TOOL_PATH = '/creative/vigia-mesas'

export function isVigiaMesasSeoEnabled(
  env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {},
): boolean {
  const v = (env.VERTAL_VIGIA_MESAS_SEO ?? '').trim().toLowerCase()
  return !(v === 'false' || v === '0' || v === 'off')
}

export type VigiaMesasSeoLang = 'pt-BR' | 'en' | 'es'

export interface VigiaMesasSeoCopy {
  lang: VigiaMesasSeoLang
  ogLocale: string
  path: string
  /** Idioma da ferramenta depois do cadastro (?lang= da tela; só pt e en existem). */
  toolLang: 'pt' | 'en'
  /** Idioma da tela de login (pt/en/es). */
  authLang: 'pt' | 'en' | 'es'
  title: string
  description: string
  /** Buscas reais que a página responde (linha "Também pesquisado como" + keywords). */
  searches: string[]
  h1: string
  lead: string
  cta: string
  ctaNote: string
  colorsTitle: string
  colors: [string, string][]
  featuresTitle: string
  features: [string, string][]
  howTitle: string
  how: string[]
  privacyTitle: string
  privacy: string[]
  limitsTitle: string
  limits: string[]
  faqTitle: string
  faq: [string, string][]
  alsoSearched: string
  langLabel: string
  home: string
}

export const VIGIA_MESAS_SEO_PT: VigiaMesasSeoCopy = {
  lang: 'pt-BR',
  ogLocale: 'pt_BR',
  path: '/monitoramento-de-mesas-restaurante',
  toolLang: 'pt',
  authLang: 'pt',
  title: 'Câmera com IA para restaurante: controle de mesas | Vertal',
  description:
    'Use a câmera que você já tem para ver mesas livres, ocupadas e por limpar, cliente esperando o garçom e a fila. Roda no navegador; nenhuma imagem sai do aparelho.',
  searches: [
    'câmera com IA para restaurante',
    'monitorar mesas restaurante',
    'controle de mesas restaurante',
    'tempo de espera garçom',
    'sistema de mesas com câmera',
  ],
  h1: 'Câmera com IA que vigia as mesas do seu restaurante',
  lead:
    'O Vigia de Mesas usa a câmera que você já tem (celular, webcam, vídeo gravado ou câmera IP) para mostrar, ao vivo, quais mesas estão livres, quais estão ocupadas e quais faltam limpar. Avisa quando um cliente está sentado há 5 minutos sem garçom e monta um relatório dos horários de pico. Tudo roda no navegador.',
  cta: 'Criar conta grátis e abrir o Vigia de Mesas',
  ctaNote: 'Usar a ferramenta não gasta créditos. Tem uma demonstração com salão simulado para testar sem câmera.',
  colorsTitle: 'O salão em três cores',
  colors: [
    ['Verde', 'Mesa livre.'],
    ['Vermelho', 'Cliente sentado, com cronômetro de quanto tempo está ali.'],
    ['Amarelo', 'O cliente saiu e a mesa ainda precisa ser limpa.'],
  ],
  featuresTitle: 'O que ele faz',
  features: [
    ['Alerta de cliente sem garçom', 'Cliente sentado há 5 minutos sem atendimento gera aviso na tela, bipe e notificação do navegador. Os 5 minutos são ajustáveis.'],
    ['Alerta de mesa por limpar', 'Mesa vaga há 3 minutos sem limpeza também avisa (tempo ajustável).'],
    ['Fila de espera', 'Conta as pessoas na área de entrada e mostra qual mesa deve vagar primeiro, pela estadia média e o tempo de limpeza.'],
    ['Relatório de pico', 'Por dia da semana e hora: chegadas, mesas ocupadas em média e quantos garçons seriam necessários (você define quantas mesas cada garçom atende; o padrão é 4).'],
    ['Tempos do salão', 'Estadia média, tempo até o primeiro atendimento e tempo de limpeza.'],
    ['Exporta CSV', 'O relatório sai em CSV no padrão do Excel brasileiro (ponto e vírgula, vírgula decimal).'],
  ],
  howTitle: 'Como começar',
  how: [
    'Crie sua conta grátis na Vertal Dev e abra o Vigia de Mesas no Painel Criativo.',
    'Escolha a câmera: a do celular ou do computador, um arquivo de vídeo ou uma câmera IP.',
    'Desenhe cada mesa sobre a imagem (retângulo ou polígono), dê um nome e marque a área de entrada.',
    'Deixe aberto no salão. Se a câmera errar, corrija com os botões Atendido, Limpa e Liberar.',
  ],
  privacyTitle: 'Privacidade e LGPD',
  privacy: [
    'A detecção roda no próprio aparelho, dentro do navegador. Nenhum quadro, imagem ou rosto é enviado para a Vertal ou guardado.',
    'Ficam só horários e contagens, salvos no navegador da sua conta.',
    'Pela LGPD, o restaurante deve deixar um aviso visível de que o salão é filmado. A ferramenta lembra disso na tela.',
  ],
  limitsTitle: 'O que você precisa saber',
  limits: [
    'A detecção do garçom é uma estimativa: ele é contado como a pessoa em pé ao lado de uma mesa ocupada. Câmera muito de cima confunde quem está em pé e sentado.',
    'Na primeira vez que a câmera liga, o navegador baixa o modelo de detecção (cerca de 20 MB); depois fica em cache.',
    'Câmera IP só funciona se ela permitir acesso pelo navegador (CORS). O endereço da câmera não é salvo.',
    'Os dados ficam no navegador onde você configurou. Em outro aparelho, você desenha as mesas de novo.',
  ],
  faqTitle: 'Perguntas frequentes',
  faq: [
    [
      'Preciso comprar uma câmera nova?',
      'Não. Serve a câmera do celular ou do computador, um vídeo gravado ou uma câmera IP que libere acesso pelo navegador.',
    ],
    [
      'É grátis?',
      'Sim. Criar a conta e usar o Vigia de Mesas não gasta créditos. Só pedir ao Vertal Chat para criar um app próprio a partir dele usa créditos.',
    ],
    [
      'As imagens das câmeras vão para a internet?',
      'Não. A detecção acontece no aparelho que está com a página aberta. Nada de imagem ou rosto sai dele; só ficam horários e contagens.',
    ],
    [
      'Como ele sabe que o garçom já atendeu?',
      'Ele estima: uma pessoa em pé por alguns segundos ao lado de uma mesa ocupada conta como atendimento. Não é perfeito, por isso existe o botão Atendido para corrigir.',
    ],
    [
      'Quantos garçons eu preciso no horário de pico?',
      'O relatório divide as mesas ocupadas em média, em cada hora, pelo número de mesas que um garçom atende (padrão 4, ajustável) e arredonda para cima. É uma sugestão a partir do que a câmera viu no seu salão.',
    ],
    [
      'Funciona no celular?',
      'Sim, no navegador do celular ou do computador. A página precisa ficar aberta para continuar vigiando.',
    ],
  ],
  alsoSearched: 'Também pesquisado como',
  langLabel: 'Idiomas',
  home: 'Vertal Dev',
}

export const VIGIA_MESAS_SEO_EN: VigiaMesasSeoCopy = {
  lang: 'en',
  ogLocale: 'en_US',
  path: '/en/ai-restaurant-table-monitoring',
  toolLang: 'en',
  authLang: 'en',
  title: 'AI restaurant table monitoring with your camera | Vertal',
  description:
    'Use the camera you already have to see free, occupied and dirty tables, guests waiting for a server, and the queue. Runs in the browser; no images leave the device.',
  searches: [
    'AI restaurant table monitoring',
    'restaurant table tracking camera',
    'table turnover tracking',
    'server response time restaurant',
    'restaurant table management software',
  ],
  h1: 'An AI camera that watches the tables in your restaurant',
  lead:
    'Vigia de Mesas (Table Watch) uses the camera you already have (phone, webcam, recorded video or IP camera) to show, live, which tables are free, occupied or waiting to be cleaned. It alerts you when a guest has been seated for 5 minutes without a server and builds a peak-hour report. Everything runs in the browser.',
  cta: 'Create a free account and open the tool',
  ctaNote: 'Using the tool costs no credits. A demo with a simulated dining room lets you try it without a camera.',
  colorsTitle: 'Your dining room in three colors',
  colors: [
    ['Green', 'Table is free.'],
    ['Red', 'Guests seated, with a timer showing how long.'],
    ['Yellow', 'Guests left and the table still needs cleaning.'],
  ],
  featuresTitle: 'What it does',
  features: [
    ['No-server alert', 'A guest seated for 5 minutes without service triggers an on-screen alert, a beep and a browser notification. The 5 minutes are adjustable.'],
    ['Table-to-clean alert', 'A table empty for 3 minutes without cleaning also alerts you (adjustable).'],
    ['Queue estimate', 'Counts people in the entrance area and shows which table should free up first, based on average stay and cleaning time.'],
    ['Peak-hour report', 'By weekday and hour: arrivals, average occupied tables and suggested servers (you set how many tables one server covers; default 4).'],
    ['Floor timings', 'Average stay, time to first service and cleaning time.'],
    ['CSV export', 'Download the report as CSV for any spreadsheet.'],
  ],
  howTitle: 'How to start',
  how: [
    'Create your free Vertal Dev account and open Vigia de Mesas in the Creative panel.',
    'Pick a camera: your phone or computer camera, a video file or an IP camera.',
    'Draw each table on the image (rectangle or polygon), name it and mark the entrance area.',
    'Leave it open on the floor. If the camera gets it wrong, fix it with the Served, Clean and Free up buttons.',
  ],
  privacyTitle: 'Privacy',
  privacy: [
    'Detection runs on the device itself, inside the browser. No frame, image or face is sent to Vertal or stored.',
    'Only times and counts are kept, saved in the browser for your account.',
    'Privacy laws (such as Brazil\'s LGPD and the GDPR) usually require a visible sign that the area is filmed. The tool reminds you on screen.',
  ],
  limitsTitle: 'Good to know',
  limits: [
    'Server detection is an estimate: a person standing next to an occupied table counts as service. A camera pointing straight down can confuse standing and sitting.',
    'The first time the camera starts, the browser downloads the detection model (about 20 MB); after that it is cached.',
    'IP cameras only work if they allow browser access (CORS). The camera address is not saved.',
    'The screens are in English and Portuguese. Your setup stays in the browser where you made it; on another device you draw the tables again.',
  ],
  faqTitle: 'Frequently asked questions',
  faq: [
    [
      'Do I need to buy a new camera?',
      'No. Your phone or computer camera works, as does a recorded video or an IP camera that allows browser access.',
    ],
    [
      'Is it free?',
      'Yes. Creating the account and using Vigia de Mesas costs no credits. Only asking Vertal Chat to build your own app from it uses credits.',
    ],
    [
      'Do the camera images go to the internet?',
      'No. Detection happens on the device that has the page open. No image or face leaves it; only times and counts are kept.',
    ],
    [
      'How does it know a server came to the table?',
      'It estimates: a person standing for a few seconds next to an occupied table counts as service. It is not perfect, so there is a Served button to correct it.',
    ],
    [
      'How many servers do I need at peak hours?',
      'For each hour, the report divides the average occupied tables by how many tables one server covers (default 4, adjustable) and rounds up. It is a suggestion based on what the camera saw in your room.',
    ],
    [
      'Does it work on a phone?',
      'Yes, in the browser on a phone or computer. The page needs to stay open to keep watching.',
    ],
  ],
  alsoSearched: 'Also searched as',
  langLabel: 'Languages',
  home: 'Vertal Dev',
}

export const VIGIA_MESAS_SEO_ES: VigiaMesasSeoCopy = {
  lang: 'es',
  ogLocale: 'es_ES',
  path: '/es/monitoreo-de-mesas-restaurante',
  toolLang: 'en',
  authLang: 'es',
  title: 'Cámara con IA para restaurante: control de mesas | Vertal',
  description:
    'Usa la cámara que ya tienes para ver mesas libres, ocupadas y por limpiar, clientes esperando al mesero y la fila. Funciona en el navegador; ninguna imagen sale del equipo.',
  searches: [
    'cámara con IA para restaurante',
    'control de mesas restaurante',
    'monitoreo de mesas restaurante',
    'tiempo de espera mesero',
    'sistema de mesas con cámara',
  ],
  h1: 'Una cámara con IA que vigila las mesas de tu restaurante',
  lead:
    'Vigia de Mesas usa la cámara que ya tienes (celular, webcam, video grabado o cámara IP) para mostrar, en vivo, qué mesas están libres, ocupadas o por limpiar. Avisa cuando un cliente lleva 5 minutos sentado sin mesero y arma un informe de las horas pico. Todo funciona en el navegador.',
  cta: 'Crear cuenta gratis y abrir la herramienta',
  ctaNote: 'Usar la herramienta no gasta créditos. Hay una demostración con un salón simulado para probar sin cámara.',
  colorsTitle: 'El salón en tres colores',
  colors: [
    ['Verde', 'Mesa libre.'],
    ['Rojo', 'Clientes sentados, con un cronómetro del tiempo que llevan.'],
    ['Amarillo', 'Los clientes se fueron y falta limpiar la mesa.'],
  ],
  featuresTitle: 'Qué hace',
  features: [
    ['Alerta de cliente sin mesero', 'Un cliente sentado 5 minutos sin atención genera un aviso en pantalla, un pitido y una notificación del navegador. Los 5 minutos se pueden ajustar.'],
    ['Alerta de mesa por limpiar', 'Una mesa vacía 3 minutos sin limpieza también avisa (ajustable).'],
    ['Fila de espera', 'Cuenta a las personas en la zona de entrada y muestra qué mesa debería liberarse primero, según la estancia media y el tiempo de limpieza.'],
    ['Informe de horas pico', 'Por día de la semana y hora: llegadas, mesas ocupadas en promedio y meseros sugeridos (tú defines cuántas mesas atiende cada mesero; por defecto 4).'],
    ['Tiempos del salón', 'Estancia media, tiempo hasta la primera atención y tiempo de limpieza.'],
    ['Exporta CSV', 'Descarga el informe en CSV para cualquier hoja de cálculo.'],
  ],
  howTitle: 'Cómo empezar',
  how: [
    'Crea tu cuenta gratis en Vertal Dev y abre Vigia de Mesas en el Panel Creativo.',
    'Elige la cámara: la del celular o la computadora, un archivo de video o una cámara IP.',
    'Dibuja cada mesa sobre la imagen (rectángulo o polígono), ponle nombre y marca la zona de entrada.',
    'Déjala abierta en el salón. Si la cámara se equivoca, corrige con los botones Served, Clean y Free up.',
  ],
  privacyTitle: 'Privacidad',
  privacy: [
    'La detección funciona en el propio equipo, dentro del navegador. Ningún cuadro, imagen o rostro se envía a Vertal ni se guarda.',
    'Solo quedan horarios y conteos, guardados en el navegador de tu cuenta.',
    'Las leyes de protección de datos suelen exigir un aviso visible de que el salón está siendo grabado. La herramienta te lo recuerda en pantalla.',
  ],
  limitsTitle: 'Lo que debes saber',
  limits: [
    'La detección del mesero es una estimación: cuenta a la persona de pie junto a una mesa ocupada. Una cámara muy cenital puede confundir de pie y sentado.',
    'La primera vez que se enciende la cámara, el navegador descarga el modelo de detección (unos 20 MB); después queda en caché.',
    'La cámara IP solo funciona si permite el acceso desde el navegador (CORS). La dirección de la cámara no se guarda.',
    'Por ahora las pantallas están en inglés y portugués. Tu configuración queda en el navegador donde la hiciste.',
  ],
  faqTitle: 'Preguntas frecuentes',
  faq: [
    [
      '¿Tengo que comprar una cámara nueva?',
      'No. Sirve la cámara del celular o la computadora, un video grabado o una cámara IP que permita el acceso desde el navegador.',
    ],
    [
      '¿Es gratis?',
      'Sí. Crear la cuenta y usar Vigia de Mesas no gasta créditos. Solo pedirle a Vertal Chat que cree tu propia app a partir de ella usa créditos.',
    ],
    [
      '¿Las imágenes de la cámara se suben a internet?',
      'No. La detección ocurre en el equipo que tiene la página abierta. Ninguna imagen o rostro sale de él; solo quedan horarios y conteos.',
    ],
    [
      '¿Cómo sabe que el mesero ya atendió?',
      'Lo estima: una persona de pie unos segundos junto a una mesa ocupada cuenta como atención. No es perfecto, por eso hay un botón para corregirlo.',
    ],
    [
      '¿Cuántos meseros necesito en hora pico?',
      'En cada hora, el informe divide las mesas ocupadas en promedio entre las mesas que atiende un mesero (por defecto 4, ajustable) y redondea hacia arriba. Es una sugerencia a partir de lo que la cámara vio en tu salón.',
    ],
    [
      '¿Funciona en el celular?',
      'Sí, en el navegador del celular o la computadora. La página debe quedar abierta para seguir vigilando.',
    ],
  ],
  alsoSearched: 'También buscado como',
  langLabel: 'Idiomas',
  home: 'Vertal Dev',
}

export const VIGIA_MESAS_SEO_COPY = [VIGIA_MESAS_SEO_PT, VIGIA_MESAS_SEO_EN, VIGIA_MESAS_SEO_ES] as const

const LANG_NAME: Record<VigiaMesasSeoLang, string> = { 'pt-BR': 'Português', en: 'English', es: 'Español' }
export const vigiaMesasLangName = (l: VigiaMesasSeoLang) => LANG_NAME[l]

/** Cadastro que volta direto para a ferramenta, no idioma da página. */
export function vigiaMesasSignupPath(c: VigiaMesasSeoCopy): string {
  const back = c.toolLang === 'pt' ? VIGIA_MESAS_TOOL_PATH : `${VIGIA_MESAS_TOOL_PATH}?lang=${c.toolLang}`
  return `/auth?redirect=${encodeURIComponent(back)}&mode=signup&lang=${c.authLang}`
}
