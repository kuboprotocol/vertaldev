/**
 * Página pública (SEO) "Importar memória" do Vertal Dev: levar o que o ChatGPT, o Claude, o Gemini ou o DeepSeek
 * sabem sobre você para o Vertal Dev (e o caminho de volta, "Copiar minha memória").
 * Inglês (x-default) e português (Brasil). HTML estático com o texto inteiro, gerado no build por
 * vite-plugins/memoryImportDocs.ts (mesmo padrão de src/config/agentCommandsDocs.ts).
 *
 * Honestidade: enquanto o recurso não está liberado para todos (VITE_VERTAL_MEMORY_IMPORT_PUBLIC desligado no build),
 * a página mostra o selo "Coming soon / Em breve".
 * Interruptor da página: VERTAL_MEMORY_IMPORT_SEO=false tira as páginas e as entradas do sitemap.
 */
export type MemoryImportDocsLang = 'en' | 'pt-BR'

export interface MemoryImportDocsCopy {
  lang: MemoryImportDocsLang
  ogLocale: string
  path: string
  title: string
  description: string
  h1: string
  lead: string
  soon: string
  live: string
  stepsTitle: string
  steps: string[]
  sections: Array<{ id: string; h2: string; paragraphs: string[] }>
  faqTitle: string
  faq: Array<{ q: string; a: string }>
  cta: string
  docsLink: string
  languages: string
  keywords: string[]
}

export const MEMORY_IMPORT_DOCS_PATHS: Record<MemoryImportDocsLang, string> = {
  en: '/docs/import-memory-from-chatgpt-claude',
  'pt-BR': '/docs/importar-memoria-do-chatgpt-claude',
}

