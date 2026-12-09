// Vertal Chat · atalhos do Picucho: /btw e /swarm. Só agem com o recurso ligado (o ChatPlusSlot marca quando está).
export const CHAT_PLUS_EVENT = 'picucho:chat-plus'
let live = false

export function setChatPlusLive(on: boolean): void {
  live = on
}

/** Para o envio do Vertal Chat: /btw e /swarm vão para o Picucho (só com o recurso ligado). true = tratado. */
export function chatPlusIntercept(input: string): boolean {
  if (!live || typeof window === 'undefined') return false
  const m = /^\s*\/(btw|swarm)\b\s*([\s\S]*)$/i.exec(input)
  if (!m || !m[2].trim()) return false
  window.dispatchEvent(new CustomEvent(CHAT_PLUS_EVENT, { detail: { kind: m[1].toLowerCase(), text: m[2].trim() } }))
  return true
}
