// node --test scripts/publicar/migracoes-remotas.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRemoteMissing, decide } from './migracoes-remotas.mjs';

// Saída real do publicar 8dec84cc (commit 005527e, 28/12/2026): migração do PR #715 aplicada antes do merge.
const LOG_715 = `Migrações só conferidas: mostra o que seria aplicado (--dry-run).
DRY RUN: migrations will *not* be pushed to the database.
Connecting to remote database...
Remote migration versions not found in local migrations directory.

Make sure your local git repo is up-to-date. If the error persists, try repairing the migration history table:
supabase migration repair --status reverted 20261228090000

And update local migrations to match remote database:
supabase db pull
`;

function fakeGitHub({ main = [], prs = [] , fail = false } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (fail) return { ok: false, status: 403, json: async () => ({}) };
    const u = new URL(url);
    if (u.pathname.endsWith('/pulls')) {
      return { ok: true, status: 200, json: async () => prs.map((p) => ({ number: p.number, head: { sha: p.sha, ref: p.ref } })) };
    }
    if (u.pathname.endsWith('/contents/supabase/migrations')) {
      const ref = u.searchParams.get('ref');
      const names = ref === 'main' ? main : prs.find((p) => p.sha === ref)?.files;
      if (!names) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => names.map((name) => ({ name })) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { fetchImpl, calls };
}

test('lê a versão remota ausente da saída do supabase', () => {
  assert.deepEqual(parseRemoteMissing(LOG_715), { versions: ['20261228090000'] });
  assert.deepEqual(
    parseRemoteMissing(LOG_715.replace('reverted 20261228090000', 'reverted 20261228090000 20261227010101')),
    { versions: ['20261227010101', '20261228090000'] },
  );
});

test('outro erro no dry-run não vira aviso', () => {
  assert.equal(parseRemoteMissing('ERROR: syntax error at or near "tabel" (SQLSTATE 42601)'), null);
  assert.equal(parseRemoteMissing(LOG_715 + '\nERROR: relation "x" does not exist'), null);
  assert.equal(parseRemoteMissing('Found local migration files to be inserted before the last migration on remote database.'), null);
  assert.equal(parseRemoteMissing(''), null);
});

test('PR #715 já mergeado: versão achada na main → aviso e segue', async () => {
  const gh = fakeGitHub({ main: ['20261227000000_x.sql', '20261228090000_ebook_sweep_cron.sql'] });
  const r = await decide(LOG_715, { fetchImpl: gh.fetchImpl });
  assert.equal(r.ok, true);
  assert.match(r.lines[0], /^AVISO: .*20261228090000.* main: supabase\/migrations\/20261228090000_ebook_sweep_cron\.sql/);
  assert.equal(gh.calls.length, 1); // achou na main, nem olha os PRs
});

test('PR #715 ainda aberto: versão achada no PR → aviso com o número do PR', async () => {
  const gh = fakeGitHub({
    main: ['20261227000000_x.sql'],
    prs: [
      { number: 716, sha: 'aaa', ref: 'fix/x-link-do-post', files: ['20261227000000_x.sql'] },
      { number: 715, sha: 'bbb', ref: 'fix/ebook-sweep-tempo', files: ['20261227000000_x.sql', '20261228090000_ebook_sweep_cron.sql'] },
    ],
  });
  const r = await decide(LOG_715, { fetchImpl: gh.fetchImpl });
  assert.equal(r.ok, true);
  assert.match(r.lines[0], /PR #715 \(fix\/ebook-sweep-tempo\)/);
});

test('versão sem arquivo em lugar nenhum → falha (drift de verdade)', async () => {
  const gh = fakeGitHub({ main: ['20261227000000_x.sql'], prs: [{ number: 716, sha: 'aaa', ref: 'b', files: [] }] });
  const r = await decide(LOG_715, { fetchImpl: gh.fetchImpl });
  assert.equal(r.ok, false);
  assert.match(r.lines.at(-1), /^ERRO: .*drift de verdade.*20261228090000/);
});

test('uma achada e outra não → falha', async () => {
  const log = LOG_715.replace('reverted 20261228090000', 'reverted 20261228090000 20261201000000');
  const gh = fakeGitHub({ main: ['20261228090000_ebook_sweep_cron.sql'] });
  const r = await decide(log, { fetchImpl: gh.fetchImpl });
  assert.equal(r.ok, false);
  assert.ok(r.lines.some((l) => l.startsWith('AVISO:') && l.includes('20261228090000')));
  assert.ok(r.lines.some((l) => l.startsWith('ERRO:') && l.includes('20261201000000')));
});

test('GitHub fora do ar ou limite de API → falha (não publica sem conferir)', async () => {
  const r = await decide(LOG_715, { fetchImpl: fakeGitHub({ fail: true }).fetchImpl });
  assert.equal(r.ok, false);
  assert.match(r.lines[0], /Não consegui conferir/);
});