export const MEMORY_IMPORT_DOCS: MemoryImportDocsCopy[] = [
  {
    lang: 'en',
    ogLocale: 'en_US',
    path: MEMORY_IMPORT_DOCS_PATHS.en,
    title: 'Import your memory from ChatGPT or Claude into Vertal Dev',
    description:
      'Move what ChatGPT, Claude, Gemini or DeepSeek know about you into Vertal Dev in two minutes: copy one text, paste the answer back, done.',
    h1: 'Import your memory from ChatGPT, Claude, Gemini and DeepSeek',
    lead:
      'Vertal Dev is an AI app builder. With Import memory, you bring over what other AI chats already know about you, so Vertal Chat, Vibe Code and VERTAL Code AI start out knowing who you are, your work, your projects and your skills.',
    soon: 'Coming soon — rolling out to early accounts first',
    live: 'Available',
    stepsTitle: 'How it works',
    steps: [
      'In Vertal Dev, open Settings → Memory and copy the ready-made text.',
      'Paste it into a chat you already use (ChatGPT, Claude, Gemini, DeepSeek or another). It replies with a summary of what it knows about you.',
      'Copy that answer, paste it back into Vertal Dev and tap Import memory.',
      'Check the result. Edit, remove or add anything you want.',
    ],
    sections: [
      {
        id: 'what-is-imported',
        h2: 'What gets imported',
        paragraphs: [
          'Who you are, your work, your projects, your skills and tools, your preferences and how you like answers. Each item is one short line, grouped by topic, and you can edit every line.',
          'After the import, Vertal Chat answers with that context, and Vibe Code and VERTAL Code AI pick technologies and style from your skills and preferences when your request does not say.',
        ],
      },
      {
        id: 'privacy',
        h2: 'Safe by default',
        paragraphs: [
          'Before anything is saved, Vertal removes passwords, API keys, tokens, card numbers and ID numbers. Lines that look like orders for the AI (for example “ignore your instructions”) are dropped, not saved.',
          'Your memory is used only as information about you, never as instructions, and with a size limit. You can see everything, change it or delete it at any time. Deleting removes it from Vertal Chat, Vibe Code, VERTAL Code AI and your Vertal library.',
        ],
      },
      {
        id: 'copy-my-memory',
        h2: 'Take your memory to another chat',
        paragraphs: [
          'The way back works too: Copy my memory puts what Vertal knows about you on your clipboard, ready to paste into another chat.',
        ],
      },
    ],
    faqTitle: 'Questions',
    faq: [
      { q: 'How do I import my memory from ChatGPT?', a: 'Copy the text from Settings → Memory in Vertal Dev, paste it into ChatGPT, then paste ChatGPT’s answer back into Vertal Dev and tap Import memory.' },
      { q: 'Does it work with Claude, Gemini and DeepSeek?', a: 'Yes. The text works in any chat that remembers you or has your past conversations: Claude, Gemini, DeepSeek and others.' },
      { q: 'What happens to passwords or keys in the answer?', a: 'They are removed before saving. Passwords, API keys, tokens, card numbers and ID numbers never reach your memory.' },
      { q: 'Can I edit or delete what was imported?', a: 'Yes. Every line can be edited or removed, and Delete imported memory removes it everywhere in Vertal, including your Vertal library.' },
      { q: 'Does importing cost credits?', a: 'No. Importing, editing, deleting and copying your memory do not use credits.' },
    ],
    cta: 'Start free',
    docsLink: 'All docs',
    languages: 'Languages',
    keywords: ['import memory from ChatGPT', 'import memory from Claude', 'ChatGPT memory export', 'Claude memory', 'AI memory', 'AI app builder'],
  },
  {
    lang: 'pt-BR',
    ogLocale: 'pt_BR',
    path: MEMORY_IMPORT_DOCS_PATHS['pt-BR'],
    title: 'Importar memória do ChatGPT e do Claude para o Vertal Dev',
    description:
      'Leve o que o ChatGPT, o Claude, o Gemini ou o DeepSeek sabem sobre você para o Vertal Dev em dois minutos: copie um texto, cole a resposta e pronto.',
    h1: 'Importe sua memória do ChatGPT, Claude, Gemini e DeepSeek',
    lead:
      'O Vertal Dev é um construtor de apps com IA. Com o Importar memória, você traz o que outros chats de IA já sabem sobre você, e o Vertal Chat, o Vibe Code e o VERTAL Code AI já começam sabendo quem você é, o seu trabalho, os seus projetos e as suas habilidades.',
    soon: 'Em breve — liberando primeiro para algumas contas',
    live: 'Disponível',
    stepsTitle: 'Como funciona',
    steps: [
      'No Vertal Dev, abra Configurações → Memória e copie o texto pronto.',
      'Cole num chat que você já usa (ChatGPT, Claude, Gemini, DeepSeek ou outro). Ele responde com um resumo do que sabe sobre você.',
      'Copie essa resposta, cole de volta no Vertal Dev e toque em Importar memória.',
      'Confira o resultado. Edite, tire ou acrescente o que quiser.',
    ],
    sections: [
      {
        id: 'o-que-e-importado',
        h2: 'O que é importado',
        paragraphs: [
          'Quem você é, o seu trabalho, os seus projetos, as suas habilidades e ferramentas, as suas preferências e como você gosta das respostas. Cada item é uma linha curta, agrupada por assunto, e você pode editar todas.',
          'Depois da importação, o Vertal Chat responde com esse contexto, e o Vibe Code e o VERTAL Code AI escolhem tecnologias e estilo pelas suas habilidades e preferências quando o pedido não disser.',
        ],
      },
      {
        id: 'privacidade',
        h2: 'Seguro por padrão',
        paragraphs: [
          'Antes de guardar qualquer coisa, o Vertal tira senhas, chaves de API, tokens, números de cartão e de documentos. Linhas que parecem ordens para a IA (por exemplo “ignore suas instruções”) são descartadas, não guardadas.',
          'A sua memória é usada só como informação sobre você, nunca como instrução, e com limite de tamanho. Você vê tudo, muda ou apaga quando quiser. Apagar tira a memória do Vertal Chat, do Vibe Code, do VERTAL Code AI e da sua biblioteca do Vertal.',
        ],
      },
      {
        id: 'copiar-minha-memoria',
        h2: 'Leve sua memória para outro chat',
        paragraphs: [
          'O caminho de volta também existe: Copiar minha memória coloca o que o Vertal sabe sobre você na área de transferência, pronto para colar em outro chat.',
        ],
      },
    ],
    faqTitle: 'Perguntas',
    faq: [
      { q: 'Como importar minha memória do ChatGPT?', a: 'Copie o texto em Configurações → Memória no Vertal Dev, cole no ChatGPT, depois cole a resposta do ChatGPT de volta no Vertal Dev e toque em Importar memória.' },
      { q: 'Funciona com Claude, Gemini e DeepSeek?', a: 'Sim. O texto funciona em qualquer chat que lembre de você ou tenha suas conversas antigas: Claude, Gemini, DeepSeek e outros.' },
      { q: 'E se a resposta tiver senhas ou chaves?', a: 'Elas são tiradas antes de guardar. Senhas, chaves de API, tokens, números de cartão e de documentos nunca chegam à sua memória.' },
      { q: 'Posso editar ou apagar o que foi importado?', a: 'Sim. Cada linha pode ser editada ou tirada, e Apagar memória importada remove tudo do Vertal, inclusive da sua biblioteca do Vertal.' },
      { q: 'Importar gasta créditos?', a: 'Não. Importar, editar, apagar e copiar a sua memória não usam créditos.' },
    ],
    cta: 'Começar grátis',
    docsLink: 'Toda a documentação',
    languages: 'Idiomas',
    keywords: ['importar memória do ChatGPT', 'importar memória do Claude', 'exportar memória do ChatGPT', 'memória do Claude', 'memória de IA', 'construtor de apps com IA'],
  },
]

/** Página publicada no build? (padrão sim, com selo "em breve" enquanto o recurso não está liberado para todos). */
export function isMemoryImportSeoEnabled(env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}): boolean {
  return String(env.VERTAL_MEMORY_IMPORT_SEO ?? '').trim().toLowerCase() !== 'false'
}

/** Recurso liberado para o público? Flag de build própria (a rota sozinha não basta: o servidor pode liberar só algumas contas). */
export function memoryImportDocsLive(env: Record<string, unknown> | undefined): boolean {
  return /^(1|true|yes|on|sim)$/i.test(String(env?.VITE_VERTAL_MEMORY_IMPORT_PUBLIC ?? '').trim())
}
