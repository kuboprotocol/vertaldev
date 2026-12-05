/**
 * Páginas públicas (SEO) do Vertal Chat: a landing /chat (inglês, x-default), /chat-ia (pt-BR) e
 * /es/chat-ia (espanhol), e comparações honestas para quem pesquisa ChatGPT, Claude, Codex, DeepSeek,
 * Hermes (Hermes Agent, da Nous Research) e Adaptive (adaptive.ai), em inglês e pt-BR.
 *
 * HTML estático gerado no build por vite-plugins/vertalChatSeo.ts (texto inteiro no HTML, sem JavaScript).
 * Interruptor: VERTAL_CHAT_SEO=false tira as páginas e as entradas do sitemap.
 *
 * Regras de conteúdo (uso nominativo de marca, regra de design "não parecer feito por IA"):
 * - descrever o outro produto de forma neutra e factual, sem depreciar e sem preços;
 * - só citar recursos do Vertal que existem hoje para todos;
 * - dizer quando o outro produto é a melhor escolha (limites do Vertal Chat);
 * - nunca sugerir que o Vertal é, é feito por ou tem afiliação com essas empresas (aviso de marca).
 */
export type ChatSeoLang = 'en' | 'pt-BR' | 'es'

export const CHAT_SEO_OG_LOCALE: Record<ChatSeoLang, string> = { en: 'en_US', 'pt-BR': 'pt_BR', es: 'es_ES' }

/** Data em que os textos sobre os outros produtos foram conferidos nas fontes públicas. */
export const CHAT_SEO_REVIEWED = '2026-12-05'

export interface ChatFaq {
  q: string
  a: string
}

export interface ChatSection {
  h2: string
  paragraphs?: string[]
  bullets?: string[]
  steps?: string[]
}

export interface ChatLandingCopy {
  lang: ChatSeoLang
  path: string
  title: string
  description: string
  h1: string
  lead: string
  sections: ChatSection[]
  compareTitle: string
  compareIntro: string
  faqTitle: string
  faq: ChatFaq[]
  cta: string
  signIn: string
  trademark: string
}

export const CHAT_LANDING_PATHS: Record<ChatSeoLang, string> = {
  en: '/chat',
  'pt-BR': '/chat-ia',
  es: '/es/chat-ia',
}

