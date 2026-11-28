/**
 * Vertal Node · página pública de SEO ("ganhe créditos compartilhando internet"), pt-BR na raiz e
 * inglês em /en/. Gerada como HTML estático no build por `vite-plugins/vertalNodeSeo.ts`.
 *
 * Interruptor: VERTAL_NODE_SEO (variável de build). DESLIGADO por padrão: sem ele, o build, o
 * sitemap e o site ficam idênticos ao de antes. Ligue com VERTAL_NODE_SEO=true.
 *
 * Regras de texto (segurança jurídica):
 *  - Nunca dizer que outras empresas "roubam" dados ou banda. Só fatos: valor de mercado e
 *    "construíram negócios trilionários com os dados e a atenção das pessoas".
 *  - Privacidade: só o que o código e a Cash Raven de fato fazem (opt-in, pausar/desativar,
 *    sem acesso a arquivos/mensagens/senhas, telemetria mínima da Vertal). O IP pode aparecer para os
 *    sites acessados pela rede: isso está na tela de consentimento e tem que estar aqui também.
 *  - Valores de mercado conferidos em nov/2026 (stockanalysis.com, Investopedia, Reuters/LSEG):
 *    Microsoft ~US$ 3,7 tri, Alphabet ~US$ 3,4 tri, Meta ~US$ 1,6 tri, Duolingo ~US$ 7 bi.
 */

export function isVertalNodeSeoEnabled(
  env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {},
): boolean {
  const v = (env.VERTAL_NODE_SEO ?? '').trim().toLowerCase()
  return v === 'true' || v === '1' || v === 'on'
}

export const CASHRAVEN_LINKS = {
  ethics: 'https://cashraven.io/ethics',
  privacy: 'https://cashraven.io/legal/privacy-policy',
  terms: 'https://cashraven.io/legal/terms-of-use',
} as const

export interface VertalNodeSeoCopy {
  lang: 'pt-BR' | 'en'
  ogLocale: string
  path: string
  title: string
  description: string
  /** Buscas que a página responde (linha "Também pesquisado como" + keywords). */
  searches: string[]
  h1: string
  lead: string
  whyTitle: string
  why: string[]
  howTitle: string
  how: string[]
  privacyTitle: string
  privacy: string[]
  cashravenNote: string
  cta: string
  ctaHref: string
  faqTitle: string
  faq: [string, string][]
  alsoSearched: string
  otherLang: string
}

