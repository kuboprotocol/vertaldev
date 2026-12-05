// Vertal Câmeras · ponte Chat → Hub no MESMO navegador (BroadcastChannel). As câmeras ao vivo, a gravação e o
// checklist ficam no Hub aberto; o chat pede e o Hub executa. Hub fechado → o chat avisa e oferece abrir.
export type HubCommand = 'status' | 'snapshot' | 'describe' | 'record_start' | 'record_stop' | 'transcribe_last' | 'reload'

export interface HubRequest { id: string; cmd: HubCommand; args: Record<string, unknown> }
export type HubResponse = { id: string; ok: true; result: Record<string, unknown> } | { id: string; ok: false; error: string; detail?: string }

export const hubChannelName = (userId: string) => `vertal-cameras-hub:${userId}`

type BC = Pick<BroadcastChannel, 'postMessage' | 'close'> & { onmessage: ((e: MessageEvent) => void) | null }
export type MakeChannel = (name: string) => BC
const defaultMake: MakeChannel = (name) => new BroadcastChannel(name) as unknown as BC

/** Chat: manda um pedido ao Hub e espera a resposta (Hub fechado → hub_closed). */
export function requestHub(userId: string, cmd: HubCommand, args: Record<string, unknown> = {}, opts: { timeoutMs?: number; make?: MakeChannel } = {}): Promise<HubResponse> {
  const make = opts.make ?? (typeof BroadcastChannel === 'undefined' ? null : defaultMake)
  const id = crypto.randomUUID()
  if (!make) return Promise.resolve({ id, ok: false, error: 'hub_closed' })
  const ch = make(hubChannelName(userId))
  return new Promise((resolve) => {
    // Primeiro um "ack" rápido (o Hub está aberto?), depois a resposta (gravar/descrever podem demorar).
    let acked = false
    const ackT = setTimeout(() => { if (!acked) { ch.close(); resolve({ id, ok: false, error: 'hub_closed' }) } }, 1_500)
    const doneT = setTimeout(() => { ch.close(); resolve({ id, ok: false, error: 'hub_timeout' }) }, opts.timeoutMs ?? 60_000)
    ch.onmessage = (e) => {
      const m = e.data as (HubResponse & { ack?: boolean }) | null
      if (!m || m.id !== id) return
      if (m.ack) { acked = true; clearTimeout(ackT); return }
      clearTimeout(ackT); clearTimeout(doneT); ch.close(); resolve(m)
    }
    ch.postMessage({ id, cmd, args } satisfies HubRequest)
  })
}

/** Hub: atende os pedidos do chat. Responde "ack" na hora e o resultado quando terminar. */
export function serveHub(userId: string, handle: (req: HubRequest) => Promise<HubResponse>, make: MakeChannel = defaultMake): () => void {
  if (typeof BroadcastChannel === 'undefined' && make === defaultMake) return () => {}
  const ch = make(hubChannelName(userId))
  ch.onmessage = (e) => {
    const r = e.data as HubRequest | null
    if (!r || typeof r.id !== 'string' || typeof r.cmd !== 'string' || (r as unknown as { ack?: boolean }).ack || 'ok' in (r as object)) return
    ch.postMessage({ id: r.id, ack: true })
    void handle(r).then((res) => ch.postMessage(res)).catch((err) => ch.postMessage({ id: r.id, ok: false, error: 'hub_error', detail: String(err?.message ?? err).slice(0, 200) }))
  }
  return () => ch.close()
}