export const CHAT_LANDINGS: ChatLandingCopy[] = [
  {
    lang: 'en',
    path: CHAT_LANDING_PATHS.en,
    title: 'Vertal Chat: AI chat that builds and publishes your app',
    description:
      'An AI chat for questions and for building. Describe an app or site and Vertal Chat writes the code, sets up the backend and puts it online. Free to start.',
    h1: 'Vertal Chat',
    lead:
      'An AI chat that answers your questions and builds what you describe. Ask for a landing page, a small store or an internal tool, and watch it come together in the same conversation.',
    sections: [
      {
        h2: 'What you can do',
        bullets: [
          'Ask questions and get answers, with web sources when you need current information.',
          'Describe an app or a site and get working code: React, Vite and Tailwind, with a live preview.',
          'Add a backend without setting one up: a Postgres database, sign-in and serverless functions.',
          'Connect services such as GitHub, Gmail, Slack and Stripe. API keys go to an encrypted vault, never into the chat.',
          'Register a domain and publish from the same account.',
          'Keep a memory of what you tell it, so you do not have to repeat yourself.',
        ],
      },
      {
        h2: 'How it works',
        steps: [
          'Create a free account.',
          'Say what you need in plain words, in your own language.',
          'Look at the preview and ask for changes until it feels right.',
          'Publish it, on a Vertal address or your own domain.',
        ],
      },
      {
        h2: 'How it differs from a general AI chat',
        paragraphs: [
          'General assistants such as ChatGPT, Claude or DeepSeek are good at answering and writing. When you ask them for an app, you usually get code that you then have to run, connect to a database and host yourself.',
          'Vertal Chat is built for that next step. The code runs in a live preview, the backend is created for you, and you publish from the same place.',
          'It runs on Vertal AI, our own model routing. If a model is busy, it falls back to another provider so the conversation keeps going. You do not need an API key from anyone to start.',
        ],
      },
      {
        h2: 'What it is not',
        paragraphs: [
          'Vertal Chat is focused on building. You cannot pick a specific third-party model, it is not open source, and it does not run on your own server. Building uses credits: the free plan is for getting started, and bigger projects need more credits or a paid plan.',
        ],
      },
    ],
    compareTitle: 'Comparing it with other AI tools',
    compareIntro: 'Honest side-by-side notes, including when the other tool is the better pick.',
    faqTitle: 'Questions',
    faq: [
      { q: 'Is Vertal Chat free?', a: 'There is a free plan to get started. After that you use credits or a paid plan. Current prices are on the pricing page.' },
      { q: 'Do I need to know how to code?', a: 'No. You describe what you want in plain words. If you do code, you can take the project to GitHub or keep editing it in VS Code with the Vertal extension.' },
      {
        q: 'Is Vertal Chat made by OpenAI, Anthropic, DeepSeek or another AI lab?',
        a: 'No. Vertal Chat is built by Vertal. It is not affiliated with, endorsed by or sponsored by those companies.',
      },
      {
        q: 'Which AI model does Vertal Chat use?',
        a: 'It runs on Vertal AI, our own model routing, and falls back to other providers when needed. Inside the product you only see Vertal names.',
      },
      { q: 'Can I keep the code?', a: 'Yes. The app is regular React code. You can export it to GitHub and host it elsewhere if you want.' },
      { q: 'Which languages does it speak?', a: 'Write in your own language. The interface is available in English, Portuguese and Spanish.' },
    ],
    cta: 'Start chatting for free',
    signIn: 'Sign in',
    trademark:
      'ChatGPT, Codex, Claude, DeepSeek, Hermes and Adaptive are trademarks of their respective owners. Vertal Chat is not affiliated with, endorsed by or sponsored by them. Names are used only to describe and compare products.',
  },
  {
    lang: 'pt-BR',
    path: CHAT_LANDING_PATHS['pt-BR'],
    title: 'Vertal Chat: chat de IA que cria e publica o seu app',
    description:
      'Um chat de IA para tirar dúvidas e para criar. Descreva um app ou site e o Vertal Chat escreve o código, monta o backend e coloca no ar. Grátis para começar.',
    h1: 'Vertal Chat',
    lead:
      'Um chat de IA que responde às suas perguntas e cria o que você descreve. Peça uma landing page, uma lojinha ou uma ferramenta interna e acompanhe tudo na mesma conversa.',
    sections: [
      {
        h2: 'O que dá para fazer',
        bullets: [
          'Fazer perguntas e receber respostas, com fontes da web quando a informação precisa ser atual.',
          'Descrever um app ou site e receber código funcionando: React, Vite e Tailwind, com prévia ao vivo.',
          'Ter backend sem configurar nada: banco Postgres, login e funções serverless.',
          'Conectar serviços como GitHub, Gmail, Slack e Stripe. As chaves de API vão para um cofre cifrado, nunca para o chat.',
          'Registrar um domínio e publicar na mesma conta.',
          'Contar com uma memória do que você já disse, para não precisar repetir.',
        ],
      },
      {
        h2: 'Como funciona',
        steps: [
          'Crie uma conta grátis.',
          'Diga o que você precisa, com as suas palavras.',
          'Veja a prévia e peça ajustes até ficar do jeito certo.',
          'Publique, num endereço da Vertal ou no seu próprio domínio.',
        ],
      },
      {
        h2: 'A diferença para um chat de IA comum',
        paragraphs: [
          'Assistentes gerais como ChatGPT, Claude ou DeepSeek são ótimos para responder e escrever. Quando você pede um app, normalmente recebe um código que ainda precisa rodar, ligar a um banco de dados e hospedar por conta própria.',
          'O Vertal Chat foi feito para esse passo seguinte. O código roda numa prévia ao vivo, o backend é criado para você e a publicação sai do mesmo lugar.',
          'Ele roda na Vertal AI, o nosso próprio roteamento de modelos. Se um modelo estiver ocupado, ele usa outro provedor para a conversa continuar. Você não precisa de chave de API de ninguém para começar.',
        ],
      },
      {
        h2: 'O que ele não é',
        paragraphs: [
          'O Vertal Chat é focado em criar. Não dá para escolher um modelo específico de outra empresa, ele não é open source e não roda no seu próprio servidor. Criar usa créditos: o plano grátis serve para começar, e projetos maiores pedem mais créditos ou um plano pago.',
        ],
      },
    ],
    compareTitle: 'Comparando com outras ferramentas de IA',
    compareIntro: 'Comparações honestas, inclusive quando a outra ferramenta é a melhor escolha.',
    faqTitle: 'Perguntas frequentes',
    faq: [
      { q: 'O Vertal Chat é grátis?', a: 'Há um plano grátis para começar. Depois você usa créditos ou um plano pago. Os preços atuais ficam na página de planos.' },
      { q: 'Preciso saber programar?', a: 'Não. Você descreve o que quer com as suas palavras. Se você programa, pode levar o projeto para o GitHub ou continuar no VS Code com a extensão da Vertal.' },
      {
        q: 'O Vertal Chat é da OpenAI, da Anthropic, da DeepSeek ou de outro laboratório de IA?',
        a: 'Não. O Vertal Chat é feito pela Vertal. Ele não tem afiliação, endosso nem patrocínio dessas empresas.',
      },
      {
        q: 'Qual modelo de IA o Vertal Chat usa?',
        a: 'Ele roda na Vertal AI, o nosso próprio roteamento de modelos, e usa outros provedores quando precisa. Dentro do produto você só vê nomes da Vertal.',
      },
      { q: 'Posso ficar com o código?', a: 'Sim. O app é código React comum. Você pode exportar para o GitHub e hospedar onde quiser.' },
      { q: 'Em que idiomas ele conversa?', a: 'Escreva no seu idioma. A interface está em português, inglês e espanhol.' },
    ],
    cta: 'Começar a conversar grátis',
    signIn: 'Entrar',
    trademark:
      'ChatGPT, Codex, Claude, DeepSeek, Hermes e Adaptive são marcas dos respectivos donos. O Vertal Chat não tem afiliação, endosso nem patrocínio deles. Os nomes aparecem só para descrever e comparar produtos.',
  },
  {
    lang: 'es',
    path: CHAT_LANDING_PATHS.es,
    title: 'Vertal Chat: chat de IA que crea y publica tu app',
    description:
      'Un chat de IA para preguntar y para crear. Describe una app o un sitio y Vertal Chat escribe el código, prepara el backend y lo publica. Gratis para empezar.',
    h1: 'Vertal Chat',
    lead:
      'Un chat de IA que responde tus preguntas y crea lo que describes. Pide una landing page, una tienda pequeña o una herramienta interna y mírala tomar forma en la misma conversación.',
    sections: [
      {
        h2: 'Qué puedes hacer',
        bullets: [
          'Hacer preguntas y recibir respuestas, con fuentes de la web cuando la información debe estar al día.',
          'Describir una app o un sitio y recibir código que funciona: React, Vite y Tailwind, con vista previa en vivo.',
          'Tener backend sin configurarlo: base de datos Postgres, inicio de sesión y funciones serverless.',
          'Conectar servicios como GitHub, Gmail, Slack y Stripe. Las claves de API van a una bóveda cifrada, nunca al chat.',
          'Registrar un dominio y publicar desde la misma cuenta.',
          'Contar con una memoria de lo que ya le dijiste, para no repetirlo.',
        ],
      },
      {
        h2: 'Cómo funciona',
        steps: [
          'Crea una cuenta gratis.',
          'Di lo que necesitas con tus propias palabras.',
          'Revisa la vista previa y pide cambios hasta que quede bien.',
          'Publícalo, en una dirección de Vertal o en tu propio dominio.',
        ],
      },
      {
        h2: 'En qué se diferencia de un chat de IA general',
        paragraphs: [
          'Los asistentes generales como ChatGPT, Claude o DeepSeek son buenos para responder y escribir. Cuando les pides una app, normalmente recibes código que luego tienes que ejecutar, conectar a una base de datos y alojar por tu cuenta.',
          'Vertal Chat está hecho para ese paso siguiente. El código corre en una vista previa en vivo, el backend se crea por ti y publicas desde el mismo lugar.',
          'Funciona con Vertal AI, nuestro propio enrutamiento de modelos. Si un modelo está ocupado, usa otro proveedor para que la conversación siga. No necesitas una clave de API de nadie para empezar.',
        ],
      },
      {
        h2: 'Lo que no es',
        paragraphs: [
          'Vertal Chat se centra en crear. No puedes elegir un modelo concreto de otra empresa, no es de código abierto y no corre en tu propio servidor. Crear usa créditos: el plan gratis sirve para empezar y los proyectos más grandes necesitan más créditos o un plan de pago.',
        ],
      },
    ],
    compareTitle: 'Comparación con otras herramientas de IA',
    compareIntro: 'Comparaciones honestas (en inglés), incluso cuando la otra herramienta es la mejor opción.',
    faqTitle: 'Preguntas frecuentes',
    faq: [
      { q: '¿Vertal Chat es gratis?', a: 'Hay un plan gratis para empezar. Después usas créditos o un plan de pago. Los precios actuales están en la página de planes.' },
      { q: '¿Necesito saber programar?', a: 'No. Describes lo que quieres con tus palabras. Si programas, puedes llevar el proyecto a GitHub o seguir en VS Code con la extensión de Vertal.' },
      {
        q: '¿Vertal Chat es de OpenAI, Anthropic, DeepSeek u otro laboratorio de IA?',
        a: 'No. Vertal Chat lo hace Vertal. No tiene afiliación, respaldo ni patrocinio de esas empresas.',
      },
      {
        q: '¿Qué modelo de IA usa Vertal Chat?',
        a: 'Funciona con Vertal AI, nuestro propio enrutamiento de modelos, y usa otros proveedores cuando hace falta. Dentro del producto solo ves nombres de Vertal.',
      },
      { q: '¿Puedo quedarme con el código?', a: 'Sí. La app es código React normal. Puedes exportarla a GitHub y alojarla donde quieras.' },
      { q: '¿En qué idiomas conversa?', a: 'Escribe en tu idioma. La interfaz está en español, inglés y portugués.' },
    ],
    cta: 'Empezar a chatear gratis',
    signIn: 'Iniciar sesión',
    trademark:
      'ChatGPT, Codex, Claude, DeepSeek, Hermes y Adaptive son marcas de sus respectivos dueños. Vertal Chat no tiene afiliación, respaldo ni patrocinio de ellos. Los nombres se usan solo para describir y comparar productos.',
  },
]

