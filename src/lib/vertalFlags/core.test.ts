// @vitest-environment node
// VERTAL_FLAGS: botões de liga e desliga no banco (tabela vertal_flags) para não passar do limite de 100 chaves.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { FLAG_VALUE_MAX, isDbFlagName, mergeFlagEnv, sanitizeDbFlags } from '../../../supabase/functions/_shared/vertalFlags/core'
import { automacoesAllowed } from '../../../supabase/functions/_shared/negocioAutomacoes/core'
import { whatsappNegocioAllowed, whatsappNegocioFlagOn } from '../../../supabase/functions/_shared/whatsappNegocio/core'

const U = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const OTHER = '00000000-0000-4000-8000-000000000000'
const root = path.resolve(__dirname, '../../..')
const read = (f: string) => readFileSync(path.join(root, f), 'utf8')
const envOf = (vars: Record<string, string | undefined>) => (k: string) => vars[k]

describe('nomes que podem vir do banco', () => {
  it('só VERTAL_*, nunca com cara de segredo', () => {
    expect(isDbFlagName('VERTAL_AUTOMACOES')).toBe(true)
    expect(isDbFlagName('VERTAL_AUTOMACOES_USER_IDS')).toBe(true)
    expect(isDbFlagName('VERTAL_WHATSAPP_NEGOCIO')).toBe(true)
    expect(isDbFlagName('CONNECTOR_ENC_KEY')).toBe(false)
    expect(isDbFlagName('STRIPE_SECRET_KEY')).toBe(false)
    expect(isDbFlagName('VERTAL_OLLAMA_TOKEN')).toBe(false)
    expect(isDbFlagName('VERTAL_CHAT_SCHEDULER_CRON_KEY')).toBe(false)
    expect(isDbFlagName('VERTAL_X_SECRET')).toBe(false)
    expect(isDbFlagName('vertal_automacoes')).toBe(false)
    expect(isDbFlagName('VERTAL_')).toBe(false)
  })
  it('sanitizeDbFlags ignora linhas estranhas e valores grandes demais', () => {
    expect(sanitizeDbFlags(null)).toEqual({})
    expect(sanitizeDbFlags([
      { name: 'VERTAL_AUTOMACOES', value: 'on' },
      { name: 'GITHUB_CLIENT_SECRET', value: 'x' },
      { name: 'VERTAL_BIG', value: 'x'.repeat(FLAG_VALUE_MAX + 1) },
      { name: 'VERTAL_NUM', value: 1 },
      'lixo',
    ])).toEqual({ VERTAL_AUTOMACOES: 'on' })
  })
})

describe('mergeFlagEnv', () => {
  it('a chave do Supabase vale primeiro; vazia ou ausente, vale o banco', () => {
    const db = { VERTAL_AUTOMACOES: 'on', VERTAL_AUTOMACOES_USER_IDS: U }
    expect(mergeFlagEnv(envOf({}), db)('VERTAL_AUTOMACOES')).toBe('on')
    expect(mergeFlagEnv(envOf({ VERTAL_AUTOMACOES: 'off' }), db)('VERTAL_AUTOMACOES')).toBe('off')
    expect(mergeFlagEnv(envOf({ VERTAL_AUTOMACOES: '' }), db)('VERTAL_AUTOMACOES')).toBe('on')
    expect(mergeFlagEnv(envOf({}), db)('VERTAL_NADA')).toBeUndefined()
  })
  it('segredo nunca vem do banco, mesmo se alguém gravar', () => {
    const db = { CONNECTOR_ENC_KEY: 'x', VERTAL_OLLAMA_TOKEN: 'y' } as Record<string, string>
    expect(mergeFlagEnv(envOf({}), db)('CONNECTOR_ENC_KEY')).toBeUndefined()
    expect(mergeFlagEnv(envOf({}), db)('VERTAL_OLLAMA_TOKEN')).toBeUndefined()
    expect(mergeFlagEnv(envOf({ CONNECTOR_ENC_KEY: 'real' }), db)('CONNECTOR_ENC_KEY')).toBe('real')
  })
  it('liga as automações e o WhatsApp só para quem está na lista', () => {
    const env = mergeFlagEnv(envOf({}), {
      VERTAL_AUTOMACOES: 'on', VERTAL_AUTOMACOES_USER_IDS: U,
      VERTAL_WHATSAPP_NEGOCIO: 'on', VERTAL_WHATSAPP_NEGOCIO_USER_IDS: U,
    })
    expect(automacoesAllowed(env, U)).toBe(true)
    expect(automacoesAllowed(env, OTHER)).toBe(false)
    expect(whatsappNegocioFlagOn(env)).toBe(true)
    expect(whatsappNegocioAllowed(env, U)).toBe(true)
    expect(whatsappNegocioAllowed(env, OTHER)).toBe(false)
    expect(automacoesAllowed(mergeFlagEnv(envOf({}), {}), U)).toBe(false)
  })
})

describe('onde é lido', () => {
  it('webhooks, painel, caixa, envio e agendador carregam o banco antes de olhar a flag', () => {
    for (const f of ['whatsapp-negocio-webhook/index.ts', 'telegram-negocio-webhook/index.ts']) {
      const s = read(`supabase/functions/${f}`)
      expect(s).toMatch(/import \{ flagEnv as env, primeDbFlags \} from "\.\.\/_shared\/vertalFlags\/db\.ts"/)
      expect(s.indexOf('await primeDbFlags()')).toBeLessThan(s.indexOf('Allowed(env'))
      expect(s).not.toMatch(/const env = \(k: string\) => Deno\.env\.get\(k\)/)
    }
    expect(read('supabase/functions/whatsapp-negocio/index.ts')).toMatch(/const envGet = await flagEnvReady\(\);/)
    expect(read('supabase/functions/channel-inbox/index.ts')).toMatch(/whatsappNegocioFlagOn\(await flagEnvReady\(\)\)/)
    expect(read('supabase/functions/_shared/negocioAutomacoes/edge.ts')).toMatch(/automacoesAllowed\(await flagEnvReady\(\), user\.id\)/)
    const edge = read('supabase/functions/_shared/whatsappNegocio/edge.ts')
    expect((edge.match(/await primeDbFlags\(\);/g) ?? []).length).toBe(2)
  })
  it('db.ts: cache curto e erro mantém o que tinha (começa desligado)', () => {
    const db = read('supabase/functions/_shared/vertalFlags/db.ts')
    expect(db).toMatch(/const TTL_MS = 30_000;/)
    expect(db).toMatch(/let cache: \{ at: number; values: Record<string, string> \} = \{ at: 0, values: \{\} \};/)
    expect(db).toMatch(/\.from\(FLAGS_TABLE\)\.select\("name,value"\)/)
  })
  it('migration: RLS ligado, só admin (has_role) e service_role, nome VERTAL_*', () => {
    const sql = read('supabase/migrations/20261224100000_vertal_flags.sql')
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/)
    expect(sql).toMatch(/REVOKE ALL ON public\.vertal_flags FROM anon;/)
    expect(sql).toMatch(/USING \(public\.has_role\('admin'\)\)\s+WITH CHECK \(public\.has_role\('admin'\)\)/)
    expect(sql).toMatch(/CHECK \(name ~ '\^VERTAL_\[A-Z0-9_\]\{1,80\}\$'\)/)
    expect(sql).toMatch(/SET search_path = public/)
  })
})
