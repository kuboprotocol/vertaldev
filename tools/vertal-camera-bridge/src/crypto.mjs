// Mesmas derivações de supabase/functions/_shared/vertalCameras/pairing.ts (o teste do repo confere que batem).
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export const PAIR_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
export const sha256Hex = (text) => createHash('sha256').update(text, 'utf8').digest('hex')

export function normalizePairCode(input) {
  const s = String(input ?? '').toUpperCase().replace(/[\s\-_.]/g, '')
  if (s.length !== 8) return ''
  for (const ch of s) if (!PAIR_ALPHABET.includes(ch)) return ''
  return s
}

export const pairChannel = (code) => `vcam-pair-${sha256Hex(`vertal-cam-pair:${code}`).slice(0, 32)}`
export const roomChannel = (secret) => `vcam-room-${sha256Hex(`vertal-cam-room:${secret}`).slice(0, 40)}`
export const confirmDigits = (code, nonce) => String(parseInt(sha256Hex(`vertal-cam-confirm:${code}:${nonce}`).slice(0, 8), 16) % 10000).padStart(4, '0')
export const viewerProof = (secret, viewerId, nonce) => sha256Hex(`vertal-cam-proof:${secret}:${viewerId}:${nonce}`)
export const newNonce = () => randomBytes(12).toString('base64url')

export function checkViewerProof(secret, viewerId, nonce, proof) {
  if (typeof proof !== 'string' || proof.length !== 64 || !viewerId || !nonce) return false
  return timingSafeEqual(Buffer.from(viewerProof(secret, viewerId, nonce)), Buffer.from(proof))
}

export const isRoomSecret = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s)