export const VERTAL_NODE_SEO_PT: VertalNodeSeoCopy = {
  lang: 'pt-BR',
  ogLocale: 'pt_BR',
  path: '/ganhar-compartilhando-internet',
  title: 'Ganhe créditos compartilhando internet | Vertal Node',
  description:
    'Compartilhe a internet que você não usa e ganhe créditos na Vertal. Só com o seu aceite, pausa quando quiser e sem acesso a arquivos, mensagens ou senhas.',
  searches: [
    'ganhar recompensa compartilhando internet',
    'vender banda larga',
    'ganhar dinheiro com SDK de banda',
    'compartilhar internet e ganhar créditos',
  ],
  h1: 'Ganhe recompensas compartilhando a internet que você não usa',
  lead:
    'Com o Vertal Node, você escolhe compartilhar uma parte pequena e limitada da sua conexão ociosa e recebe créditos na Vertal por cada dia em que o compartilhamento fica ativo. Você liga e desliga quando quiser, dentro do próprio app.',
  whyTitle: 'Por que a Vertal faz o contrário',
  why: [
    'Meta, Google (Alphabet) e Microsoft passaram de US$ 1 trilhão em valor de mercado. O Duolingo vale bilhões de dólares. Grandes empresas de tecnologia construíram negócios trilionários com os dados e a atenção das pessoas, sem devolver a elas parte desse dinheiro.',
    'A Vertal Company decidiu fazer o contrário: em vez de lucrar com os seus dados, damos créditos pela banda de internet que você escolhe compartilhar. No Vertal Node, dados pessoais sensíveis nós não coletamos, e não damos aos nossos clientes acesso a eles.',
  ],
  howTitle: 'Como funciona',
  how: [
    'Baixe o app Vertal Node para Android (ou, quando disponível, use o app Vertal Dev, que já traz o recurso embutido).',
    'Toque em ATIVAR. A tela de consentimento do nosso parceiro de rede, a Cash Raven, explica o que será compartilhado. Nada liga sem você aceitar.',
    'Enquanto estiver ligado, uma notificação fixa avisa. Pausar e Desativar ficam sempre visíveis no app.',
    'Cada dia com o compartilhamento ativo rende créditos na sua conta Vertal. A regra e o valor atual aparecem no painel de Recompensas.',
  ],
  privacyTitle: 'Privacidade: o que é verdade',
  privacy: [
    'Só com opt-in: o compartilhamento começa depois que você aceita a tela de consentimento, e você pode pausar ou desativar a qualquer momento.',
    'A banda, não os seus dados: o Vertal Node não tem acesso aos seus arquivos, fotos, mensagens ou senhas e não pede essas permissões. Para compartilhar, ele usa só internet, notificação e o serviço em primeiro plano.',
    'O que a Vertal recebe: um ID pseudônimo do aparelho, a plataforma, a versão do app e se o compartilhamento está ligado, só para creditar os seus dias. Nada além disso.',
    'Transparência: o tráfego de clientes verificados do parceiro passa pela sua conexão. Por isso, o seu endereço IP pode ficar visível para os sites acessados por essa rede, como a tela de consentimento da Cash Raven informa.',
  ],
  cashravenNote:
    'Segundo a Cash Raven, a rede bloqueia por padrão domínios .gov e .edu, bancos, páginas de login e a rede local do seu aparelho, e verifica os clientes que compram o tráfego. Leia a página de ética e a política de privacidade da Cash Raven.',
  cta: 'Ativar no painel de Recompensas',
  ctaHref: '/recompensas',
  faqTitle: 'Perguntas frequentes',
  faq: [
    [
      'Dá para ganhar compartilhando internet com a Vertal?',
      'Sim. Cada dia em que o Vertal Node fica ativo rende créditos na sua conta Vertal, para usar nos apps da Vertal. Não é um salário nem renda garantida: o valor por dia aparece no painel de Recompensas e pode mudar.',
    ],
    [
      'Isso é "vender banda larga"? É seguro?',
      'Você compartilha uma parte pequena e limitada da conexão que não está usando, por meio da Cash Raven, e recebe créditos em troca. Só começa com o seu aceite, fica uma notificação fixa enquanto está ligado e você desativa quando quiser. A Cash Raven bloqueia por padrão sites de governo, bancos e páginas de login.',
    ],
    [
      'A Vertal ou o parceiro veem os meus arquivos, mensagens ou senhas?',
      'Não. O Vertal Node não tem permissão para acessar arquivos, fotos, mensagens ou senhas. A Vertal recebe só um ID pseudônimo do aparelho e o status do compartilhamento. O seu IP pode ficar visível para os sites acessados pela rede, como diz a tela de consentimento.',
    ],
    [
      'Gasta o meu plano de dados ou a bateria?',
      'O compartilhamento usa a sua conexão. Se você estiver nos dados móveis, pode consumir o seu pacote: pause quando quiser. O app roda como serviço em primeiro plano, com notificação fixa.',
    ],
    [
      'Como eu desligo?',
      'No app: Pausar (para na hora e não religa sozinho) ou Desativar (retira o seu consentimento). Desinstalar o app também desliga tudo.',
    ],
    [
      'Funciona no iPhone, no Mac ou no Windows?',
      'Hoje, no Android. O parceiro não tem SDK para iPhone. A versão para computador (Mac e Windows) está em preparação.',
    ],
  ],
  alsoSearched: 'Também pesquisado como',
  otherLang: 'English',
}

