// @vitest-environment node
// Vertal Trade AI · Fase 5 · RLS de TODAS as tabelas trade_* (Fases 1–5), conferida no SQL de supabase/manual/.
// Para cada tabela: RLS ligado, anon sem nada, cliente sem INSERT/UPDATE/DELETE (escrita só service role), nenhuma política
// de escrita para "authenticated"/"anon", leitura (quando existe) só da própria linha, e nenhuma função SECURITY DEFINER.
// A conferência AO VIVO (anon e outra conta contra o banco real) fica em scripts/trade-rls-live-check.mjs.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const DIR = join(__dirname, '../../supabase/manual')
const files = readdirSync(DIR).filter((f) => /vertal_trade_ai.*\.sql$/.test(f)).sort()
const sql = files.map((f) => readFileSync(join(DIR, f), 'utf8')).join('\n')
  .split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')

const tables = [...sql.matchAll(/create table if not exists public\.(trade_[a-z0-9_]+)/gi)].map((m) => m[1])
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

describe('RLS das tabelas do Trade AI (todas as fases)', () => {
  it('acha as tabelas das 5 fases', () => {
    expect(files.length).toBeGreaterThanOrEqual(5)
    for (const t of ['trade_proposals', 'trade_events', 'trade_paper_accounts', 'trade_track_record', 'trade_rate_limits', 'trade_metrics', 'trade_beta_access', 'trade_admin_audit', 'trade_notify_prefs', 'trade_notify_log', 'trade_onboarding', 'trade_paper_schedules']) {
      expect(tables, t).toContain(t)
    }
  })

  // "revoke all on a, b, c from anon[, authenticated]" → papéis revogados por tabela (as Fases 1 e 3 usam a forma com lista)
  const revoked = new Map<string, Set<string>>()
  for (const m of sql.matchAll(/revoke (all|insert, update, delete) on ([^;]+?) from ([a-z_, ]+);/gi)) {
    const what = m[1].toLowerCase()
    for (const tb of m[2].split(',').map((x) => x.trim().replace(/^public\./, ''))) {
      for (const role of m[3].split(',').map((x) => x.trim())) {
        const k = `${tb}|${role}`
        revoked.set(k, new Set([...(revoked.get(k) ?? []), what]))
      }
    }
  }

  for (const t of tables) {
    it(`${t}: RLS ligado, anon fora, nenhuma política de escrita para o cliente`, () => {
      const T = esc(t)
      expect(sql, `${t} sem enable row level security`).toMatch(new RegExp(`alter table public\\.${T} enable row level security`, 'i'))
      expect(revoked.get(`${t}|anon`)?.has('all'), `${t}: anon precisa de revoke all`).toBe(true)
      const policies = [...sql.matchAll(new RegExp(`create policy [a-z0-9_]+ on public\\.${T}([^;]*);`, 'gi'))].map((m) => m[1].toLowerCase())
      for (const p of policies) {
        expect(p, `${t}: política de escrita para cliente`).not.toMatch(/for (insert|update|delete|all)/)
        expect(p, `${t}: política para anon`).not.toMatch(/to anon|to public/)
        expect(p, `${t}: leitura precisa ser só da própria linha`).toMatch(/user_id = auth\.uid\(\)/)
      }
      expect(sql).not.toMatch(new RegExp(`grant (insert|update|delete|all)[^;]*on public\\.${T} to (anon|authenticated)`, 'i'))
    })
  }

  it('Fase 5: além do RLS, o cliente também perde o privilégio de escrita (defesa em profundidade)', () => {
    for (const t of ['trade_metrics', 'trade_notify_prefs', 'trade_notify_log', 'trade_onboarding', 'trade_paper_schedules', 'trade_beta_access', 'trade_admin_audit', 'trade_rate_limits']) {
      const r = revoked.get(`${t}|authenticated`)
      expect(r?.has('all') || r?.has('insert, update, delete'), t).toBe(true)
    }
  })

  it('nenhuma função SECURITY DEFINER; funções novas só para o service role', () => {
    expect(sql).not.toMatch(/security definer/i)
    for (const fn of ['trade_rate_hit', 'trade_phase5_cleanup']) {
      expect(sql).toMatch(new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon, authenticated`, 'i'))
      expect(sql).toMatch(new RegExp(`grant execute on function public\\.${fn}\\([^)]*\\) to service_role`, 'i'))
    }
  })

  it('console de beta e auditoria: o cliente não lê nem a própria linha', () => {
    for (const t of ['trade_beta_access', 'trade_admin_audit', 'trade_rate_limits']) {
      expect(sql).toMatch(new RegExp(`revoke all on public\\.${t} from anon, authenticated`, 'i'))
      expect(sql).not.toMatch(new RegExp(`create policy [a-z0-9_]+ on public\\.${t}`, 'i'))
    }
  })

  it('a Fase 5 é puramente aditiva (nada de drop table / alter de colunas existentes / delete fora da limpeza)', () => {
    const p5 = readFileSync(join(DIR, '20261213_vertal_trade_ai_phase5.sql'), 'utf8').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')
    expect(p5).not.toMatch(/drop table|alter table public\.trade_[a-z_]+ (add|drop|alter) column|truncate/i)
    expect(p5).not.toMatch(/cron\.schedule/i) // o job do pg_cron só existe comentado (passo opcional, depois do OK)
  })
})
