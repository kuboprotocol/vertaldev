// Vertal Câmeras · o passo a passo do pareamento (Hub ↔ aparelho/Ponte). Transporte injetado → testável.
import {
  confirmDigits, newId, newNonce, newRoomSecret, PairGuard, pairChannel, parseApprove, parseHello,
  type PairApprove, type PairHello,
} from '../../../supabase/functions/_shared/vertalCameras/pairing'
import type { SignalChannel } from './signal'

export type OpenSignal = (name: string) => SignalChannel

export interface PendingDevice {
  hello: PairHello
  digits: string
}

export interface ApprovedCamera {
  key: string
  name: string
  brand?: string
  cameraId: string
  secret: string
  audio: boolean
}

/**
 * Hub: escuta o canal do código. Cada "hello" válido vira um pedido que o DONO aprova ou recusa (decide).
 * Aprovado: gera id + chave de sala por câmera e manda ao aparelho; devolve as câmeras para o cadastro.
 */
export async function hostPairing(opts: {
  code: string
  createdAt: number
  open: OpenSignal
  /** O dono decide. audio = liberar o som (só se a confirmação de áudio já foi feita). */
  decide: (p: PendingDevice) => Promise<{ approve: boolean; audio: boolean }>
  onApproved: (cams: ApprovedCamera[], hello: PairHello) => void
  onReject?: (why: 'expired' | 'too_many') => void
  now?: () => number
}): Promise<{ close: () => void }> {
  const ch = opts.open(await pairChannel(opts.code))
  const guard = new PairGuard(opts.code, opts.createdAt)
  const now = opts.now ?? Date.now
  const answered = new Map<string, Record<string, unknown>>()
  ch.on('hello', async (raw) => {
    const hello = parseHello(raw)
    if (!hello) return
    const g = guard.accept(hello.nonce, now())
    if (g === 'expired' || g === 'too_many') { opts.onReject?.(g); ch.send('deny', { t: 'deny', nonce: hello.nonce }); return }
    if (g === 'repeat') { const prev = answered.get(hello.nonce); if (prev) ch.send(String(prev.t), prev); return }
    const digits = await confirmDigits(opts.code, hello.nonce)
    const d = await opts.decide({ hello, digits })
    if (!d.approve) { const deny = { t: 'deny', nonce: hello.nonce }; answered.set(hello.nonce, deny); ch.send('deny', deny); return }
    const cams: ApprovedCamera[] = hello.cameras.map((c) => ({
      key: c.key, name: c.name, ...(c.brand ? { brand: c.brand } : {}), cameraId: newId(), secret: newRoomSecret(), audio: d.audio,
    }))
    const approve: PairApprove = { t: 'approve', nonce: hello.nonce, cameras: cams.map(({ key, cameraId, secret, audio }) => ({ key, cameraId, secret, audio })) }
    answered.set(hello.nonce, approve as unknown as Record<string, unknown>)
    ch.send('approve', approve as unknown as Record<string, unknown>)
    opts.onApproved(cams, hello)
  })
  await ch.ready
  return { close: () => ch.close() }
}

/**
 * Aparelho/Ponte: entra no canal do código, manda "hello" e espera o dono aprovar.
 * Devolve os 4 dígitos (mostrar na tela) e a resposta (null = recusado ou expirou).
 */
export async function joinPairing(opts: {
  code: string
  open: OpenSignal
  hello: Omit<PairHello, 't' | 'nonce'>
  timeoutMs?: number
}): Promise<{ digits: string; result: Promise<PairApprove | null>; close: () => void }> {
  const nonce = newNonce()
  const ch = opts.open(await pairChannel(opts.code))
  const digits = await confirmDigits(opts.code, nonce)
  const result = new Promise<PairApprove | null>((resolve) => {
    const t = setTimeout(() => resolve(null), opts.timeoutMs ?? 10 * 60_000)
    ch.on('approve', (raw) => {
      const a = parseApprove(raw, nonce)
      if (a) { clearTimeout(t); resolve(a) }
    })
    ch.on('deny', (raw) => { if (raw.nonce === nonce) { clearTimeout(t); resolve(null) } })
  })
  await ch.ready
  const hello: PairHello = { t: 'hello', nonce, ...opts.hello }
  ch.send('hello', hello as unknown as Record<string, unknown>)
  // Reenvia o "hello" algumas vezes (o Hub pode ter entrado no canal depois).
  let tries = 0
  const again = setInterval(() => { if (++tries > 20) clearInterval(again); else ch.send('hello', hello as unknown as Record<string, unknown>) }, 3_000)
  void result.finally(() => clearInterval(again))
  return { digits, result, close: () => { clearInterval(again); ch.close() } }
}