export const VERTAL_NODE_SEO_EN: VertalNodeSeoCopy = {
  lang: 'en',
  ogLocale: 'en_US',
  path: '/en/earn-rewards-sharing-bandwidth',
  title: 'Earn rewards sharing your bandwidth | Vertal Node',
  description:
    'Share the internet you are not using and earn Vertal credits. Opt-in only, pause anytime, and no access to your files, messages or passwords.',
  searches: [
    'earn rewards sharing bandwidth',
    'sell unused bandwidth',
    'bandwidth sharing SDK rewards',
    'share internet and earn credits',
  ],
  h1: 'Earn rewards by sharing the internet you are not using',
  lead:
    'With Vertal Node you choose to share a small, capped slice of your idle connection and earn Vertal credits for every day sharing stays on. You turn it on and off whenever you want, right inside the app.',
  whyTitle: 'Why Vertal does the opposite',
  why: [
    'Meta, Google (Alphabet) and Microsoft are each worth more than US$1 trillion. Duolingo is worth billions. Big tech built trillion-dollar businesses on people\'s data and attention, without giving people a share of that money.',
    'Vertal Company decided to do the opposite: instead of profiting from your data, we give you credits for the bandwidth you choose to share. In Vertal Node we do not collect sensitive personal data, and we do not give our customers access to it.',
  ],
  howTitle: 'How it works',
  how: [
    'Download the Vertal Node app for Android (or, when available, use the Vertal Dev app, which has it built in).',
    'Tap ACTIVATE. The consent screen from our network partner, Cash Raven, explains what is shared. Nothing turns on until you accept.',
    'While it is on, a persistent notification tells you so. Pause and Turn off are always visible in the app.',
    'Every day with sharing on earns credits in your Vertal account. The current rule and amount are shown on the Rewards page.',
  ],
  privacyTitle: 'Privacy: what is true',
  privacy: [
    'Opt-in only: sharing starts after you accept the consent screen, and you can pause or turn it off at any time.',
    'Your bandwidth, not your data: Vertal Node cannot access your files, photos, messages or passwords and does not ask for those permissions. To share, it only uses internet, notifications and a foreground service.',
    'What Vertal receives: a pseudonymous device ID, the platform, the app version and whether sharing is on, only to credit your days. Nothing else.',
    'Transparency: traffic from the partner\'s verified customers goes through your connection, so your IP address may be visible to websites reached through that network, as Cash Raven\'s consent screen says.',
  ],
  cashravenNote:
    'According to Cash Raven, the network blocks .gov and .edu domains, banks, login pages and your device\'s local network by default, and verifies the customers who buy the traffic. Read Cash Raven\'s ethics page and privacy policy.',
  cta: 'Turn it on from the Rewards page',
  ctaHref: '/recompensas',
  faqTitle: 'Frequently asked questions',
  faq: [
    [
      'Can I earn by sharing my internet with Vertal?',
      'Yes. Every day Vertal Node stays on earns credits in your Vertal account, to use in Vertal apps. It is not a salary or guaranteed income: the daily amount is shown on the Rewards page and may change.',
    ],
    [
      'Is this "selling bandwidth"? Is it safe?',
      'You share a small, capped slice of the connection you are not using, through Cash Raven, and get credits in return. It only starts after you accept, a persistent notification shows while it is on, and you can turn it off anytime. Cash Raven blocks government sites, banks and login pages by default.',
    ],
    [
      'Can Vertal or the partner see my files, messages or passwords?',
      'No. Vertal Node has no permission to access files, photos, messages or passwords. Vertal only receives a pseudonymous device ID and the sharing status. Your IP may be visible to websites reached through the network, as the consent screen says.',
    ],
    [
      'Does it use my data plan or battery?',
      'Sharing uses your connection. On mobile data it may count against your plan, so pause whenever you like. The app runs as a foreground service with a persistent notification.',
    ],
    [
      'How do I turn it off?',
      'In the app: Pause (stops right away and does not restart on its own) or Turn off (withdraws your consent). Uninstalling the app also stops everything.',
    ],
    [
      'Does it work on iPhone, Mac or Windows?',
      'Today it works on Android. The partner has no iPhone SDK. A desktop version (Mac and Windows) is in progress.',
    ],
  ],
  alsoSearched: 'Also searched as',
  otherLang: 'Português',
}

export const VERTAL_NODE_SEO_COPY = [VERTAL_NODE_SEO_PT, VERTAL_NODE_SEO_EN] as const
