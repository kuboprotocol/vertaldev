// Para onde o /auth manda depois do login. Só caminhos internos do próprio site (nunca outro domínio).
// Antes: lista fixa de prefixos; rotas protegidas fora dela (ex.: /creative/dona-maria-pix, /affiliate-program)
// caíam em /dashboard e o aviso mostrava "/dashboard" em vez da página pedida.
export const DEFAULT_AUTH_REDIRECT = '/dashboard'

const SAFE_PATH = /^\/[A-Za-z0-9._~\-/]*(\?[A-Za-z0-9._~\-/%=&+,:@]*)?(#[A-Za-z0-9._~\-/%=&]*)?$/

export function isSafeInternalRedirect(p: unknown): p is string {
  if (typeof p !== 'string' || p.length > 512) return false
  if (!p.startsWith('/') || p.startsWith('//') || p.includes('\\')) return false
  if (!SAFE_PATH.test(p)) return false
  const path = p.split(/[?#]/)[0]
  if (path.includes('//') || path.split('/').some((seg) => seg === '..')) return false
  // Não volta para o próprio login (laço).
  if (path === '/auth' || path.startsWith('/auth/')) return false
  return true
}
