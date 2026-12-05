// Vertal Câmeras · WebRTC. Quem assiste sempre faz a oferta (recvonly); a câmera responde.
// Sem "trickle": a oferta/resposta vão com os candidatos já reunidos (até 3 s), o que deixa o mesmo protocolo
// servir para o aparelho (navegador) e para a Ponte (go2rtc: POST /api/webrtc?src=… com {type,sdp}).
// Sem TURN, redes com NAT simétrico (alguns 4G/5G e redes corporativas) podem não conectar; ver flags.iceServers.
import { checkViewerProof, newNonce, viewerProof } from '../../../supabase/functions/_shared/vertalCameras/pairing'
import type { SignalChannel } from './signal'
import { iceServers } from './flags'

export const OFFER_TIMEOUT_MS = 20_000

function gathered(pc: RTCPeerConnection, maxMs = 3_000): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    const t = setTimeout(resolve, maxMs)
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') { clearTimeout(t); resolve() }
    })
  })
}

export interface ViewerHandle {
  stream: Promise<MediaStream>
  pc: RTCPeerConnection
  close: () => void
}

/** Abre a visualização de uma câmera. `key` = câmera dentro da Ponte ("main" no aparelho). */
export function connectViewer(opts: { channel: SignalChannel; secret: string; key: string; audio: boolean; ice?: RTCIceServer[] }): ViewerHandle {
  const pc = new RTCPeerConnection({ iceServers: opts.ice ?? iceServers() })
  const viewerId = newNonce()
  const remote = new MediaStream()
  const offs: Array<() => void> = []
  const close = () => {
    offs.forEach((f) => f())
    opts.channel.send('bye', { viewerId })
    pc.getReceivers().forEach((r) => r.track?.stop())
    pc.close()
  }
  const stream = new Promise<MediaStream>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('camera_offline')), OFFER_TIMEOUT_MS)
    pc.addTransceiver('video', { direction: 'recvonly' })
    if (opts.audio) pc.addTransceiver('audio', { direction: 'recvonly' })
    pc.ontrack = (e) => {
      remote.addTrack(e.track)
      if (e.track.kind === 'video') { clearTimeout(t); resolve(remote) }
    }
    offs.push(opts.channel.on('answer', (p) => {
      if (p.viewerId !== viewerId || typeof p.sdp !== 'string') return
      void pc.setRemoteDescription({ type: 'answer', sdp: p.sdp }).catch((e) => { clearTimeout(t); reject(e) })
    }))
    offs.push(opts.channel.on('refuse', (p) => {
      if (p.viewerId === viewerId) { clearTimeout(t); reject(new Error(String(p.reason ?? 'refused'))) }
    }))
    void (async () => {
      await opts.channel.ready
      await pc.setLocalDescription(await pc.createOffer())
      await gathered(pc)
      const nonce = newNonce()
      opts.channel.send('offer', {
        viewerId, nonce, key: opts.key, audio: opts.audio,
        proof: await viewerProof(opts.secret, viewerId, nonce),
        sdp: pc.localDescription?.sdp ?? '',
      })
    })().catch((e) => { clearTimeout(t); reject(e) })
  })
  return { stream, pc, close }
}

/**
 * Aparelho: atende quem prova ter a chave. `allowAudio` vem do Hub no pareamento (áudio só com a confirmação).
 * Também responde "ping" (status online no Hub).
 */
export function serveCamera(opts: {
  channel: SignalChannel
  secret: string
  stream: MediaStream
  allowAudio: boolean
  name: string
  onViewers?: (n: number) => void
  ice?: RTCIceServer[]
}): { close: () => void; replaceStream: (s: MediaStream) => void } {
  const peers = new Map<string, RTCPeerConnection>()
  const usedNonces: string[] = []
  let stream = opts.stream
  const report = () => opts.onViewers?.(peers.size)
  const drop = (id: string) => { peers.get(id)?.close(); peers.delete(id); report() }

  const offs = [
    opts.channel.on('offer', async (p) => {
      const viewerId = String(p.viewerId ?? '')
      const nonce = String(p.nonce ?? '')
      if (p.key !== 'main' || typeof p.sdp !== 'string' || usedNonces.includes(nonce)) return
      if (!(await checkViewerProof(opts.secret, viewerId, nonce, p.proof))) { opts.channel.send('refuse', { viewerId, reason: 'bad_proof' }); return }
      usedNonces.push(nonce)
      if (usedNonces.length > 200) usedNonces.shift()
      if (peers.size >= 4) { opts.channel.send('refuse', { viewerId, reason: 'too_many_viewers' }); return }
      const pc = new RTCPeerConnection({ iceServers: opts.ice ?? iceServers() })
      peers.set(viewerId, pc)
      for (const tr of stream.getTracks()) {
        if (tr.kind === 'audio' && !(opts.allowAudio && p.audio === true)) continue
        pc.addTrack(tr, stream)
      }
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') drop(viewerId) }
      await pc.setRemoteDescription({ type: 'offer', sdp: p.sdp })
      await pc.setLocalDescription(await pc.createAnswer())
      await gathered(pc)
      opts.channel.send('answer', { viewerId, sdp: pc.localDescription?.sdp ?? '' })
      report()
    }),
    opts.channel.on('bye', (p) => drop(String(p.viewerId ?? ''))),
    opts.channel.on('ping', (p) => { opts.channel.send('pong', { id: p.id, name: opts.name, viewers: peers.size, at: Date.now() }) }),
  ]
  return {
    close: () => { offs.forEach((f) => f()); for (const id of [...peers.keys()]) drop(id) },
    replaceStream: (s) => {
      stream = s
      for (const pc of peers.values()) {
        for (const sender of pc.getSenders()) {
          const next = s.getTracks().find((t) => t.kind === sender.track?.kind)
          if (next) void sender.replaceTrack(next)
        }
      }
    },
  }
}

/** Hub: a câmera está online? (ping → pong em até `ms`). */
export function pingCamera(channel: SignalChannel, ms = 6_000): Promise<{ online: boolean; viewers?: number }> {
  const id = newNonce()
  return new Promise((resolve) => {
    const t = setTimeout(() => { off(); resolve({ online: false }) }, ms)
    const off = channel.on('pong', (p) => {
      if (p.id === id || p.id === undefined) { clearTimeout(t); off(); resolve({ online: true, viewers: Number(p.viewers ?? 0) }) }
    })
    void channel.ready.then(() => channel.send('ping', { id }))
  })
}
