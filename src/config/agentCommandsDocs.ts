/**
 * Página pública (SEO) "Comandos /, conectores guiados e memória que aprende" do agente do Vertal Dev.
 * Inglês (x-default, padrão do site), português (Brasil) e espanhol. Usado pelo build
 * (vite-plugins/agentCommandsDocs.ts, HTML estático com o texto inteiro, sem precisar de JavaScript)
 * e pela seção da documentação (src/pages/DocsPage.tsx).
 *
 * Honestidade: enquanto o recurso não está no ar para todos (VITE_VERTAL_COMMANDS desligado no build),
 * a página e a seção mostram o selo "Coming soon / Em breve / Próximamente".
 * Interruptor da página: VERTAL_AGENT_COMMANDS_SEO=false tira as páginas e as entradas do sitemap.
 */
export type AgentDocsLang = 'en' | 'pt-BR' | 'es'

export interface AgentDocsCopy {
  lang: AgentDocsLang
  ogLocale: string
  path: string
  title: string
  description: string
  h1: string
  lead: string
  soon: string
  live: string
  sections: Array<{ id: string; h2: string; paragraphs: string[]; examples?: string[] }>
  commandsTitle: string
  commands: Array<[string, string]>
  faqTitle: string
  faq: Array<{ q: string; a: string }>
  cta: string
  docsLink: string
  languages: string
}

export const AGENT_DOCS_PATHS: Record<AgentDocsLang, string> = {
  en: '/docs/ai-agent-commands',
  'pt-BR': '/docs/comandos-agente-ia',
  es: '/es/docs/comandos-agente-ia',
}

