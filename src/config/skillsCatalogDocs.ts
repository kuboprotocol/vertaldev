/**
 * Página pública "Skills Vertal" da documentação do Vertal Dev: o catálogo vertal-skills (5.000 Agent Skills
 * no formato SKILL.md) que o Vertal Chat e o Vibe Code usam, e o nível de 1.000 dos apps LOUCA, MABUX e Picucho.
 * Português (Brasil) e inglês (x-default). HTML estático com o texto inteiro, gerado no build por
 * vite-plugins/skillsCatalogDocs.ts (mesmo padrão de memoryImportDocs / tradeAiDocs).
 *
 * Tudo aqui foi conferido no código e no catálogo publicado (19/12/2026):
 * - supabase/functions/_shared/skillsCatalog (até 3 skills por pedido, referência em mensagem separada, mídia fora do chat)
 * - índice https://vertal-skills.kuboprotocol.workers.dev/index.json (5.000; MIT 3.515, Apache-2.0 1.485; 162 repositórios)
 * Sem preço novo: usar skills não tem custo próprio.
 * Interruptor da página: VERTAL_SKILLS_DOCS_SEO=false tira as páginas e as entradas do sitemap.
 */
export type SkillsDocsLang = 'en' | 'pt-BR'

export interface SkillsDocsSection {
  id: string
  h2: string
  paragraphs?: string[]
  items?: string[]
}

export interface SkillsDocsCopy {
  lang: SkillsDocsLang
  ogLocale: string
  path: string
  title: string
  description: string
  h1: string
  status: string
  lead: string
  sections: SkillsDocsSection[]
  apps: { id: string; h2: string; intro: string; head: [string, string, string]; rows: Array<[string, string, string]>; note: string }
  examples: { h2: string; items: string[] }
  faqTitle: string
  faq: Array<{ q: string; a: string }>
  cta: string
  docsLink: string
  languages: string
  keywords: string[]
}

export const SKILLS_CATALOG_REPO_URL = 'https://gitmoon.dev/kuboprotocol/vertal-skills'
export const SKILLS_CATALOG_NOTICE_URL = 'https://vertal-skills.kuboprotocol.workers.dev/NOTICE.md'
export const SKILLS_CATALOG_INDEX_URL = 'https://vertal-skills.kuboprotocol.workers.dev/index.json'

export const SKILLS_DOCS_PATHS: Record<SkillsDocsLang, string> = {
  en: '/docs/vertal-skills',
  'pt-BR': '/docs/skills-vertal',
}

