// Vertal Linux · regras de segurança dos comandos (servidor e navegador usam o mesmo arquivo). Sem dependências.
// Portado do LOUCA (server/linuxSafety.ts, commit a2ea2f6) sem afrouxar nada.
// ── Segurança dos comandos ───────────────────────────────────────────────────────────────────────────────
const PRIVATE = /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|localhost\b|::1)/
const ATTACK = /\b(masscan|zmap|hydra|medusa|sqlmap|msfconsole|msfvenom|metasploit|aircrack-ng|aireplay-ng|reaver|wifite|hashcat|john|nikto|ettercap|bettercap|arpspoof|responder|crackmapexec|slowloris|hping3|mdk3|mdk4)\b/i
const DANGER = [
  /\brm\s+(-[a-z]*[rf][a-z]*\s+)+/i, /\bmkfs(\.\w+)?\b/i, /\bdd\s+[^|;]*\bof=/i, /\bwipefs\b/i, /\bshred\b/i, /\bfastboot\b/i,
  /\b(flash|flashall|heimdall|odin|esptool(\.py)?\s+[^;|]*write_flash)\b/i, /\badb\s+[^;|]*\b(reboot\s+bootloader|sideload|uninstall|shell\s+rm)\b/i,
  /:\(\)\s*\{\s*:\|:&\s*\};:/, /\bchmod\s+-R\s+777\s+\/(\s|$)/, />\s*\/dev\/(sd|nvme|mmcblk|block)/i, /\bgit\s+push\s+[^;|]*(--force|-f)\b/i,
  /\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f)/i, /\bdrop\s+(table|database)\b/i, /\btruncate\s+-s\s*0\b/i, /\b(shutdown|reboot|poweroff|halt)\b/i,
  /\bfind\b[^;|]*-delete\b/i,
]
const SECRET = /(sk-[A-Za-z0-9_-]{20,}|vtl_ai_[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|gho_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|sb_secret_[A-Za-z0-9_-]{10,}|sbp_[a-f0-9]{30,}|as-[A-Za-z0-9]{20,}|sk_live_[A-Za-z0-9]{16,}|rk_live_[A-Za-z0-9]{16,}|eyJhbGciOi[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,})/

export type Verdict = { kind: 'ok' } | { kind: 'danger'; why: string } | { kind: 'blocked'; why: string }
/** Classifica um comando. Exportada para teste. */
export function checkCommand(cmd: string, mode: 'cloud' | 'local'): Verdict {
  const c = cmd.trim()
  if (!c) return { kind: 'blocked', why: 'empty' }
  if (ATTACK.test(c)) return { kind: 'blocked', why: 'attack_tool' }
  if (/(^|[;&|(]\s*|\bsudo\s+|\bexec\s+|\btimeout\s+\S+\s+)nmap\b/i.test(c)) {
    // nmap só no modo local e só na rede da própria pessoa (endereços privados)
    const targets = c.replace(/^.*?\bnmap\b/is, '').split(/\s+/).filter((t) => t && !t.startsWith('-') && /[\d.:/a-z]/i.test(t) && /\d/.test(t))
    if (mode !== 'local' || !targets.length || !targets.every((t) => PRIVATE.test(t))) return { kind: 'blocked', why: 'scan_outside_own_network' }
  }
  if (SECRET.test(c)) return { kind: 'blocked', why: 'secret_in_command' }
  for (const re of DANGER) if (re.test(c)) return { kind: 'danger', why: re.source.slice(0, 40) }
  return { kind: 'ok' }
}
/** Caminho dentro do projeto (relativo, sem ".."). */
export function safePath(p: unknown): string | null {
  const s = String(p ?? '').trim().replace(/^\.\/+/, '')
  if (!s || s.length > 300 || s.startsWith('/') || s.startsWith('~') || s.split('/').some((x) => x === '..' || x === '') || /[\0\n\r]/.test(s)) return null
  return s
}
export const hasSecret = (s: string) => SECRET.test(s)
