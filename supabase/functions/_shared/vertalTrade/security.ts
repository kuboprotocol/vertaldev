// Vertal Trade AI · Security Monitoring (lógica pura). Reaproveita a defesa do conector MetaMask e acrescenta o
// formato de chave secreta da Solana (base58 de 64 bytes / array de 64 números) e chave Stellar (S… 56 chars).

import { bodyHasSecret as evmBodyHasSecret, looksLikeSecret as evmLooksLikeSecret } from "../vertalWallet/core.ts";

const B58 = /^[1-9A-HJ-NP-Za-km-z]+$/;

export function looksLikeTradeSecret(v: unknown): boolean {
  if (evmLooksLikeSecret(v)) return true;
  if (typeof v === "string") {
    const s = v.trim();
    if (B58.test(s) && s.length >= 86 && s.length <= 90) return true; // chave secreta Solana (64 bytes em base58)
    if (/^S[A-Z2-7]{55}$/.test(s)) return true; // seed Stellar
    // array JSON de 64 bytes (formato do id.json do solana-keygen)
    if (/^\[\s*(\d{1,3}\s*,\s*){63}\d{1,3}\s*\]$/.test(s)) return true;
  }
  if (Array.isArray(v) && v.length === 64 && v.every((x) => Number.isInteger(x) && x >= 0 && x <= 255)) return true;
  return false;
}

export function tradeBodyHasSecret(body: unknown, depth = 0): boolean {
  if (evmBodyHasSecret(body)) return true;
  if (depth > 5 || body == null) return false;
  if (looksLikeTradeSecret(body)) return true;
  if (Array.isArray(body)) return body.some((x) => tradeBodyHasSecret(x, depth + 1));
  if (typeof body === "object") {
    for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
      if (/seed|mnemonic|private.?key|secret.?key|secret.?phrase|frase.?semente|chave.?privada|keypair/i.test(k)) return true;
      if (tradeBodyHasSecret(v, depth + 1)) return true;
    }
  }
  return false;
}

export type SecurityEventKind =
  | "secret_material_refused"
  | "kill_switch_block"
  | "mainnet_block"
  | "replay_block"
  | "limit_block"
  | "tx_mismatch"
  | "signature_invalid"
  | "risk_veto";

export interface SecurityEvent {
  kind: SecurityEventKind;
  severity: "info" | "warn" | "critical";
  detail: Record<string, unknown>;
}

export function securityEvent(kind: SecurityEventKind, detail: Record<string, unknown> = {}): SecurityEvent {
  const severity = kind === "secret_material_refused" || kind === "tx_mismatch" || kind === "signature_invalid" ? "critical"
    : kind === "risk_veto" ? "info" : "warn";
  return { kind, severity, detail };
}
