/**
 * Links leves para as páginas estáticas do Vertal Chat (landing + comparações), usados no app
 * (rodapé, /alternativas) sem carregar todos os textos de src/config/vertalChatSeo.ts.
 * Um teste confere que estes endereços batem com os de vertalChatSeo.ts.
 */
export const VERTAL_CHAT_LANDING = { en: '/chat', 'pt-BR': '/chat-ia', es: '/es/chat-ia' } as const

export const VERTAL_CHAT_COMPARISON_LINKS: ReadonlyArray<{ id: string; name: string; en: string; 'pt-BR': string }> = [
  { id: 'chatgpt', name: 'ChatGPT', en: '/chatgpt-alternative', 'pt-BR': '/alternativa-ao-chatgpt' },
  { id: 'claude', name: 'Claude', en: '/claude-alternative', 'pt-BR': '/alternativa-ao-claude' },
  { id: 'codex', name: 'Codex', en: '/codex-alternative', 'pt-BR': '/alternativa-ao-codex' },
  { id: 'deepseek', name: 'DeepSeek', en: '/deepseek-alternative', 'pt-BR': '/alternativa-ao-deepseek' },
  { id: 'hermes', name: 'Hermes Agent', en: '/hermes-agent-alternative', 'pt-BR': '/alternativa-ao-hermes-agent' },
  { id: 'adaptive', name: 'Adaptive', en: '/adaptive-ai-alternative', 'pt-BR': '/alternativa-ao-adaptive-ai' },
]

/** Comparação de chat ligada a uma página /alternativas/<slug> (claude, codex). */
export function chatComparisonForSlug(slug: string) {
  return VERTAL_CHAT_COMPARISON_LINKS.find((c) => c.id === slug)
}
