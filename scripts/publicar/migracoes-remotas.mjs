#!/usr/bin/env node
// Checagem de migrações do publicar (.gitmoom/workflows/publicar.yml), quando o `supabase db push --dry-run` falha.
//
// Caso tratado: o banco (kubovibe) tem uma versão de migração que ainda não está neste commit
// ("Remote migration versions not found in local migrations directory"). Isso acontece quando a migração de um PR
// é aplicada no banco antes do merge: o publicar de outro commit cai nessa janela, sem que nada esteja errado no site.
//
// Para cada versão remota ausente, procura supabase/migrations/<versão>_*.sql na main mais nova do GitHub e nos
// PRs abertos. Se todas forem achadas, escreve um AVISO (versão e onde está) e sai com 0: o site segue publicando.
// Se alguma não for achada em lugar nenhum, é drift de verdade: sai com 1, como antes.
// Qualquer outro erro do dry-run (migração local pendente fora de ordem, erro de SQL, conexão) também sai com 1.
// Nunca roda repair nem aplica migração: só lê o log e a API pública do GitHub.
//
// Uso: node scripts/publicar/migracoes-remotas.mjs <arquivo-com-a-saída-do-dry-run>
// Ambiente opcional: MIGRACOES_GITHUB_REPO (padrão kuboprotocol/vertaldev), GITHUB_TOKEN (só para limite de API).
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const REMOTE_MISSING = 'Remote migration versions not found in local migrations directory';
// Sinais de que o dry-run teve outro problema além das versões remotas ausentes.
const OTHER_PROBLEMS = [
  /ERROR:/i,
  /SQLSTATE/i,
  /Found local migration files to be inserted before the last migration/i,
  /failed to connect/i,
  /connection refused/i,
  /password authentication failed/i,
];

/** Lê a saída do dry-run. Devolve { versions } se o único problema for versão remota ausente; senão null. */
export function parseRemoteMissing(log) {
  const text = String(log || '');
  if (!text.includes(REMOTE_MISSING)) return null;
  if (OTHER_PROBLEMS.some((re) => re.test(text))) return null;
  const versions = new Set();
  for (const m of text.matchAll(/migration repair --status reverted ([0-9 ]+)/g)) {
    for (const v of m[1].trim().split(/\s+/)) if (/^\d{14}$/.test(v)) versions.add(v);
  }
  if (versions.size === 0) return null;
  return { versions: [...versions].sort() };
}

function headers(token) {
  const h = { Accept: 'application/vnd.github+json', 'User-Agent': 'gitmoon-action-publicar' };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

async function getJson(fetchImpl, url, token) {
  const r = await fetchImpl(url, { headers: headers(token) });
  if (!r.ok) throw new Error(`GitHub respondeu ${r.status} em ${url.replace(/\?.*$/, '')}`);
  return r.json();
}

async function migrationNames(fetchImpl, repo, ref, token) {
  const list = await getJson(
    fetchImpl,
    `https://api.github.com/repos/${repo}/contents/supabase/migrations?ref=${encodeURIComponent(ref)}`,
    token,
  );
  return Array.isArray(list) ? list.map((f) => f.name) : [];
}

const fileFor = (names, version) => names.find((n) => n.startsWith(`${version}_`) && n.endsWith('.sql'));

/** Procura cada versão na main do GitHub e nos PRs abertos. Devolve { found: {versão: lugar}, missing: [...] }. */
export async function locateVersions(versions, { fetchImpl = fetch, repo = 'kuboprotocol/vertaldev', token } = {}) {
  const found = {};
  const pending = () => versions.filter((v) => !found[v]);
  const mainNames = await migrationNames(fetchImpl, repo, 'main', token);
  for (const v of versions) {
    const f = fileFor(mainNames, v);
    if (f) found[v] = { where: 'main', file: f };
  }
  if (pending().length) {
    const prs = [];
    for (let page = 1; page <= 5; page++) {
      const batch = await getJson(
        fetchImpl,
        `https://api.github.com/repos/${repo}/pulls?state=open&sort=updated&direction=desc&per_page=100&page=${page}`,
        token,
      );
      prs.push(...batch);
      if (batch.length < 100) break;
    }
    for (const pr of prs) {
      if (!pending().length) break;
      let names;
      try {
        names = await migrationNames(fetchImpl, repo, pr.head.sha, token);
      } catch {
        continue; // PR sem a pasta (ou ref ilegível): não prova nada
      }
      for (const v of pending()) {
        const f = fileFor(names, v);
        if (f) found[v] = { where: `PR #${pr.number} (${pr.head.ref})`, file: f, pr: pr.number };
      }
    }
  }
  return { found, missing: pending() };
}

/** Decide o resultado. Devolve { ok, lines } com as linhas para o log. */
export async function decide(log, opts = {}) {
  const parsed = parseRemoteMissing(log);
  if (!parsed) {
    return { ok: false, lines: ['Checagem de migrações falhou por outro motivo (não é só versão remota ausente): falha mantida.'] };
  }
  let res;
  try {
    res = await locateVersions(parsed.versions, opts);
  } catch (e) {
    return {
      ok: false,
      lines: [`Não consegui conferir no GitHub as versões remotas ausentes (${parsed.versions.join(', ')}): ${e.message}. Falha mantida.`],
    };
  }
  const lines = [];
  for (const v of parsed.versions) {
    const f = res.found[v];
    if (f) {
      lines.push(
        `AVISO: o banco já tem a migração ${v}, que não está neste commit. Ela está em ${f.where}: supabase/migrations/${f.file}. ` +
          'Provável migração aplicada antes do merge. O site segue publicando; nada foi alterado no banco.',
      );
    }
  }
  if (res.missing.length) {
    lines.push(
      `ERRO: versões no banco sem arquivo na main nem em PR aberto (drift de verdade): ${res.missing.join(', ')}. ` +
        'Não publico. Confira o histórico de migrações do kubovibe (o motor não roda repair).',
    );
    return { ok: false, lines };
  }
  return { ok: true, lines };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const file = process.argv[2];
  if (!file) {
    console.error('Uso: node scripts/publicar/migracoes-remotas.mjs <saida-do-dry-run>');
    process.exit(2);
  }
  const { ok, lines } = await decide(readFileSync(file, 'utf8'), {
    repo: process.env.MIGRACOES_GITHUB_REPO || 'kuboprotocol/vertaldev',
    token: process.env.GITHUB_TOKEN || undefined,
  });
  for (const l of lines) console.log(l);
  process.exit(ok ? 0 : 1);
}
