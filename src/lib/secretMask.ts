// Esconde trechos com cara de segredo em textos visíveis do /secrets (nome,
// descrição): gente cola a chave no nome ou na descrição por engano.
// Mantém o começo (para reconhecer) e troca o resto por pontos.

const PATTERNS: RegExp[] = [
  // JWT (eyJ…​.eyJ…​.…)
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g,
  // Prefixos conhecidos: sk-, sk_live_, pk_, rk_, ghp_, gho_, github_pat_, xoxb-, AKIA, AIza, re_, whsec_, sbp_, glpat-
  /\b(?:sk|pk|rk|whsec|sbp|re|ghp|gho|ghs|ghu|github_pat|glpat|xox[abpr]|hf|gsk|r8|fal|or)[-_](?:[A-Za-z0-9]+[-_])*[A-Za-z0-9]{12,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{12,}\b/g,
  /\bAIza[A-Za-z0-9_-]{20,}/g,
  // Hex longo ou base64/aleatório longo com letras e dígitos misturados
  /\b[a-fA-F0-9]{32,}\b/g,
  /\b(?=[A-Za-z0-9+/_-]{24,})(?=[^\s]*\d)(?=[^\s]*[A-Za-z])[A-Za-z0-9+/_-]{24,}={0,2}/g,
]

function maskToken(tok: string): string {
  const keep = Math.min(4, Math.max(2, Math.floor(tok.length / 8)))
  return `${tok.slice(0, keep)}••••••`
}

export function looksSecret(text: string | null | undefined): boolean {
  const s = String(text ?? '')
  return PATTERNS.some((re) => {
    re.lastIndex = 0
    return re.test(s)
  })
}

export function maskSecretLike(text: string | null | undefined): string {
  let s = String(text ?? '')
  for (const re of PATTERNS) {
    re.lastIndex = 0
    s = s.replace(re, (m) => (m.includes('••') ? m : maskToken(m)))
  }
  return s
}