export type ComparisonLang = 'en' | 'pt-BR'

export interface ComparisonCopy {
  title: string
  description: string
  h1: string
  lead: string
  /** Descrição neutra do outro produto. */
  whatIs: string
  chooseVertal: string[]
  chooseOther: string[]
  faq: ChatFaq[]
}

export interface ChatComparison {
  id: 'chatgpt' | 'claude' | 'codex' | 'deepseek' | 'hermes' | 'adaptive'
  /** Nome como o dono escreve. */
  name: string
  /** Empresa dona do produto (aviso de marca). */
  maker: string
  /** Site oficial (link "site oficial", rel=nofollow). */
  officialUrl: string
  /** Outras formas como as pessoas pesquisam. */
  searchedAs: string[]
  paths: Record<ComparisonLang, string>
  copy: Record<ComparisonLang, ComparisonCopy>
}

export const CHAT_COMPARISONS: ChatComparison[] = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    maker: 'OpenAI',
    officialUrl: 'https://chatgpt.com/',
    searchedAs: ['chatgpt', 'chat gpt', 'openai chat', 'chatgpt alternative'],
    paths: { en: '/chatgpt-alternative', 'pt-BR': '/alternativa-ao-chatgpt' },
    copy: {
      en: {
        title: 'ChatGPT alternative that builds your app | Vertal Chat',
        description:
          'Looking for a ChatGPT alternative? Vertal Chat answers like an AI assistant and also builds, hosts and publishes the app you describe. Free to start.',
        h1: 'Vertal Chat: a ChatGPT alternative that builds your app',
        lead:
          'Many people plan an app in ChatGPT and then get stuck turning the code into something live. If that sounds familiar, Vertal Chat may fit better. Here is an honest look at both.',
        whatIs:
          'ChatGPT is the AI assistant made by OpenAI. People use it to write, research, analyze files, brainstorm and code, on the web and in its desktop and mobile apps.',
        chooseVertal: [
          'You want the app built and online, not code to paste somewhere else.',
          'You need a backend with a database and sign-in, without setting it up.',
          'You want your domain, connectors and deploys in the same account.',
        ],
        chooseOther: [
          'You mostly need a general assistant for writing, research or analysis.',
          'You want to choose between OpenAI models yourself.',
          'You rely on features specific to ChatGPT, such as custom GPTs.',
        ],
        faq: [
          {
            q: 'Is Vertal Chat a good ChatGPT alternative?',
            a: 'For building apps and sites, yes: it writes the code, creates the backend and publishes. For everyday questions both work, and ChatGPT has a broader set of general features.',
          },
          {
            q: 'Does Vertal Chat use ChatGPT?',
            a: 'No. Vertal Chat runs on Vertal AI, our own model routing, and may fall back to other providers. It is not ChatGPT and is not affiliated with OpenAI.',
          },
          { q: 'Can I bring a plan I made in ChatGPT?', a: 'Yes. Paste the idea or the plan into Vertal Chat and ask it to build it.' },
        ],
      },
      'pt-BR': {
        title: 'Alternativa ao ChatGPT que cria o seu app | Vertal Chat',
        description:
          'Procurando uma alternativa ao ChatGPT? O Vertal Chat conversa como um assistente de IA e também cria, hospeda e publica o app que você descreve. Grátis.',
        h1: 'Vertal Chat: uma alternativa ao ChatGPT que cria o seu app',
        lead:
          'Muita gente planeja um app no ChatGPT e depois trava na hora de colocar o código no ar. Se isso já aconteceu com você, o Vertal Chat pode servir melhor. Veja uma comparação honesta.',
        whatIs:
          'O ChatGPT é o assistente de IA da OpenAI. As pessoas usam para escrever, pesquisar, analisar arquivos, ter ideias e programar, na web e nos apps para computador e celular.',
        chooseVertal: [
          'Você quer o app pronto e no ar, não um código para colar em outro lugar.',
          'Você precisa de backend com banco de dados e login, sem configurar nada.',
          'Você quer domínio, conectores e publicação na mesma conta.',
        ],
        chooseOther: [
          'Você precisa principalmente de um assistente geral para escrever, pesquisar ou analisar.',
          'Você quer escolher entre os modelos da OpenAI.',
          'Você depende de recursos próprios do ChatGPT, como os GPTs personalizados.',
        ],
        faq: [
          {
            q: 'O Vertal Chat é uma boa alternativa ao ChatGPT?',
            a: 'Para criar apps e sites, sim: ele escreve o código, cria o backend e publica. Para perguntas do dia a dia os dois servem, e o ChatGPT tem mais recursos gerais.',
          },
          {
            q: 'O Vertal Chat usa o ChatGPT?',
            a: 'Não. O Vertal Chat roda na Vertal AI, o nosso próprio roteamento de modelos, e pode usar outros provedores. Ele não é o ChatGPT e não tem afiliação com a OpenAI.',
          },
          { q: 'Posso trazer um plano que fiz no ChatGPT?', a: 'Sim. Cole a ideia ou o plano no Vertal Chat e peça para ele criar.' },
        ],
      },
    },
  },
  {
    id: 'claude',
    name: 'Claude',
    maker: 'Anthropic',
    officialUrl: 'https://claude.ai/',
    searchedAs: ['claude', 'claude ai', 'anthropic claude', 'claude alternative'],
    paths: { en: '/claude-alternative', 'pt-BR': '/alternativa-ao-claude' },
    copy: {
      en: {
        title: 'Claude alternative for building apps | Vertal Chat',
        description:
          'Comparing Claude and Vertal Chat. Claude is a strong AI assistant; Vertal Chat focuses on building, hosting and publishing the app you describe.',
        h1: 'Vertal Chat: a Claude alternative for building apps',
        lead:
          'Claude is great at writing and reasoning through code. Vertal Chat is for when you want the result running: a live app with a backend and a domain. Here is how they compare.',
        whatIs:
          'Claude is the AI assistant made by Anthropic. It is known for careful writing, long documents and coding. With Claude Code it also works as a coding agent in the terminal and in code editors.',
        chooseVertal: [
          'You want a finished, published app rather than code to run yourself.',
          'You do not want to set up a development environment.',
          'You want a backend, connectors and your own domain in one place.',
        ],
        chooseOther: [
          'You work with long documents or want help with writing and analysis.',
          'You are a developer and want an agent such as Claude Code inside your own repository.',
          'You want to choose Claude models directly.',
        ],
        faq: [
          {
            q: 'Is Vertal Chat a Claude alternative?',
            a: 'For building and publishing apps, yes. For long-form writing and document work, Claude is the more complete tool.',
          },
          {
            q: 'Does Vertal Chat use Claude?',
            a: 'Vertal Chat runs on Vertal AI, our own model routing, and may fall back to other providers. It is not Claude and is not affiliated with Anthropic.',
          },
          { q: 'Can I use both?', a: 'Yes. Some people think through an idea in Claude and then ask Vertal Chat to build and publish it.' },
        ],
      },
      'pt-BR': {
        title: 'Alternativa ao Claude para criar apps | Vertal Chat',
        description:
          'Claude e Vertal Chat lado a lado. O Claude é um ótimo assistente de IA; o Vertal Chat é focado em criar, hospedar e publicar o app que você descreve.',
        h1: 'Vertal Chat: uma alternativa ao Claude para criar apps',
        lead:
          'O Claude é ótimo para escrever e raciocinar sobre código. O Vertal Chat é para quando você quer o resultado rodando: um app no ar, com backend e domínio. Veja a comparação.',
        whatIs:
          'O Claude é o assistente de IA da Anthropic. É conhecido pela escrita cuidadosa, por lidar bem com documentos longos e por programar. Com o Claude Code ele também atua como agente de programação no terminal e em editores de código.',
        chooseVertal: [
          'Você quer um app pronto e publicado, não um código para rodar sozinho.',
          'Você não quer montar ambiente de desenvolvimento.',
          'Você quer backend, conectores e domínio próprio num só lugar.',
        ],
        chooseOther: [
          'Você trabalha com documentos longos ou quer ajuda para escrever e analisar.',
          'Você programa e quer um agente como o Claude Code dentro do seu repositório.',
          'Você quer escolher os modelos Claude diretamente.',
        ],
        faq: [
          {
            q: 'O Vertal Chat é uma alternativa ao Claude?',
            a: 'Para criar e publicar apps, sim. Para textos longos e trabalho com documentos, o Claude é mais completo.',
          },
          {
            q: 'O Vertal Chat usa o Claude?',
            a: 'O Vertal Chat roda na Vertal AI, o nosso próprio roteamento de modelos, e pode usar outros provedores. Ele não é o Claude e não tem afiliação com a Anthropic.',
          },
          { q: 'Posso usar os dois?', a: 'Sim. Tem gente que amadurece a ideia no Claude e depois pede para o Vertal Chat criar e publicar.' },
        ],
      },
    },
  },
  {
    id: 'codex',
    name: 'Codex',
    maker: 'OpenAI',
    officialUrl: 'https://openai.com/codex/',
    searchedAs: ['codex', 'openai codex', 'chatgpt codex', 'codex alternative'],
    paths: { en: '/codex-alternative', 'pt-BR': '/alternativa-ao-codex' },
    copy: {
      en: {
        title: 'OpenAI Codex alternative for non-developers | Vertal Chat',
        description:
          'Codex is a coding agent for developers. Vertal Chat is for people who want the app built and published from a chat, with backend and domain included.',
        h1: 'Vertal Chat: an OpenAI Codex alternative if you do not code',
        lead:
          'Codex helps developers move faster in their own codebases. Vertal Chat starts from a conversation and ends with a published app. They solve different problems, so here is when each one fits.',
        whatIs:
          'Codex is the coding agent made by OpenAI. Developers use it to write features, fix bugs and review code in their own repositories, from the cloud, the terminal or a code editor.',
        chooseVertal: [
          'You do not program and want the app published by describing it.',
          'You want the backend, database and sign-in already set up.',
          'You want hosting and your own domain without configuring servers.',
        ],
        chooseOther: [
          'You are a developer working in an existing codebase.',
          'You want an agent that proposes changes and pull requests in your repository.',
          'You prefer working from the terminal or your editor.',
        ],
        faq: [
          {
            q: 'Is Vertal Chat an alternative to OpenAI Codex?',
            a: 'For people who want an app without writing code, yes. For developers who work in their own repositories every day, Codex is built for that job.',
          },
          {
            q: 'Is Vertal Chat related to OpenAI?',
            a: 'No. Vertal Chat is built by Vertal and runs on Vertal AI, our own model routing, with fallback to other providers. It is not affiliated with OpenAI.',
          },
          { q: 'Can a developer still use Vertal Chat?', a: 'Yes. You can export the project to GitHub and keep working in VS Code with the Vertal extension.' },
        ],
      },
      'pt-BR': {
        title: 'Alternativa ao OpenAI Codex para quem não programa | Vertal',
        description:
          'O Codex é um agente de programação para desenvolvedores. O Vertal Chat é para quem quer o app criado e publicado a partir de uma conversa, com backend e domínio.',
        h1: 'Vertal Chat: uma alternativa ao OpenAI Codex para quem não programa',
        lead:
          'O Codex ajuda desenvolvedores a ir mais rápido no próprio código. O Vertal Chat começa numa conversa e termina com o app publicado. Os dois resolvem problemas diferentes; veja quando cada um serve.',
        whatIs:
          'O Codex é o agente de programação da OpenAI. Desenvolvedores usam para escrever recursos, corrigir bugs e revisar código nos próprios repositórios, pela nuvem, pelo terminal ou pelo editor.',
        chooseVertal: [
          'Você não programa e quer o app publicado só descrevendo o que precisa.',
          'Você quer backend, banco de dados e login já configurados.',
          'Você quer hospedagem e domínio próprio sem configurar servidor.',
        ],
        chooseOther: [
          'Você é desenvolvedor e trabalha num código que já existe.',
          'Você quer um agente que proponha mudanças e pull requests no seu repositório.',
          'Você prefere trabalhar pelo terminal ou pelo editor.',
        ],
        faq: [
          {
            q: 'O Vertal Chat é uma alternativa ao OpenAI Codex?',
            a: 'Para quem quer um app sem escrever código, sim. Para desenvolvedores que trabalham no próprio repositório todo dia, o Codex foi feito para isso.',
          },
          {
            q: 'O Vertal Chat tem relação com a OpenAI?',
            a: 'Não. O Vertal Chat é feito pela Vertal e roda na Vertal AI, o nosso próprio roteamento de modelos, com outros provedores como reserva. Ele não tem afiliação com a OpenAI.',
          },
          { q: 'Quem programa também pode usar o Vertal Chat?', a: 'Sim. Você pode exportar o projeto para o GitHub e continuar no VS Code com a extensão da Vertal.' },
        ],
      },
    },
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    maker: 'DeepSeek',
    officialUrl: 'https://www.deepseek.com/',
    searchedAs: ['deepseek', 'deepseek chat', 'deep seek ai', 'deepseek alternative'],
    paths: { en: '/deepseek-alternative', 'pt-BR': '/alternativa-ao-deepseek' },
    copy: {
      en: {
        title: 'DeepSeek alternative that builds apps | Vertal Chat',
        description:
          'Comparing DeepSeek and Vertal Chat. DeepSeek offers a chat app and open-weight models; Vertal Chat builds, hosts and publishes the app you describe.',
        h1: 'Vertal Chat: a DeepSeek alternative that builds apps',
        lead:
          'DeepSeek is a popular choice for chatting with a capable model and for running open models yourself. Vertal Chat is for turning a conversation into a working app. Here is an honest comparison.',
        whatIs:
          'DeepSeek is an AI company based in China. It publishes open-weight language models, runs the DeepSeek chat app and offers an API for developers.',
        chooseVertal: [
          'You want an app or site built and online, not only an answer.',
          'You want a backend, connectors and a domain without setting them up.',
          'You prefer a hosted product with one account and clear credits.',
        ],
        chooseOther: [
          'You want open-weight models you can download and run yourself.',
          'You want a general-purpose chat app for everyday questions.',
          'You are building directly on a model API.',
        ],
        faq: [
          {
            q: 'Is Vertal Chat a DeepSeek alternative?',
            a: 'For building and publishing apps, yes. If you want open models to run on your own hardware, DeepSeek is the better fit.',
          },
          {
            q: 'Does Vertal Chat use DeepSeek models?',
            a: 'Vertal Chat runs on Vertal AI, our own model routing, and may fall back to other providers. It is not DeepSeek and is not affiliated with it.',
          },
          { q: 'Can I run Vertal Chat on my own server?', a: 'No. Vertal Chat is a hosted product. The apps it builds are regular code that you can export and host where you like.' },
        ],
      },
      'pt-BR': {
        title: 'Alternativa ao DeepSeek que cria apps | Vertal Chat',
        description:
          'DeepSeek e Vertal Chat lado a lado. O DeepSeek tem um app de chat e modelos abertos; o Vertal Chat cria, hospeda e publica o app que você descreve.',
        h1: 'Vertal Chat: uma alternativa ao DeepSeek que cria apps',
        lead:
          'O DeepSeek é uma escolha popular para conversar com um modelo capaz e para rodar modelos abertos por conta própria. O Vertal Chat serve para transformar a conversa num app funcionando. Veja a comparação.',
        whatIs:
          'A DeepSeek é uma empresa de IA da China. Ela publica modelos de linguagem com pesos abertos, mantém o app de chat DeepSeek e oferece uma API para desenvolvedores.',
        chooseVertal: [
          'Você quer um app ou site pronto e no ar, não só uma resposta.',
          'Você quer backend, conectores e domínio sem configurar nada.',
          'Você prefere um produto hospedado, com uma conta e créditos claros.',
        ],
        chooseOther: [
          'Você quer modelos com pesos abertos para baixar e rodar por conta própria.',
          'Você quer um app de chat geral para perguntas do dia a dia.',
          'Você está construindo direto em cima de uma API de modelo.',
        ],
        faq: [
          {
            q: 'O Vertal Chat é uma alternativa ao DeepSeek?',
            a: 'Para criar e publicar apps, sim. Se você quer modelos abertos rodando no seu próprio hardware, o DeepSeek serve melhor.',
          },
          {
            q: 'O Vertal Chat usa modelos da DeepSeek?',
            a: 'O Vertal Chat roda na Vertal AI, o nosso próprio roteamento de modelos, e pode usar outros provedores. Ele não é o DeepSeek e não tem afiliação com a empresa.',
          },
          { q: 'Posso rodar o Vertal Chat no meu servidor?', a: 'Não. O Vertal Chat é um produto hospedado. Os apps que ele cria são código comum, que você pode exportar e hospedar onde quiser.' },
        ],
      },
    },
  },
  {
    id: 'hermes',
    name: 'Hermes Agent',
    maker: 'Nous Research',
    officialUrl: 'https://hermes-agent.nousresearch.com/',
    searchedAs: ['hermes', 'hermes agent', 'hermes ai', 'nous hermes', 'hermes agent alternative'],
    paths: { en: '/hermes-agent-alternative', 'pt-BR': '/alternativa-ao-hermes-agent' },
    copy: {
      en: {
        title: 'Hermes Agent alternative with nothing to install | Vertal Chat',
        description:
          'Hermes Agent by Nous Research is an open-source agent you host yourself. Vertal Chat runs in the browser and builds, hosts and publishes your app.',
        h1: 'Vertal Chat: a Hermes Agent alternative with nothing to install',
        lead:
          'Hermes Agent gives you an open-source agent that you run and control. Vertal Chat gives you a hosted chat that builds and publishes apps. Both are good at different things.',
        whatIs:
          'Hermes Agent is an open-source AI agent from Nous Research, released under the MIT license. You run it on your own computer or server, connect the model you prefer and talk to it from the terminal, a desktop app or messaging apps. It keeps a memory across sessions. Nous Research also makes the Hermes family of open-weight models.',
        chooseVertal: [
          'You do not want to install, host or update anything.',
          'You want a finished web app with a backend and a domain, not an agent to configure.',
          'You prefer one account with credits instead of managing model API keys.',
        ],
        chooseOther: [
          'You want open source and full control over where the agent runs.',
          'You want to bring your own model or run one locally.',
          'You want one agent across the terminal and apps such as Telegram, Discord or Slack.',
        ],
        faq: [
          {
            q: 'Is Vertal Chat an alternative to Hermes Agent?',
            a: 'If you want a hosted chat that builds and publishes apps, yes. If you want an open-source agent on your own machine, Hermes Agent is the right choice, and Vertal Chat is not open source.',
          },
          {
            q: 'Is Vertal Chat related to Nous Research or the Hermes models?',
            a: 'No. Vertal Chat is built by Vertal and runs on Vertal AI, our own model routing, with fallback to other providers. It is not affiliated with Nous Research.',
          },
          { q: 'Does Vertal Chat remember things?', a: 'Yes. It keeps a memory of what you tell it, so you do not have to repeat your preferences.' },
        ],
      },
      'pt-BR': {
        title: 'Alternativa ao Hermes Agent sem instalar nada | Vertal Chat',
        description:
          'O Hermes Agent, da Nous Research, é um agente open source que você mesmo hospeda. O Vertal Chat roda no navegador e cria, hospeda e publica o seu app.',
        h1: 'Vertal Chat: uma alternativa ao Hermes Agent sem instalar nada',
        lead:
          'O Hermes Agent entrega um agente open source que você roda e controla. O Vertal Chat entrega um chat hospedado que cria e publica apps. Cada um é bom numa coisa.',
        whatIs:
          'O Hermes Agent é um agente de IA open source da Nous Research, sob a licença MIT. Você roda no seu computador ou servidor, conecta o modelo que preferir e conversa pelo terminal, por um app de computador ou por apps de mensagem. Ele guarda memória entre as sessões. A Nous Research também faz a família de modelos abertos Hermes.',
        chooseVertal: [
          'Você não quer instalar, hospedar nem atualizar nada.',
          'Você quer um app web pronto, com backend e domínio, não um agente para configurar.',
          'Você prefere uma conta com créditos a gerenciar chaves de API de modelos.',
        ],
        chooseOther: [
          'Você quer open source e controle total de onde o agente roda.',
          'Você quer usar o seu próprio modelo ou rodar um localmente.',
          'Você quer um agente só no terminal e em apps como Telegram, Discord ou Slack.',
        ],
        faq: [
          {
            q: 'O Vertal Chat é uma alternativa ao Hermes Agent?',
            a: 'Se você quer um chat hospedado que cria e publica apps, sim. Se você quer um agente open source na sua máquina, o Hermes Agent é a escolha certa, e o Vertal Chat não é open source.',
          },
          {
            q: 'O Vertal Chat tem relação com a Nous Research ou com os modelos Hermes?',
            a: 'Não. O Vertal Chat é feito pela Vertal e roda na Vertal AI, o nosso próprio roteamento de modelos, com outros provedores como reserva. Ele não tem afiliação com a Nous Research.',
          },
          { q: 'O Vertal Chat lembra das coisas?', a: 'Sim. Ele guarda uma memória do que você conta, para você não repetir as suas preferências.' },
        ],
      },
    },
  },
  {
    id: 'adaptive',
    name: 'Adaptive',
    maker: 'Adaptive Computer, Inc.',
    officialUrl: 'https://adaptive.ai/',
    searchedAs: ['adaptive', 'adaptive ai', 'adaptive.ai', 'adaptive computer', 'adaptive ai alternative'],
    paths: { en: '/adaptive-ai-alternative', 'pt-BR': '/alternativa-ao-adaptive-ai' },
    copy: {
      en: {
        title: 'Adaptive AI alternative for building apps | Vertal Chat',
        description:
          'Comparing Adaptive (adaptive.ai) and Vertal Chat. Adaptive runs business agents and workflows; Vertal Chat builds apps with code you can keep.',
        h1: 'Vertal Chat: an Adaptive AI alternative for building apps',
        lead:
          'Adaptive and Vertal Chat both start from plain English. Adaptive leans toward agents that keep doing business tasks for you; Vertal Chat leans toward building and publishing apps. Here is how to choose.',
        whatIs:
          'Adaptive (adaptive.ai) is an AI agent platform. You describe what you need, connect tools such as Gmail, Slack and Google Sheets, and its agents build and run workflows and apps for you.',
        chooseVertal: [
          'You want the app’s source code (React, Vite and Tailwind) and the option to take it to GitHub.',
          'You want Web3 features such as wallets, tokens and smart contracts.',
          'You want to register your domain and publish from the same account.',
        ],
        chooseOther: [
          'Your main goal is recurring business work done by agents, such as follow-ups, reports or inbox triage.',
          'You want agents that run on a schedule and ask for approval on sensitive steps.',
          'You want to manage it from Adaptive’s iPhone app.',
        ],
        faq: [
          {
            q: 'Is Vertal Chat an alternative to Adaptive?',
            a: 'For building and publishing apps, yes. For always-on business agents that run your recurring tasks, Adaptive is focused on that job.',
          },
          {
            q: 'Is Vertal Chat related to Adaptive?',
            a: 'No. Vertal Chat is built by Vertal. It is not affiliated with Adaptive Computer, Inc.',
          },
          { q: 'Do I own what Vertal Chat builds?', a: 'You get the app as regular React code, and you can export it to GitHub.' },
        ],
      },
      'pt-BR': {
        title: 'Alternativa ao Adaptive AI para criar apps | Vertal Chat',
        description:
          'Adaptive (adaptive.ai) e Vertal Chat lado a lado. O Adaptive roda agentes e fluxos de negócio; o Vertal Chat cria apps com um código que é seu.',
        h1: 'Vertal Chat: uma alternativa ao Adaptive AI para criar apps',
        lead:
          'O Adaptive e o Vertal Chat começam do mesmo jeito: você descreve o que quer. O Adaptive puxa para agentes que seguem fazendo tarefas do negócio; o Vertal Chat puxa para criar e publicar apps. Veja como escolher.',
        whatIs:
          'O Adaptive (adaptive.ai) é uma plataforma de agentes de IA. Você descreve o que precisa, conecta ferramentas como Gmail, Slack e Google Sheets, e os agentes dele criam e rodam fluxos e apps para você.',
        chooseVertal: [
          'Você quer o código-fonte do app (React, Vite e Tailwind) e poder levar para o GitHub.',
          'Você quer recursos Web3, como carteiras, tokens e contratos inteligentes.',
          'Você quer registrar o domínio e publicar na mesma conta.',
        ],
        chooseOther: [
          'O seu foco é trabalho recorrente feito por agentes, como follow-ups, relatórios ou triagem de e-mail.',
          'Você quer agentes que rodam em horários marcados e pedem aprovação nos passos sensíveis.',
          'Você quer acompanhar tudo pelo app do Adaptive para iPhone.',
        ],
        faq: [
          {
            q: 'O Vertal Chat é uma alternativa ao Adaptive?',
            a: 'Para criar e publicar apps, sim. Para agentes de negócio sempre ligados, que cuidam de tarefas recorrentes, o Adaptive é focado nisso.',
          },
          {
            q: 'O Vertal Chat tem relação com o Adaptive?',
            a: 'Não. O Vertal Chat é feito pela Vertal. Ele não tem afiliação com a Adaptive Computer, Inc.',
          },
          { q: 'O que o Vertal Chat cria é meu?', a: 'Você recebe o app como código React comum e pode exportar para o GitHub.' },
        ],
      },
    },
  },
]

