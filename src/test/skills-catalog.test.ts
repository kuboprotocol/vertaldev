// VERTAL_SKILLS_CATALOG: índice, busca (BM25), precedência das ferramentas internas, mensagem de referência e servidor
// com fetch falso (sem rede).
import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildCatalogSearch,
  internalToolOwns,
  loadSkillsCatalogConfig,
  normalizeTerms,
  parseCatalogIndex,
  rankCatalog,
  skillBody,
  SKILLS_CATALOG_CLOSE,
  SKILLS_CATALOG_OPEN,
  skillsCatalogMessage,
  skillUrl,
} from '../../supabase/functions/_shared/skillsCatalog/core';
import { resetSkillsCatalogCache, skillsCatalogChatMessage } from '../../supabase/functions/_shared/skillsCatalog/server';

const INDEX = {
  skills: [
    { id: 'skill.anthropics.xlsx', name: 'xlsx', description: 'Use this skill any time a spreadsheet file (Excel, xlsx, csv) is the primary input or output', path: 'skills/anthropics/xlsx/SKILL.md', tier: 'top1000', tags: ['docs', 'data'], requires_tools: ['code_exec'] },
    { id: 'skill.obra.systematic-debugging', name: 'systematic-debugging', description: 'Use when encountering any bug, test failure, or unexpected behavior, before proposing fixes', path: 'skills/obra/systematic-debugging/SKILL.md', tier: 'top1000', tags: ['code'], requires_tools: [] },
    { id: 'skill.x.song-maker', name: 'song-maker', description: 'Compose a music song track with vocals and audio', path: 'skills/x/song-maker/SKILL.md', tier: 'full', tags: ['media'], requires_tools: [] },
    { id: 'skill.bad.dup', name: 'xlsx', description: 'duplicate name is dropped', path: 'skills/bad/xlsx/SKILL.md' },
    { id: 'skill.bad.path', name: 'evil', description: 'path traversal is dropped', path: '../../etc/passwd' },
    { name: 'no-desc', path: 'skills/a/no-desc/SKILL.md' },
  ],
};
// Índice maior (como o real): a nota mínima do BM25 depende de quantas skills existem.
const BIG = { skills: [...INDEX.skills, ...Array.from({ length: 60 }, (_, i) => ({ id: `skill.f.filler-${i}`, name: `filler-${i}`, description: `Generic helper number ${i} for writing notes and lists`, path: `skills/f/filler-${i}/SKILL.md`, tags: ['writing'] }))] };
const MD = (title: string) => `---\nname: ${title}\ndescription: x\n---\n# ${title}\n\nStep 1: think. Step 2: do the thing carefully and verify every result before claiming it works.\n`;

describe('config', () => {
  it('ligado por padrão; off/false/0 desligam', () => {
    expect(loadSkillsCatalogConfig({}).enabled).toBe(true);
    for (const v of ['off', 'false', '0', 'OFF']) expect(loadSkillsCatalogConfig({ VERTAL_SKILLS_CATALOG: v }).enabled).toBe(false);
    expect(loadSkillsCatalogConfig({}).base).toBe('https://vertal-skills.kuboprotocol.workers.dev');
    expect(loadSkillsCatalogConfig({ VERTAL_SKILLS_CATALOG_BASE: 'http://inseguro' }).base).toBe('https://vertal-skills.kuboprotocol.workers.dev');
  });
});

