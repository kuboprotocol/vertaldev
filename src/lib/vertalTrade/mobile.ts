/**
 * Vertal Trade AI · Fase 5 · acabamento mobile (Android/PWA) do /trade e da Carteira. Só entra com o flag do servidor
 * (status.phase5.mobileUi → atributo data-vt-mobile). Estilo Apple: barra de abas fixa e translúcida, rolagem com encaixe,
 * alvos de toque de 44 px, texto de 16 px nos campos (o navegador não dá zoom), respiro para a barra de gestos.
 */
export const TRADE_MOBILE_CSS = `
@media (max-width: 640px) {
  [data-vt-mobile] { padding-bottom: calc(6rem + env(safe-area-inset-bottom)); }
  [data-vt-mobile] h1 { font-size: 1.75rem; line-height: 1.15; letter-spacing: -0.02em; }
  [data-vt-mobile] [role="tablist"] {
    position: sticky; top: 0; z-index: 20; margin-inline: -1rem; padding-inline: 1rem;
    background: hsl(var(--background) / 0.82); -webkit-backdrop-filter: saturate(180%) blur(20px); backdrop-filter: saturate(180%) blur(20px);
    scroll-snap-type: x proximity; scrollbar-width: none; -webkit-overflow-scrolling: touch;
  }
  [data-vt-mobile] [role="tablist"]::-webkit-scrollbar { display: none; }
  [data-vt-mobile] [role="tab"] { scroll-snap-align: center; min-height: 44px; padding-inline: 0.875rem; font-size: 15px; }
  [data-vt-mobile] button, [data-vt-mobile] select, [data-vt-mobile] a[role="button"] { min-height: 44px; }
  [data-vt-mobile] input:not([type="range"]):not([type="checkbox"]), [data-vt-mobile] select, [data-vt-mobile] textarea { font-size: 16px; }
  [data-vt-mobile] .rounded-2xl.border { border-radius: 1.25rem; }
  [data-vt-mobile] .grid { gap: 0.875rem; }
  [data-vt-mobile] table { font-size: 13px; }
}
@media (max-width: 640px) and (prefers-reduced-motion: reduce) {
  [data-vt-mobile] * { scroll-behavior: auto !important; }
}
`
