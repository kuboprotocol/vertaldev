// Publicar jogo no GitMoon Action: chave compartilhada do executor e nada de ::add-mask:: com o segredo fora do GitHub.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { verifyEngineRunnerKey } from '../../supabase/functions/_shared/gamePublish/oidc'

const KEY = 'k'.repeat(16) + '0123456789abcdef0123'

describe('executor do GitMoon Action (GAME_PUBLISH_RUNNER_KEY)', () => {
  it('aceita só a chave certa e com a variável da função definida', () => {
    expect(verifyEngineRunnerKey(KEY, KEY)).toEqual({ ok: true, claims: { run_id: 'gitmoon', runner: 'gitmoon-action' } })
    expect(verifyEngineRunnerKey(KEY.slice(0, -1) + 'x', KEY)).toEqual({ ok: false, reason: 'engine_key' })
    expect(verifyEngineRunnerKey(KEY + 'a', KEY)).toEqual({ ok: false, reason: 'engine_key' })
    expect(verifyEngineRunnerKey('', KEY)).toEqual({ ok: false, reason: 'engine_key' })
    expect(verifyEngineRunnerKey(KEY, '')).toEqual({ ok: false, reason: 'engine_key_unset' })
    expect(verifyEngineRunnerKey(KEY, 'curta')).toEqual({ ok: false, reason: 'engine_key_unset' })
    expect(verifyEngineRunnerKey(null, undefined)).toEqual({ ok: false, reason: 'engine_key_unset' })
  })

  it('o executor só escreve ::add-mask:: no GitHub Actions e usa a chave quando ela existe', () => {
    const src = readFileSync('scripts/game-publish/runner.mjs', 'utf8')
    expect(src).toMatch(/if \(ON_GITHUB\) process\.stdout\.write\(`::add-mask::/)
    expect(src).toMatch(/'x-vertal-game-runner-key': key/)
    const router = readFileSync('supabase/functions/creative-router/index.ts', 'utf8')
    expect(router).toMatch(/req\.headers\.get\("x-vertal-game-runner-key"\)\) return await gamePublishRunnerEdge/)
  })

  it('o workflow do motor roda a cada 10 min e passa a chave como segredo', () => {
    const wf = readFileSync('.gitmoom/workflows/game-publish.yml', 'utf8')
    expect(wf).toMatch(/cron: "\*\/10 \* \* \* \*"/)
    expect(wf).toMatch(/GAME_PUBLISH_RUNNER_KEY: \$\{\{ secrets\.GAME_PUBLISH_RUNNER_KEY \}\}/)
  })
})