export const AGENT_DOCS: AgentDocsCopy[] = [
  {
    lang: 'en',
    ogLocale: 'en_US',
    path: AGENT_DOCS_PATHS.en,
    title: 'Slash commands, connectors and memory for your AI coding agent',
    description:
      'Type / in Vertal Chat and Vibe Code: connect APIs safely (keys go to your vault, never the chat) and an AI agent that learns from its own fixed errors.',
    h1: 'Slash commands, guided connectors and an AI agent that learns from its mistakes',
    lead:
      'Vertal Dev is an AI app builder for vibe coding. Its AI coding agent works in Vertal Chat and Vibe Code. Type / to see every command, let the agent guide you to the right connector, and keep API keys in your encrypted vault.',
    soon: 'Coming soon — rolling out to early accounts first',
    live: 'Available',
    sections: [
      {
        id: 'slash-commands',
        h2: 'Slash commands (/)',
        paragraphs: [
          'Type / in the message box and a short, searchable list opens with what each command does. Use the arrow keys and Enter, or tap. Commands work in English, Portuguese and Spanish.',
        ],
        examples: ['/help', '/connect vertal-ai', '/connect spotify', '/keys STRIPE_SECRET_KEY', '/memory', '/forget my old address', '/credits', '/web latest React release'],
      },
      {
        id: 'guided-connectors',
        h2: 'Guided connectors and API keys',
        paragraphs: [
          'When your request needs a service, the agent suggests the right command in one or two sentences and walks you through it. At most one tip per message; you can dismiss it or turn tips off.',
          'Vertal AI (AI inside your app) turns on with one click. OAuth services such as Spotify, Gmail, GitHub and Slack open their own sign-in page. Services that use an API key open a masked card that saves the key straight into your encrypted vault.',
          'API keys never go into the chat or to the AI model. If you paste a key by mistake, it is not sent: Vertal moves it to the vault card so you can save or discard it. The agent only sees “connected”.',
        ],
        examples: ['“Build a playlist app with my Spotify” → tip: /connect spotify', '“Add a chatbot to my store” → tip: /connect vertal-ai (one click)', '“Charge with Stripe” → /connect stripe opens the masked key card'],
      },
      {
        id: 'memory',
        h2: 'An AI agent with memory that learns from errors',
        paragraphs: [
          'The agent remembers your preferences and the lessons from build, runtime and lint errors it already fixed: the error signature plus the fix that worked. If the same error comes back, it also records that the last fix did not solve it, so it does not repeat it.',
          'Before writing or fixing code, it looks up relevant lessons and uses them as reference data, with a size limit. Secrets are never stored. See everything with /memory and delete with /forget (or /forget all).',
        ],
        examples: ['/memory', '/forget formatPrice', '/forget all'],
      },
    ],
    commandsTitle: 'Commands',
    commands: [
      ['/help', 'Lists every command and turns guide tips on or off'],
      ['/connect [name]', 'Turns on a connector (vertal-ai, spotify, github…) or opens the list'],
      ['/keys [VARIABLE]', 'Saves an API key in your vault with a masked card, or opens the vault'],
      ['/memory', 'Shows what Vertal remembers, including lessons from fixed errors'],
      ['/forget <text | all>', 'Deletes matching memories'],
      ['/credits', 'Shows your credit balance'],
      ['/web <topic>', 'Searches the web and answers with sources (Vertal Chat)'],
    ],
    faqTitle: 'Questions',
    faq: [
      { q: 'How do I connect an API without pasting the key in the chat?', a: 'Type /connect followed by the service, or /keys VARIABLE_NAME. A masked card saves the key in your encrypted vault. The chat and the AI model never receive it.' },
      { q: 'What happens if I paste an API key in the message by accident?', a: 'The message is not sent. Vertal detects the key and moves it to the vault card, where you can save it or discard it.' },
      { q: 'How does the AI agent learn from its own mistakes?', a: 'It saves the error signature and the fix. If the error does not come back on your next request, the fix becomes a lesson; if it comes back, the agent notes that the fix did not work. Lessons are used as reference data before new fixes.' },
      { q: 'Can I see or delete what the agent remembers?', a: 'Yes. /memory shows everything, /forget deletes what matches your text, and /forget all clears it. You can also turn memory off.' },
      { q: 'Which languages do the commands support?', a: 'English, Portuguese and Spanish names all work, for example /connect, /conectar; /forget, /esquecer, /olvidar.' },
    ],
    cta: 'Start building for free',
    docsLink: 'All documentation',
    languages: 'Languages',
  },
  {
    lang: 'pt-BR',
    ogLocale: 'pt_BR',
    path: AGENT_DOCS_PATHS['pt-BR'],
    title: 'Comandos /, conectores e memória para seu agente de IA',
    description:
      'Digite / no Vertal Chat e no Vibe Code: conecte APIs com segurança (chave no cofre, nunca no chat) e um agente de IA que aprende com os erros que já corrigiu.',
    h1: 'Comandos /, conectores guiados e um agente de IA que aprende com os próprios erros',
    lead:
      'O Vertal Dev é uma plataforma para criar apps com IA (vibe coding). O agente de programação funciona no Vertal Chat e no Vibe Code. Digite / para ver os comandos, deixe o agente indicar o conector certo e guarde as chaves de API no seu cofre cifrado.',
    soon: 'Em breve — liberando primeiro para algumas contas',
    live: 'Disponível',
    sections: [
      {
        id: 'slash-commands',
        h2: 'Comandos com barra (/)',
        paragraphs: ['Digite / na caixa de mensagem e abre uma lista curta e filtrável com o que cada comando faz. Use as setas e Enter, ou toque. Os comandos funcionam em português, inglês e espanhol.'],
        examples: ['/ajuda', '/conectar vertal-ai', '/conectar spotify', '/chaves STRIPE_SECRET_KEY', '/memoria', '/esquecer meu endereço antigo', '/creditos', '/busca-web nova versão do React'],
      },
      {
        id: 'guided-connectors',
        h2: 'Conectores guiados e chaves de API',
        paragraphs: [
          'Quando o pedido precisa de um serviço, o agente sugere o comando certo em uma ou duas frases e conduz passo a passo. No máximo uma dica por mensagem; dá para dispensar ou desligar.',
          'A Vertal AI (IA dentro do seu app) liga com um clique. Serviços com OAuth, como Spotify, Gmail, GitHub e Slack, abrem a própria página de login. Serviços com chave de API abrem um cartão mascarado que salva a chave direto no seu cofre cifrado.',
          'Chave de API nunca vai para o chat nem para o modelo de IA. Se você colar uma chave sem querer, ela não é enviada: a Vertal leva para o cartão do cofre para salvar ou descartar. O agente só vê “conectado”.',
        ],
        examples: ['“Crie um app de playlists com meu Spotify” → dica: /conectar spotify', '“Coloque um chatbot na minha loja” → dica: /conectar vertal-ai (um clique)', '“Cobrar com Stripe” → /conectar stripe abre o cartão de chave mascarado'],
      },
      {
        id: 'memory',
        h2: 'Agente de IA com memória que aprende com erros',
        paragraphs: [
          'O agente lembra suas preferências e as lições dos erros de build, execução e lint que já corrigiu: a assinatura do erro e a correção que funcionou. Se o mesmo erro volta, ele anota que aquela correção não resolveu, para não repetir.',
          'Antes de escrever ou corrigir código, ele busca as lições relevantes e usa como dados de referência, com limite de tamanho. Segredos nunca são guardados. Veja tudo com /memoria e apague com /esquecer (ou /esquecer tudo).',
        ],
        examples: ['/memoria', '/esquecer formatPrice', '/esquecer tudo'],
      },
    ],
    commandsTitle: 'Comandos',
    commands: [
      ['/ajuda', 'Lista os comandos e liga/desliga as dicas do guia'],
      ['/conectar [nome]', 'Liga um conector (vertal-ai, spotify, github…) ou abre a lista'],
      ['/chaves [VARIAVEL]', 'Salva uma chave de API no cofre com cartão mascarado, ou abre o cofre'],
      ['/memoria', 'Mostra o que a Vertal lembra, incluindo lições de erros corrigidos'],
      ['/esquecer <texto | tudo>', 'Apaga as memórias que combinam'],
      ['/creditos', 'Mostra seu saldo de créditos'],
      ['/busca-web <assunto>', 'Pesquisa na web e responde com fontes (Vertal Chat)'],
    ],
    faqTitle: 'Perguntas',
    faq: [
      { q: 'Como conecto uma API sem colar a chave no chat?', a: 'Digite /conectar e o serviço, ou /chaves NOME_DA_VARIAVEL. Um cartão mascarado salva a chave no seu cofre cifrado. O chat e o modelo de IA nunca recebem a chave.' },
      { q: 'E se eu colar uma chave de API na mensagem sem querer?', a: 'A mensagem não é enviada. A Vertal detecta a chave e leva para o cartão do cofre, onde você salva ou descarta.' },
      { q: 'Como o agente de IA aprende com os próprios erros?', a: 'Ele guarda a assinatura do erro e a correção. Se o erro não volta no pedido seguinte, a correção vira lição; se volta, ele anota que não funcionou. As lições entram como dados de referência antes de novas correções.' },
      { q: 'Posso ver ou apagar o que o agente lembra?', a: 'Sim. /memoria mostra tudo, /esquecer apaga o que combina com o texto e /esquecer tudo limpa. Também dá para desligar a memória.' },
      { q: 'Em quais idiomas os comandos funcionam?', a: 'Português, inglês e espanhol, por exemplo /conectar, /connect; /esquecer, /forget, /olvidar.' },
    ],
    cta: 'Começar grátis',
    docsLink: 'Toda a documentação',
    languages: 'Idiomas',
  },
  {
    lang: 'es',
    ogLocale: 'es_ES',
    path: AGENT_DOCS_PATHS.es,
    title: 'Comandos /, conectores y memoria para tu agente de IA',
    description:
      'Escribe / en Vertal Chat y Vibe Code: conecta APIs con seguridad (la clave va a tu bóveda, nunca al chat) y un agente de IA que aprende de los errores que ya corrigió.',
    h1: 'Comandos /, conectores guiados y un agente de IA que aprende de sus errores',
    lead:
      'Vertal Dev es una plataforma para crear apps con IA (vibe coding). El agente de programación funciona en Vertal Chat y Vibe Code. Escribe / para ver los comandos, deja que el agente te indique el conector correcto y guarda las claves de API en tu bóveda cifrada.',
    soon: 'Próximamente — primero para algunas cuentas',
    live: 'Disponible',
    sections: [
      {
        id: 'slash-commands',
        h2: 'Comandos con barra (/)',
        paragraphs: ['Escribe / en el mensaje y se abre una lista corta y filtrable con lo que hace cada comando. Usa las flechas y Enter, o toca. Los comandos funcionan en español, inglés y portugués.'],
        examples: ['/ayuda', '/conectar vertal-ai', '/conectar spotify', '/claves STRIPE_SECRET_KEY', '/memoria', '/olvidar mi dirección anterior', '/creditos', '/buscar-web nueva versión de React'],
      },
      {
        id: 'guided-connectors',
        h2: 'Conectores guiados y claves de API',
        paragraphs: [
          'Cuando tu pedido necesita un servicio, el agente sugiere el comando correcto en una o dos frases y te guía paso a paso. Como máximo una sugerencia por mensaje; puedes descartarla o desactivarla.',
          'Vertal AI (IA dentro de tu app) se activa con un clic. Los servicios con OAuth, como Spotify, Gmail, GitHub y Slack, abren su propia página de inicio de sesión. Los servicios con clave de API abren una tarjeta enmascarada que guarda la clave directo en tu bóveda cifrada.',
          'Las claves de API nunca van al chat ni al modelo de IA. Si pegas una clave por error, no se envía: Vertal la lleva a la tarjeta de la bóveda para guardarla o descartarla. El agente solo ve “conectado”.',
        ],
        examples: ['“Crea una app de playlists con mi Spotify” → sugerencia: /conectar spotify', '“Agrega un chatbot a mi tienda” → sugerencia: /conectar vertal-ai (un clic)', '“Cobrar con Stripe” → /conectar stripe abre la tarjeta enmascarada'],
      },
      {
        id: 'memory',
        h2: 'Agente de IA con memoria que aprende de los errores',
        paragraphs: [
          'El agente recuerda tus preferencias y las lecciones de los errores de compilación, ejecución y lint que ya corrigió: la firma del error y la corrección que funcionó. Si el mismo error vuelve, anota que esa corrección no lo resolvió, para no repetirla.',
          'Antes de escribir o corregir código, busca las lecciones relevantes y las usa como datos de referencia, con límite de tamaño. Nunca guarda secretos. Mira todo con /memoria y borra con /olvidar (o /olvidar todo).',
        ],
        examples: ['/memoria', '/olvidar formatPrice', '/olvidar todo'],
      },
    ],
    commandsTitle: 'Comandos',
    commands: [
      ['/ayuda', 'Lista los comandos y activa/desactiva las sugerencias'],
      ['/conectar [nombre]', 'Activa un conector (vertal-ai, spotify, github…) o abre la lista'],
      ['/claves [VARIABLE]', 'Guarda una clave de API en la bóveda con tarjeta enmascarada, o abre la bóveda'],
      ['/memoria', 'Muestra lo que Vertal recuerda, incluidas lecciones de errores corregidos'],
      ['/olvidar <texto | todo>', 'Borra los recuerdos que coinciden'],
      ['/creditos', 'Muestra tu saldo de créditos'],
      ['/buscar-web <tema>', 'Busca en la web y responde con fuentes (Vertal Chat)'],
    ],
    faqTitle: 'Preguntas',
    faq: [
      { q: '¿Cómo conecto una API sin pegar la clave en el chat?', a: 'Escribe /conectar y el servicio, o /claves NOMBRE_DE_VARIABLE. Una tarjeta enmascarada guarda la clave en tu bóveda cifrada. El chat y el modelo de IA nunca la reciben.' },
      { q: '¿Qué pasa si pego una clave de API en el mensaje por error?', a: 'El mensaje no se envía. Vertal detecta la clave y la lleva a la tarjeta de la bóveda, donde la guardas o la descartas.' },
      { q: '¿Cómo aprende el agente de IA de sus propios errores?', a: 'Guarda la firma del error y la corrección. Si el error no vuelve en tu siguiente pedido, la corrección se vuelve lección; si vuelve, anota que no funcionó. Las lecciones se usan como datos de referencia antes de nuevas correcciones.' },
      { q: '¿Puedo ver o borrar lo que recuerda el agente?', a: 'Sí. /memoria muestra todo, /olvidar borra lo que coincide con el texto y /olvidar todo lo limpia. También puedes desactivar la memoria.' },
      { q: '¿En qué idiomas funcionan los comandos?', a: 'Español, inglés y portugués, por ejemplo /conectar, /connect; /olvidar, /forget, /esquecer.' },
    ],
    cta: 'Empieza gratis',
    docsLink: 'Toda la documentación',
    languages: 'Idiomas',
  },
]

/** Página publicada no build? (padrão sim, com selo "em breve" enquanto o recurso não está no ar). */
export function isAgentCommandsSeoEnabled(env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}): boolean {
  return String(env.VERTAL_AGENT_COMMANDS_SEO ?? '').trim().toLowerCase() !== 'false'
}

/** Recurso no ar para o público? Mesma flag de build da paleta (VITE_VERTAL_COMMANDS). */
export function agentCommandsLive(env: Record<string, unknown> | undefined): boolean {
  return /^(1|true|yes|on|sim)$/i.test(String(env?.VITE_VERTAL_COMMANDS ?? '').trim())
}
