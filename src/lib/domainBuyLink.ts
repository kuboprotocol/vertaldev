import type { ReactNode } from 'react'

/**
 * DOMAIN_DESK: link "Comprar domínio" / "Buy domain" para a aba de compra da página de domínios.
 * Usado pelo Vertal Chat (ArtifactViews) e pelo VERTAL FLOW AI (/builder, BuilderChat) para mostrar o link como botão.
 */
export function isDomainBuyLink(href: string | undefined, children: ReactNode): boolean {
  const text = (Array.isArray(children) ? children : [children]).map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : '')).join('')
  if (!href || !/^\s*(comprar dom[ií]nio|buy (?:a )?domain)\b/i.test(text)) return false
  try {
    return new URL(href).protocol === 'https:'
  } catch {
    return false
  }
}