/** Textos de interface das páginas de comparação. */
export const COMPARISON_UI: Record<ComparisonLang, {
  whatIsTitle: (name: string) => string
  chooseVertalTitle: string
  chooseOtherTitle: (name: string) => string
  aboutVertalTitle: string
  aboutVertal: string
  searchedAs: string
  officialSite: (name: string) => string
  faqTitle: string
  freeQ: string
  freeA: string
  otherComparisons: string
  backToChat: string
  reviewed: string
  trademark: (name: string, maker: string) => string
  cta: string
  breadcrumbAlternatives: string
}> = {
  en: {
    whatIsTitle: (name) => `What ${name} is`,
    chooseVertalTitle: 'Pick Vertal Chat if',
    chooseOtherTitle: (name) => `Pick ${name} if`,
    aboutVertalTitle: 'What Vertal Chat is',
    aboutVertal:
      'Vertal Chat is an AI chat that answers questions and builds what you describe: a React app with a live preview, a backend with database and sign-in, connectors such as GitHub, Gmail, Slack and Stripe, and publishing on your own domain. It runs on Vertal AI, our own model routing, with fallback to other providers. There is a free plan to start.',
    searchedAs: 'Also searched as',
    officialSite: (name) => `${name} official site`,
    faqTitle: 'Questions',
    freeQ: 'Is Vertal Chat free?',
    freeA: 'There is a free plan to get started. After that you use credits or a paid plan. Current prices are on the pricing page.',
    otherComparisons: 'Other comparisons',
    backToChat: 'About Vertal Chat',
    reviewed: `Information about other products was checked on their public pages on ${CHAT_SEO_REVIEWED} and may have changed since.`,
    trademark: (name, maker) =>
      `${name} is a trademark of ${maker}. Vertal Chat is not affiliated with, endorsed by or sponsored by ${maker}. The name is used only to describe and compare products.`,
    cta: 'Try Vertal Chat for free',
    breadcrumbAlternatives: 'Alternatives',
  },
  'pt-BR': {
    whatIsTitle: (name) => `O que é o ${name}`,
    chooseVertalTitle: 'Escolha o Vertal Chat se',
    chooseOtherTitle: (name) => `Escolha o ${name} se`,
    aboutVertalTitle: 'O que é o Vertal Chat',
    aboutVertal:
      'O Vertal Chat é um chat de IA que responde perguntas e cria o que você descreve: um app React com prévia ao vivo, backend com banco de dados e login, conectores como GitHub, Gmail, Slack e Stripe, e publicação no seu próprio domínio. Ele roda na Vertal AI, o nosso próprio roteamento de modelos, com outros provedores como reserva. Há um plano grátis para começar.',
    searchedAs: 'Também pesquisado como',
    officialSite: (name) => `Site oficial do ${name}`,
    faqTitle: 'Perguntas frequentes',
    freeQ: 'O Vertal Chat é grátis?',
    freeA: 'Há um plano grátis para começar. Depois você usa créditos ou um plano pago. Os preços atuais ficam na página de planos.',
    otherComparisons: 'Outras comparações',
    backToChat: 'Sobre o Vertal Chat',
    reviewed: `As informações sobre os outros produtos foram conferidas nas páginas públicas deles em ${CHAT_SEO_REVIEWED} e podem ter mudado.`,
    trademark: (name, maker) =>
      `${name} é marca de ${maker}. O Vertal Chat não tem afiliação, endosso nem patrocínio de ${maker}. O nome aparece só para descrever e comparar produtos.`,
    cta: 'Experimentar o Vertal Chat grátis',
    breadcrumbAlternatives: 'Alternativas',
  },
}

