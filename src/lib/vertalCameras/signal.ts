// Vertal Câmeras · sinalização (só textos SDP/controle, nunca imagem) pelo Supabase Realtime Broadcast.
// O nome do canal é derivado da chave da sala (SHA-256), então só quem tem a chave acha o canal; e a câmera
// ainda confere a prova de cada pedido (viewerProof). Para testes há um barramento em memória com a mesma forma.
import { supabase } from '@/integrations/supabase/client'

export type SignalHandler = (payload: Record<string, unknown>) => void

export interface SignalChannel {
  name: string
  ready: Promise<void>
  send(event: string, payload: Record<string, unknown>): void
  on(event: string, cb: SignalHandler): () => void
  close(): void
}

export function openSignal(name: string): SignalChannel {
  const handlers = new Map<string, Set<SignalHandler>>()
  const ch = supabase.channel(name, { config: { broadcast: { self: false, ack: false } } })
  const ready = new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('signal_timeout')), 15_000)
    ch.on('broadcast', { event: '*' }, (msg: { event?: string; payload?: Record<string, unknown> }) => {
      const set = handlers.get(String(msg.event ?? ''))
      if (set) for (const cb of set) cb(msg.payload ?? {})
    }).subscribe((status: string) => {
      if (status === 'SUBSCRIBED') { clearTimeout(t); resolve() }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(t); reject(new Error(`signal_${status.toLowerCase()}`)) }
    })
  })
  return {
    name,
    ready,
    send: (event, payload) => { void ch.send({ type: 'broadcast', event, payload }) },
    on: (event, cb) => {
      if (!handlers.has(event)) handlers.set(event, new Set())
      handlers.get(event)!.add(cb)
      return () => handlers.get(event)?.delete(cb)
    },
    close: () => { handlers.clear(); void supabase.removeChannel(ch) },
  }
}

/** Barramento em memória (testes): vários "clientes" no mesmo nome se enxergam, sem eco para quem mandou. */
export function memoryBus() {
  const rooms = new Map<string, Set<{ deliver: (e: string, p: Record<string, unknown>) => void }>>()
  return {
    open(name: string): SignalChannel {
      const handlers = new Map<string, Set<SignalHandler>>()
      const self = { deliver: (e: string, p: Record<string, unknown>) => handlers.get(e)?.forEach((cb) => cb(p)) }
      if (!rooms.has(name)) rooms.set(name, new Set())
      rooms.get(name)!.add(self)
      return {
        name,
        ready: Promise.resolve(),
        send: (e, p) => { for (const peer of rooms.get(name) ?? []) if (peer !== self) queueMicrotask(() => peer.deliver(e, JSON.parse(JSON.stringify(p)))) },
        on: (e, cb) => {
          if (!handlers.has(e)) handlers.set(e, new Set())
          handlers.get(e)!.add(cb)
          return () => handlers.get(e)?.delete(cb)
        },
        close: () => { rooms.get(name)?.delete(self); handlers.clear() },
      }
    },
  }
}
