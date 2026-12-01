// @vitest-environment node
//
// Regression (2026-11-29): connector-credentials-save / -test crashed on EVERY request (even the CORS
// preflight) with WORKER_ERROR. A top-level validateEnv() only accepted CONNECTOR_ENC_KEY as base64 via
// atob(); the production key is in a format encKey.ts accepts (a 64-char hex key decodes in atob to
// 48 bytes), so the worker threw at boot and no api-key connector could be saved
// ("Failed to send a request to the Edge Function").
// Also covers: missing api_credentials_safe view (status always "Not connected") and the fake
// "Connect <name>" button that showed "connected (simulated)" without saving anything.

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { connectorEnvProblem } from '../../supabase/functions/_shared/connectorEnv'
import { parseEncKey } from '../../supabase/functions/_shared/encKey'
import { connectorConnectAction } from '@/lib/connectorConnectAction'

const root = path.resolve(__dirname, '../..')
const read = (p: string) => readFileSync(path.join(root, p), 'utf8')

// Deterministic test keys (not real secrets): 32 bytes 0x00..0x1f.
const bytes = Array.from({ length: 32 }, (_, i) => i)
const HEX = bytes.map((b) => b.toString(16).padStart(2, '0')).join('')
const B64 = Buffer.from(bytes).toString('base64')
const B64URL = B64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

const env = (key: string | undefined) => (k: string) =>
  k === 'CONNECTOR_ENC_KEY' ? key : `value-of-${k}`

describe('connector-credentials functions do not crash at boot on a valid key', () => {
  it('the old base64-only check rejected a valid 64-char hex key (the bug)', () => {
    // What the old validateEnv did: atob(key).length must be 32. Hex is "valid base64" but 48 bytes.
    expect(atob(HEX).length).toBe(48)
    expect(parseEncKey(HEX)).not.toBeNull()
  })

  it('accepts hex, base64 and base64url keys of 32 bytes', () => {
    expect(connectorEnvProblem(env(HEX))).toBeNull()
    expect(connectorEnvProblem(env(B64))).toBeNull()
    expect(connectorEnvProblem(env(B64URL))).toBeNull()
  })

  it('decodes hex and base64 forms of the same key to the same bytes (existing rows stay decryptable)', () => {
    expect(Array.from(parseEncKey(HEX)!)).toEqual(bytes)
    expect(Array.from(parseEncKey(B64)!)).toEqual(bytes)
  })

  it('reports a wrong-size or missing key without leaking its value', () => {
    const bad = Buffer.alloc(48, 7).toString('base64')
    const msg = connectorEnvProblem(env(bad))
    expect(msg).toMatch(/CONNECTOR_ENC_KEY/)
    expect(msg).not.toContain(bad)
    expect(connectorEnvProblem(env(undefined))).toMatch(/Missing environment variables: CONNECTOR_ENC_KEY/)
  })

  for (const fn of ['connector-credentials-save', 'connector-credentials-test']) {
    it(`${fn}: no top-level validateEnv() and OPTIONS is answered before any env check`, () => {
      const src = read(`supabase/functions/${fn}/index.ts`)
      expect(src).not.toMatch(/^validateEnv\(\)/m)
      expect(src).not.toMatch(/atob\(encKey\)/)
      expect(src).not.toMatch(/fromB64\(raw\)/)
      const serveAt = src.indexOf('Deno.serve')
      const optionsAt = src.indexOf("req.method === 'OPTIONS'", serveAt)
      const envAt = src.indexOf('envErrorResponse()', serveAt)
      expect(optionsAt).toBeGreaterThan(serveAt)
      expect(envAt).toBeGreaterThan(optionsAt)
    })
  }

  for (const fn of ['web3-connection-save', 'web3-connection-test']) {
    it(`${fn}: reads CONNECTOR_ENC_KEY with parseEncKey (same rule as connectorCrypto)`, () => {
      const src = read(`supabase/functions/${fn}/index.ts`)
      expect(src).toContain('parseEncKey(raw)')
      expect(src).not.toMatch(/fromB64\(raw\)/)
    })
  }
})

describe('api_credentials_safe view exists and exposes no secrets', () => {
  const sql = read('supabase/migrations/20261129160000_api_credentials_safe_view.sql')
  it('is owner-only with security_invoker and no ciphertext/iv/tag', () => {
    expect(sql).toMatch(/CREATE OR REPLACE VIEW public\.api_credentials_safe/)
    expect(sql).toMatch(/security_invoker = on/)
    expect(sql).toMatch(/WHERE auth\.uid\(\) = user_id/)
    const body = sql.slice(sql.indexOf('CREATE OR REPLACE VIEW'))
    const select = body.slice(body.indexOf('SELECT'), body.indexOf('FROM public.api_credentials'))
    expect(select).not.toMatch(/ciphertext|\biv\b|\btag\b/)
    expect(sql).toMatch(/REVOKE ALL ON public\.api_credentials_safe FROM anon/)
  })
})

describe('"Connect <name>" never fakes a connection', () => {
  it('an api-key connector such as AbacatePay goes to the key setup page', () => {
    expect(connectorConnectAction({ slug: 'abacatepay', status: 'available', authType: 'api_key' })).toBe('setup')
  })
  it('a connector with no real connect flow says so instead of pretending', () => {
    expect(connectorConnectAction({ slug: 'some-webhook', status: 'available', authType: 'webhook' })).toBe('unavailable')
  })
  it('keeps GitHub, Stripe, Fluxos apps and coming-soon routing', () => {
    expect(connectorConnectAction({ slug: 'github', status: 'available', authType: 'oauth' })).toBe('github')
    expect(connectorConnectAction({ slug: 'stripe', status: 'available', authType: 'oauth' })).toBe('stripe')
    expect(connectorConnectAction({ slug: 'x', status: 'available', authType: 'oauth', fluxosApp: 'x' })).toBe('setup')
    expect(connectorConnectAction({ slug: 'y', status: 'coming_soon', authType: 'api_key' })).toBe('coming_soon')
  })
  it('the detail page has no simulated connect left', () => {
    const src = read('src/pages/ConnectorDetailPage.tsx')
    expect(src).not.toMatch(/connected \(simulated\)/)
    expect(src).not.toMatch(/fakeConnected/)
    expect(src).toContain("from('api_credentials_safe')")
  })
})