/** FAQ completo de uma comparação (o mesmo da página e do JSON-LD FAQPage). */
export function comparisonFaq(c: ChatComparison, lang: ComparisonLang): ChatFaq[] {
  const ui = COMPARISON_UI[lang]
  return [...c.copy[lang].faq, { q: ui.freeQ, a: ui.freeA }]
}

/** Todos os endereços das páginas do Vertal Chat (landing + comparações). */
export function vertalChatSeoPaths(): string[] {
  return [
    ...CHAT_LANDINGS.map((l) => l.path),
    ...CHAT_COMPARISONS.flatMap((c) => [c.paths.en, c.paths['pt-BR']]),
  ]
}

/** Interruptor do build: VERTAL_CHAT_SEO=false tira as páginas. Ligado por padrão. */
export function isVertalChatSeoEnabled(env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}): boolean {
  return String(env.VERTAL_CHAT_SEO ?? '').trim().toLowerCase() !== 'false'
}

/**
 * Parâmetros de marketing que NÃO mandam o visitante deslogado de /chat para o /builder
 * (anúncios e links de indicação ainda veem a landing). Qualquer outro parâmetro mantém o
 * comportamento antigo de /chat → /builder com a query.
 */
export const CHAT_MARKETING_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid', 'msclkid', 'ref', 'lang']
