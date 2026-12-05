// Configuração da Ponte (bridge.json) e o go2rtc.yaml que ela gera. As senhas das câmeras ficam SÓ aqui.
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs'
import { join } from 'node:path'

export const DATA_DIR = process.env.VERTAL_BRIDGE_DIR || join(process.cwd(), 'data')
export const CONFIG_PATH = join(DATA_DIR, 'bridge.json')
export const GO2RTC_YAML = process.env.VERTAL_GO2RTC_CONFIG || join(DATA_DIR, 'go2rtc.yaml')
export const GO2RTC_API = (process.env.VERTAL_GO2RTC_API || 'http://127.0.0.1:1984').replace(/\/+$/, '')

export function loadConfig() {
  if (!existsSync(CONFIG_PATH)) return { name: 'Ponte de câmeras', server: '', key: '', cameras: [] }
  return JSON.parse(readFileSync(CONFIG_PATH, 'utf8'))
}

export function saveConfig(cfg) {
  mkdirSync(DATA_DIR, { recursive: true })
  writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2))
  try { chmodSync(CONFIG_PATH, 0o600) } catch { /* Windows */ }
  writeGo2rtc(cfg)
}

/** Nome de stream seguro para o go2rtc (letras, números, - e _). */
export const streamKey = (name) => String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'camera'

export function go2rtcYaml(cfg) {
  const lines = ['# Gerado pela Vertal Camera Bridge. Não edite à mão: use "vertal-camera-bridge add/remove".', 'api:', '  listen: "127.0.0.1:1984"', 'rtsp:', '  listen: ""', 'webrtc:', '  listen: ":8555"', '  candidates:', '    - stun:8555', 'streams:']
  for (const c of cfg.cameras) lines.push(`  ${c.key}: ${JSON.stringify(c.source)}`)
  if (!cfg.cameras.length) lines.push('  {}')
  return lines.join('\n') + '\n'
}

export function writeGo2rtc(cfg) {
  writeFileSync(GO2RTC_YAML, go2rtcYaml(cfg))
  try { chmodSync(GO2RTC_YAML, 0o600) } catch { /* Windows */ }
}
