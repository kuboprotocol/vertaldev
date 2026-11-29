// Checagem de ambiente das funções connector-credentials-save / -test.
//
// Bug (2026-11-29): cada função rodava um validateEnv() no topo do arquivo que só aceitava
// CONNECTOR_ENC_KEY em base64 (atob + 32 bytes). A chave de produção está num formato que
// encKey.ts aceita (hex de 64 caracteres decodifica em atob para 48 bytes), então o worker
// morria no boot com WORKER_ERROR em TODA requisição, inclusive no preflight OPTIONS, e
// nenhum conector por chave de API podia ser salvo.
//
// Agora: mesma regra de chave que connectorCrypto/gmailCrypto (parseEncKey: base64,
// base64url ou hex, 32 bytes), sem lançar no boot. A função responde ao OPTIONS sempre e
// devolve 503 com mensagem clara se faltar algo. Nunca inclui o valor da chave.
//
// Puro (sem Deno/DOM): roda na Edge Function e no Vitest.
import { encKeyState } from './encKey.ts'

export const CONNECTOR_REQUIRED_ENV = [
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'CONNECTOR_ENC_KEY',
] as const

/** null = ambiente ok; senão, descrição do problema (só nomes de variáveis, nunca valores). */
export function connectorEnvProblem(get: (key: string) => string | undefined | null): string | null {
  const missing = CONNECTOR_REQUIRED_ENV.filter((k) => !String(get(k) ?? '').trim())
  if (missing.length > 0) return `Missing environment variables: ${missing.join(', ')}`
  if (encKeyState(get('CONNECTOR_ENC_KEY')) !== 'ok') {
    return 'CONNECTOR_ENC_KEY must decode to 32 bytes (base64, base64url or hex)'
  }
  return null
}
