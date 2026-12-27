/**
 * Google AdSense só depois da categoria "Publicidade" aceita no banner de cookies (src/lib/vertal-consent.ts).
 * Antes de 27/12/2026 o script ia direto no index.html para todo visitante; a verificação do site continua pela
 * meta tag google-adsense-account no index.html. O id do publisher é público (aparece em qualquer página com anúncio).
 */
export const ADSENSE_CLIENT = 'ca-pub-6320473908706491';
export const ADSENSE_SRC = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;

/** Injeta o script uma vez. Chamar só dentro de onConsent('ads', ...). */
export function loadAdSense(doc: Document | undefined = typeof document === 'undefined' ? undefined : document): boolean {
  if (!doc) return false;
  if (doc.getElementById('vertal-adsense')) return false;
  const s = doc.createElement('script');
  s.id = 'vertal-adsense';
  s.async = true;
  s.src = ADSENSE_SRC;
  s.crossOrigin = 'anonymous';
  doc.head.appendChild(s);
  return true;
}
