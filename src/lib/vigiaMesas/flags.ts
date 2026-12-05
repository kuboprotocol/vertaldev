/**
 * Vigia de Mesas (IA): subpágina do Painel Criativo (/creative/vigia-mesas).
 * VITE_VERTAL_VIGIA_MESAS=true liga o recurso no build; VITE_VERTAL_VIGIA_MESAS_USER_IDS escolhe quem vê
 * (vazio = só a conta do Laércio; "*" = todos, decisão dele). Desligado = nenhuma rota, cartão ou preset novo.
 * Mesmo padrão de src/lib/vibePreview/flags.ts. Tudo roda no navegador: não há parte no servidor para liberar.
 */
export const VIGIA_MESAS_ROUTE = '/creative/vigia-mesas'
export const VIGIA_MESAS_OWNER_IDS = ['5441b397-7be8-44fc-87e8-8057fdb79a0e'] // Laércio

type Env = Record<string, string | boolean | undefined>

export function isVigiaMesasEnabled(env: Env = import.meta.env as Env): boolean {
  return /^(1|true|yes|on|sim)$/i.test(String(env?.VITE_VERTAL_VIGIA_MESAS ?? '').trim())
}

export function vigiaMesasAllowed(userId: string | null | undefined, env: Env = import.meta.env as Env): boolean {
  if (!isVigiaMesasEnabled(env) || !userId) return false
  const raw = String(env?.VITE_VERTAL_VIGIA_MESAS_USER_IDS ?? '').trim()
  const ids = (raw || VIGIA_MESAS_OWNER_IDS.join(','))
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  return ids.includes('*') || ids.includes(String(userId).toLowerCase())
}
