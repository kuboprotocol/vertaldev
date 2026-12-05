// Sinalização pelo Supabase Realtime Broadcast (conexão só para fora, por WebSocket). Nunca leva vídeo.
import { createClient } from '@supabase/supabase-js'

export async function makeClient(server, key) {
  const opts = {}
  if (typeof globalThis.WebSocket === 'undefined') {
    const { default: WebSocket } = await import('ws')
    opts.realtime = { transport: WebSocket }
  }
  return createClient(server, key, { auth: { persistSession: false }, ...opts })
}

export function openSignal(client, name) {
  const handlers = new Map()
  const ch = client.channel(name, { config: { broadcast: { self: false, ack: false } } })
  const ready = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout ao conectar no Vertal')), 20000)
    ch.on('broadcast', { event: '*' }, (msg) => { for (const cb of handlers.get(msg.event) ?? []) cb(msg.payload ?? {}) })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') { clearTimeout(t); resolve() }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(t); reject(new Error(status)) }
      })
  })
  return {
    ready,
    send: (event, payload) => ch.send({ type: 'broadcast', event, payload }),
    on: (event, cb) => { if (!handlers.has(event)) handlers.set(event, new Set()); handlers.get(event).add(cb) },
    close: () => client.removeChannel(ch),
  }
}