export const SKILLS_DOCS: SkillsDocsCopy[] = [
  {
    lang: 'en',
    ogLocale: 'en_US',
    path: SKILLS_DOCS_PATHS.en,
    title: 'Vertal Skills: 5,000 Agent Skills built into Vertal Dev',
    description:
      'Vertal Chat and Vibe Code read 5,000 open-source Agent Skills (SKILL.md) and pick the 1 to 3 that fit your request. Free, nothing to install.',
    h1: 'Vertal Skills',
    status: 'On for every account · free',
    lead:
      'A skill is a short guide, written by people who know the subject, that teaches the agent how to do one job well: a cash flow spreadsheet, a contract review, unit tests, a database migration plan. Vertal Dev has 5,000 of them. You don’t install or pick anything. Ask the way you always do, and the agent reads the ones that match.',
    sections: [
      {
        id: 'what-is-a-skill',
        h2: 'What a skill is',
        paragraphs: [
          'Skills use the open Agent Skills format: a folder with a SKILL.md file that has a name, a one-line description and the instructions. Every skill in the catalog comes from a public project under the MIT or Apache-2.0 license, and its text is kept exactly as the author wrote it.',
          'The catalog left out duplicates, skills that need a paid key for another service, skills that clash with Vertal’s own rules, skills without a clear license, broken ones and anything with a security risk.',
        ],
      },
      {
        id: 'how-the-agent-picks',
        h2: 'How the agent picks',
        items: [
          'On every message, the agent searches the catalog by name, description and topic. It understands requests in Portuguese and in English.',
          'It uses at most 3 skills per request, never the whole catalog. Small talk like “hi” brings in none.',
          'The agent turns the skill into actions with the app’s tools, without naming it. It keeps its own rules, your language and the way you like answers.',
          'In Vertal Chat, skills about music, voice, video and images stay out. Those jobs go to Vertal’s own creative tools.',
        ],
      },
      {
        id: 'learns-on-its-own',
        h2: 'Learns on its own',
        items: [
          'You never have to know skills exist. Ask for what you want, like “build me an app” or “set up a cash-flow sheet”, and the agent picks the method and does the work with the app’s real tools.',
          'When a task is really done and you don’t complain, the agent saves the method as a skill of its own. After it works twice, it becomes the first choice for similar requests in every Vertal app. If people complain, it gets demoted.',
          'Learned skills keep only the type of request and the steps that worked: no names, emails, links or anything else of yours.',
          'Every day the agent looks for new public skills (open source repositories and videos about agents). A new one only joins after the same checks as the catalog: open license, security, no paid key, no duplicates.',
          'Some things it will not learn or do: get around captchas or site blocks, trade or move money without your OK at that moment, or post anywhere other than your own account through the official route.',
        ],
      },
      {
        id: 'names-and-mcp',
        h2: 'Names, and how skills live with the Vertal MCP',
        paragraphs: [
          'There are three kinds of tools, each with its own name so nothing clashes: Vertal’s built-in tools (no prefix), tools from the Vertal MCP server (vertal.*), and catalog skills (skill.<author>.<name>, for example skill.obra.test-driven-development).',
          'When two of them cover the same job, the order is: built-in tool first, then vertal.*, then skill.*. A skill never replaces something Vertal already does itself.',
        ],
      },
      {
        id: 'no-empty-promises',
        h2: 'No empty promises',
        paragraphs: [
          'Some skills assume the agent can run a script, open a browser or use a program the app doesn’t have. When that happens, the agent explains the steps or hands you the finished code, and says plainly that it did not run it. It never says it did something it didn’t do.',
        ],
      },
      {
        id: 'price',
        h2: 'Price',
        paragraphs: [
          'Skills are free. They have no price of their own: a conversation costs the same with or without them.',
        ],
      },
      {
        id: 'licenses',
        h2: 'Licenses and credit',
        paragraphs: [
          'Each skill keeps its original license: 3,515 under MIT and 1,485 under Apache-2.0, from 162 public repositories. The author, source repository and commit of every skill are in the catalog index, and the NOTICE file lists each repository with its license text.',
        ],
      },
    ],
    apps: {
      id: 'apps',
      h2: 'Where skills work',
      intro: 'Vertal Chat and Vibe Code use the full catalog. The Vertal apps use the 1,000 most useful skills.',
      head: ['App', 'Skills', 'How it uses them'],
      rows: [
        ['Vertal Chat', '5,000', 'Up to 3 skills per message, as reference. Music, voice, video and image requests stay with Vertal’s own tools.'],
        ['Vibe Code', '5,000', 'Up to 3 skills per request, read as a best-practice guide before the agent writes or fixes your app’s code.'],
        ['LOUCA', '1,000', 'Up to 2 skills per message. LOUCA keeps her personality, mode and language.'],
        ['MABUX', '1,000', 'Up to 2 skills per message in the MABU chat, which is text only.'],
        ['Picucho', '1,000', 'Skills reach the Picucho chat in the next app update.'],
      ],
      note: 'LOUCA, MABUX and Picucho are still in early access. Everyone who can use those apps gets the skills.',
    },
    examples: {
      h2: 'Try it',
      items: [
        '“Help me build a cash flow spreadsheet for my shop”',
        '“Write tests for this function before changing it”',
        '“Review this landing page for accessibility”',
        '“Plan a migration from MySQL to Postgres”',
      ],
    },
    faqTitle: 'Questions',
    faq: [
      { q: 'Do I need to install or turn on anything?', a: 'No. Skills are on for every account. Just ask.' },
      { q: 'Can I ask for a specific skill?', a: 'Yes. Mention its name or its subject in your request and the agent finds it.' },
      { q: 'Do skills cost credits?', a: 'No. Skills have no price of their own; the conversation costs the same as without them.' },
      { q: 'Will the agent run the scripts that come with a skill?', a: 'No. It follows the instructions. If your request needs something the app can’t run, it explains the steps or gives you the code and tells you it didn’t run it.' },
      { q: 'Does a skill change how the agent talks to me?', a: 'No. A skill is reference material. The agent keeps its rules, your language and your preferences.' },
      { q: 'Who wrote the skills?', a: 'Authors of public open-source projects. Each one is credited, with license and source, in the NOTICE file of the catalog.' },
    ],
    cta: 'Start free',
    docsLink: 'All docs',
    languages: 'Languages',
    keywords: ['agent skills', 'SKILL.md', 'Claude Agent Skills', 'AI agent skills catalog', 'MCP', 'AI app builder', 'vibe coding'],
  },
  {
    lang: 'pt-BR',
    ogLocale: 'pt_BR',
    path: SKILLS_DOCS_PATHS['pt-BR'],
    title: 'Skills Vertal: 5.000 Agent Skills dentro do Vertal Dev',
    description:
      'O Vertal Chat e o Vibe Code leem 5.000 Agent Skills (SKILL.md) abertas e escolhem de 1 a 3 que combinam com o seu pedido. Grátis, sem instalar nada.',
    h1: 'Skills Vertal',
    status: 'Ligado para todas as contas · grátis',
    lead:
      'Uma skill é um guia curto, escrito por quem conhece o assunto, que ensina o agente a fazer uma tarefa do jeito certo: uma planilha de fluxo de caixa, a revisão de um contrato, testes de código, o plano de uma migração de banco. O Vertal Dev tem 5.000 skills. Você não instala nem escolhe nada. Peça do jeito de sempre e o agente lê as que combinam.',
    sections: [
      {
        id: 'o-que-e-uma-skill',
        h2: 'O que é uma skill',
        paragraphs: [
          'As skills usam o formato aberto Agent Skills: uma pasta com um arquivo SKILL.md que tem nome, uma descrição de uma linha e as instruções. Todas as skills do catálogo vêm de projetos públicos com licença MIT ou Apache-2.0, e o texto fica do jeito que o autor escreveu.',
          'Ficaram de fora as repetidas, as que pedem chave de um serviço pago, as que batem de frente com as regras da Vertal, as sem licença clara, as quebradas e as que tinham algum risco de segurança.',
        ],
      },
      {
        id: 'como-o-agente-escolhe',
        h2: 'Como o agente escolhe',
        items: [
          'A cada mensagem, o agente procura no catálogo pelo nome, pela descrição e pelo assunto. Ele entende pedidos em português e em inglês.',
          'Usa no máximo 3 skills por pedido, nunca o catálogo inteiro. Conversa solta, como “oi”, não puxa nenhuma.',
          'O agente transforma a skill em ações com as ferramentas do app, sem citar o nome dela. Ele mantém as regras dele, o seu idioma e o jeito que você gosta das respostas.',
          'No Vertal Chat, skills de música, voz, vídeo e imagem ficam de fora. Esses pedidos vão para as ferramentas criativas da própria Vertal.',
        ],
      },
      {
        id: 'aprende-sozinho',
        h2: 'Aprende sozinho',
        items: [
          'Você não precisa saber que skills existem. Peça o que quer, como “faz um app” ou “monta uma planilha de fluxo de caixa”, e o agente escolhe o método e faz o trabalho com as ferramentas de verdade do app.',
          'Quando uma tarefa fica pronta de verdade e você não reclama, o agente guarda o método como uma skill própria. Depois de funcionar duas vezes, ela vira a primeira escolha para pedidos parecidos em todos os apps da Vertal. Se houver reclamação, ela perde prioridade.',
          'A skill aprendida guarda só o tipo de pedido e os passos que funcionaram: nada de nomes, e-mails, links ou outros dados seus.',
          'Todo dia o agente procura skills novas públicas (repositórios de código aberto e vídeos sobre agentes). Uma skill nova só entra depois de passar pelas mesmas checagens do catálogo: licença aberta, segurança, sem chave paga e sem repetição.',
          'Tem coisa que ele não aprende nem faz: burlar captcha ou bloqueio de site, comprar, vender ou mexer em dinheiro sem o seu OK na hora, ou postar fora da sua própria conta pela via oficial.',
        ],
      },
      {
        id: 'nomes-e-mcp',
        h2: 'Nomes, e como as skills convivem com o MCP da Vertal',
        paragraphs: [
          'São três tipos de ferramenta, cada um com o seu nome, para nada se misturar: as ferramentas próprias da Vertal (sem prefixo), as do servidor MCP da Vertal (vertal.*) e as skills do catálogo (skill.<autor>.<nome>, por exemplo skill.obra.test-driven-development).',
          'Quando duas fazem a mesma coisa, vale esta ordem: primeiro a ferramenta própria, depois vertal.*, depois skill.*. Uma skill nunca toma o lugar de algo que a Vertal já faz.',
        ],
      },
      {
        id: 'sem-promessa-vazia',
        h2: 'Sem promessa vazia',
        paragraphs: [
          'Algumas skills contam com rodar um script, abrir um navegador ou usar um programa que o app não tem. Nesses casos o agente explica o passo a passo ou entrega o código pronto, e diz com todas as letras que não executou. Ele nunca diz que fez o que não fez.',
        ],
      },
      {
        id: 'preco',
        h2: 'Preço',
        paragraphs: [
          'As skills são grátis. Não têm preço próprio: a conversa custa o mesmo com ou sem elas.',
        ],
      },
      {
        id: 'licencas',
        h2: 'Licenças e créditos',
        paragraphs: [
          'Cada skill mantém a licença original: 3.515 com MIT e 1.485 com Apache-2.0, de 162 repositórios públicos. Autor, repositório de origem e commit de cada skill estão no índice do catálogo, e o arquivo NOTICE lista cada repositório com o texto da licença.',
        ],
      },
    ],
    apps: {
      id: 'apps',
      h2: 'Onde as skills funcionam',
      intro: 'O Vertal Chat e o Vibe Code usam o catálogo inteiro. Os apps da Vertal usam as 1.000 skills mais úteis.',
      head: ['App', 'Skills', 'Como usa'],
      rows: [
        ['Vertal Chat', '5.000', 'Até 3 skills por mensagem, como consulta. Música, voz, vídeo e imagem continuam com as ferramentas da Vertal.'],
        ['Vibe Code', '5.000', 'Até 3 skills por pedido, lidas como guia de boas práticas antes de o agente escrever ou corrigir o código do seu app.'],
        ['LOUCA', '1.000', 'Até 2 skills por mensagem. A LOUCA mantém a personalidade, o modo e o idioma.'],
        ['MABUX', '1.000', 'Até 2 skills por mensagem no chat do MABU, que é só texto.'],
        ['Picucho', '1.000', 'As skills chegam ao chat do Picucho na próxima atualização do app.'],
      ],
      note: 'LOUCA, MABUX e Picucho ainda estão em acesso antecipado. Quem já usa esses apps tem as skills.',
    },
    examples: {
      h2: 'Experimente',
      items: [
        '“Me ajuda a montar uma planilha de fluxo de caixa para a minha loja”',
        '“Escreve testes para essa função antes de mexer nela”',
        '“Revisa a acessibilidade dessa landing page”',
        '“Planeja a migração do MySQL para o Postgres”',
      ],
    },
    faqTitle: 'Perguntas',
    faq: [
      { q: 'Preciso instalar ou ligar alguma coisa?', a: 'Não. As skills estão ligadas em todas as contas. É só pedir.' },
      { q: 'Posso pedir uma skill específica?', a: 'Pode. Cite o nome ou o assunto dela no pedido e o agente encontra.' },
      { q: 'Skills gastam créditos?', a: 'Não. Elas não têm preço próprio; a conversa custa o mesmo que sem elas.' },
      { q: 'O agente roda os scripts que vêm com a skill?', a: 'Não. Ele segue as instruções. Se o pedido precisa de algo que o app não roda, ele explica o passo a passo ou entrega o código e avisa que não executou.' },
      { q: 'Uma skill muda o jeito que o agente fala comigo?', a: 'Não. A skill é material de consulta. O agente mantém as regras dele, o seu idioma e as suas preferências.' },
      { q: 'Quem escreveu as skills?', a: 'Autores de projetos públicos de código aberto. Cada um tem o crédito, com licença e origem, no arquivo NOTICE do catálogo.' },
    ],
    cta: 'Começar grátis',
    docsLink: 'Toda a documentação',
    languages: 'Idiomas',
    keywords: ['agent skills', 'skills para IA', 'SKILL.md', 'catálogo de skills', 'MCP', 'construtor de apps com IA', 'vibe coding'],
  },
]

/** Página publicada no build? (padrão sim). */
export function isSkillsDocsSeoEnabled(env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}): boolean {
  return String(env.VERTAL_SKILLS_DOCS_SEO ?? '').trim().toLowerCase() !== 'false'
}
