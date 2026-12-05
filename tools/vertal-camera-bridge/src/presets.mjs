// Monta a URL da câmera pelas marcas de presets.json (mesma lista do Hub).
import { readFileSync } from 'node:fs'

export const PRESETS = JSON.parse(readFileSync(new URL('../presets.json', import.meta.url), 'utf8'))
const IP_OR_HOST = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*)$/i

export function buildSourceUrl(brand, f = {}) {
  const p = PRESETS[brand]
  if (!p) throw new Error(`marca desconhecida: ${brand} (use: ${Object.keys(PRESETS).join(', ')})`)
  if (brand === 'rtsp') {
    if (!/^rtsps?:\/\/\S+$/i.test(String(f.url ?? ''))) throw new Error('use --url rtsp://...')
    return String(f.url)
  }
  const ip = String(f.ip ?? '')
  if (!IP_OR_HOST.test(ip)) throw new Error('IP inválido (--ip 192.168.0.20)')
  const port = Number(f.port ?? p.defaultPort)
  const channel = Number(f.channel ?? 1)
  const stream = Number(f.stream ?? 1) === 0 ? 0 : 1
  return p.template
    .replace('{user}', encodeURIComponent(String(f.user ?? p.defaultUser)))
    .replace('{pass}', encodeURIComponent(String(f.pass ?? '')))
    .replace('{ip}', ip)
    .replace('{port}', String(port))
    .replace('{channel}', String(channel))
    .replace('{streamPlus1}', String(stream + 1))
    .replace('{stream}', String(stream))
    .replace(/^(\w+:\/\/):@/, '$1')
}

export const maskSourceUrl = (url) => String(url ?? '').replace(/^(\w+:\/\/)([^:@/]*):([^@/]*)@/, (_m, s, u) => `${s}${u}:••••@`)