describe('índice e busca', () => {
  const entries = parseCatalogIndex(INDEX);
  const search = buildCatalogSearch(entries);
  it('descarta nome repetido, caminho inseguro e sem descrição', () => {
    expect(entries.map((e) => e.id)).toEqual(['skill.anthropics.xlsx', 'skill.obra.systematic-debugging', 'skill.x.song-maker']);
    expect(entries.every((e) => e.id.startsWith('skill.'))).toBe(true);
  });
  it('traduz termos comuns do português', () => {
    expect(normalizeTerms('Crie uma planilha')).toContain('spreadsheet');
    expect(normalizeTerms('constructor toString')).toEqual(['constructor', 'tostring']);
  });
  it('acha a skill certa e ignora conversa vaga', () => {
    expect(rankCatalog(search, 'crie uma planilha excel de gastos', 3, 1)[0]?.entry.name).toBe('xlsx');
    expect(rankCatalog(search, 'meu teste falha com um bug estranho', 3, 1)[0]?.entry.name).toBe('systematic-debugging');
    expect(rankCatalog(search, 'oi tudo bem?', 3, 1)).toEqual([]);
    expect(rankCatalog(search, 'crie uma planilha excel', 1, 1).length).toBe(1);
  });
  it('no chat, mídia é das ferramentas internas (precedência)', () => {
    const song = entries.find((e) => e.name === 'song-maker')!;
    expect(internalToolOwns(song, 'chat')).toBe(true);
    expect(internalToolOwns(song, 'vibe')).toBe(false);
    expect(rankCatalog(search, 'compose music song with vocals', 3, 1, (e) => internalToolOwns(e, 'chat'))).toEqual([]);
  });
  it('url só para caminho seguro', () => {
    expect(skillUrl(loadSkillsCatalogConfig({}), entries[0])).toBe('https://vertal-skills.kuboprotocol.workers.dev/skills/anthropics/xlsx/SKILL.md');
  });
});

describe('mensagem de referência', () => {
  const [xlsx] = parseCatalogIndex(INDEX);
  it('sem skills → null; com skills → regras + corpo sem frontmatter + aviso de motor ausente', () => {
    expect(skillsCatalogMessage([], { surface: 'chat' })).toBeNull();
    const m = skillsCatalogMessage([{ entry: xlsx, body: MD('xlsx') }], { surface: 'chat' })!;
    expect(m.role).toBe('user');
    expect(m.content.startsWith(SKILLS_CATALOG_OPEN)).toBe(true);
    expect(m.content.endsWith(SKILLS_CATALOG_CLOSE)).toBe(true);
    expect(m.content).toContain('### skill.anthropics.xlsx');
    expect(m.content).toContain('vertal.*');
    expect(m.content).toContain('executar código/terminal');
    expect(m.content).not.toContain('name: xlsx');
    expect(skillBody(MD('a'))).toMatch(/^# a/);
  });
  it('corta o corpo para caber no orçamento', () => {
    const m = skillsCatalogMessage([{ entry: xlsx, body: MD('x') + 'z '.repeat(20000) }], { surface: 'vibe', available: ['code_exec'] })!;
    expect(m.content.length).toBeLessThan(12000);
    expect(m.content).not.toContain('executar código/terminal');
  });
});

describe('servidor (fetch falso)', () => {
  beforeEach(() => resetSkillsCatalogCache());
  const okFetch = (calls: string[]) => async (url: string) => {
    calls.push(url);
    if (url.endsWith('/index-lite.json')) return new Response(JSON.stringify(BIG), { status: 200 });
    if (url.endsWith('/SKILL.md')) return new Response(MD('xlsx'), { status: 200 });
    return new Response('nope', { status: 404 });
  };
  it('flag off → null sem rede', async () => {
    const calls: string[] = [];
    expect(await skillsCatalogChatMessage({ VERTAL_SKILLS_CATALOG: 'off' }, 'crie uma planilha excel', { surface: 'chat', fetch: okFetch(calls) as never })).toBeNull();
    expect(calls).toEqual([]);
  });
  it('baixa o índice uma vez e a skill sob demanda', async () => {
    const calls: string[] = [];
    const f = okFetch(calls) as never;
    const m1 = await skillsCatalogChatMessage({}, 'crie uma planilha excel de gastos mensais', { surface: 'chat', fetch: f });
    const m2 = await skillsCatalogChatMessage({}, 'crie uma planilha excel de gastos mensais', { surface: 'chat', fetch: f });
    expect(m1?.content).toContain('skill.anthropics.xlsx');
    expect(m2?.content).toBe(m1?.content);
    expect(calls.filter((u) => u.endsWith('index-lite.json')).length).toBe(1);
    expect(calls.filter((u) => u.endsWith('SKILL.md')).length).toBe(1);
  });
  it('catálogo fora do ar → null, sem quebrar', async () => {
    const f = (async () => { throw new Error('down'); }) as never;
    expect(await skillsCatalogChatMessage({}, 'crie uma planilha excel', { surface: 'chat', fetch: f })).toBeNull();
  });
});
