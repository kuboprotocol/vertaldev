/**
 * Vertal Câmeras: conector universal de câmeras (Hub em /creative/cameras, transmissor em /cameras/transmitir).
 * VITE_VERTAL_CAMERAS=true liga as telas no build; VITE_VERTAL_CAMERAS_USER_IDS escolhe quem vê o Hub
 * (vazio = só a conta do Laércio; "*" = todos, decisão dele). Desligado = nenhuma rota, cartão ou ferramenta nova.
 * As partes que usam o servidor (créditos, descrever, transcrever, e-mail) também exigem
 * VERTAL_CAMERAS_ENABLED + VERTAL_CAMERAS_USER_IDS dentro do VERTAL_GPU_CONFIG (padrão: desligado).
 */
export const CAMERAS_ROUTE = '/creative/cameras'
export const TRANSMIT_ROUTE = '/cameras/transmitir'
export const CAMERAS_OWNER_IDS = ['5441b397-7be8-44fc-87e8-8057fdb79a0e'] // Laércio

type Env = Record<string, string | boolean | undefined>

export function isCamerasEnabled(env: Env = import.meta.env as Env): boolean {
  return /^(1|true|yes|on|sim)$/i.test(String(env?.VITE_VERTAL_CAMERAS ?? '').trim())
}

export function camerasAllowed(userId: string | null | undefined, env: Env = import.meta.env as Env): boolean {
  if (!isCamerasEnabled(env) || !userId) return false
  const raw = String(env?.VITE_VERTAL_CAMERAS_USER_IDS ?? '').trim()
  const ids = (raw || CAMERAS_OWNER_IDS.join(','))
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  return ids.includes('*') || ids.includes(String(userId).toLowerCase())
}

/** TURN opcional (JSON de RTCIceServer[]) para redes que bloqueiam P2P. Vazio = só STUN público. */
export function iceServers(env: Env = import.meta.env as Env): RTCIceServer[] {
  const base: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }]
  const raw = String(env?.VITE_VERTAL_CAMERAS_TURN ?? '').trim()
  if (!raw) return base
  try {
    const extra = JSON.parse(raw) as RTCIceServer[]
    return Array.isArray(extra) ? [...base, ...extra.filter((s) => s && s.urls)] : base
  } catch {
    return base
  }
}
