// Vertal Chat → Vertal Notebook (NOTEBOOK_SKILLS). Parte pura: transforma o que o chat criou (documento, planilha,
// apresentação, e-mail, e-book) em nota do caderno "Vertal Chat" e a skill em nota do caderno "Skills do Vertal".
// Sem React e sem armazenamento: testado em src/test/notebook-skills.test.ts.
import type { Artifact } from '@/lib/chatAgent/artifacts';
import type { Skill, SkillKind } from '../../../supabase/functions/_shared/notebookSkills/core';
import { NOTEBOOK_COLORS, nowIso, type Note, type Notebook, type Workspace } from './model';

export const CHAT_NOTEBOOK_ID = 'nb_vertal_chat';
export const SKILLS_NOTEBOOK_ID = 'nb_vertal_skills';
const MAX_ENTRY_CHARS = 40_000;

export interface ChatNotebookEntry {
  /** Chave estável (conversa + artefato): uma edição do mesmo artefato atualiza a mesma nota. */
  key: string;
  title: string;
  kind: SkillKind;
  /** Conteúdo em Markdown. */
  content: string;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const safe = (s: string) => String(s ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48) || 'x';
const cell = (s: string) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

function refToRowCol(ref: string): { r: number; c: number } | null {
  const m = /^([A-Z]+)(\d+)$/.exec(ref.toUpperCase());
  if (!m) return null;
  let c = 0;
  for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { r: Number(m[2]) - 1, c: c - 1 };
}

/** Planilha → tabela Markdown (até 60 linhas × 12 colunas; o resto é cortado). */
export function sheetCellsToMarkdown(cells: Record<string, string>): string {
  const grid: string[][] = [];
  let rows = 0;
  let cols = 0;
  for (const [ref, raw] of Object.entries(cells ?? {})) {
    const at = refToRowCol(ref);
    if (!at || at.r >= 60 || at.c >= 12 || !String(raw ?? '').trim()) continue;
    (grid[at.r] ??= [])[at.c] = String(raw).startsWith('=') ? '' : String(raw);
    rows = Math.max(rows, at.r + 1);
    cols = Math.max(cols, at.c + 1);
  }
  if (!rows || !cols) return '';
  const line = (r: number) => `| ${Array.from({ length: cols }, (_, c) => cell(grid[r]?.[c] ?? '')).join(' | ')} |`;
  return [line(0), `|${' --- |'.repeat(cols)}`, ...Array.from({ length: rows - 1 }, (_, i) => line(i + 1))].join('\n');
}

/** O que o chat criou → entrada do Notebook. null para o que não é texto (imagem, vídeo, música, app…). */
export function artifactToNotebookEntry(artifact: Artifact, conversationKey: string): ChatNotebookEntry | null {
  const key = `${safe(conversationKey)}_${safe(artifact.id)}`;
  const title = String(artifact.title ?? '').trim() || 'Criado no Vertal Chat';
  let kind: SkillKind;
  let content = '';
  switch (artifact.kind) {
    case 'doc': {
      kind = 'doc';
      const lines: string[] = [];
      for (const b of artifact.doc?.blocks ?? []) {
        if (!b.text?.trim()) continue;
        if (b.type === 'heading') lines.push(`## ${b.text}`, '');
        else if (b.type === 'bullet') lines.push(`- ${b.text}`);
        else lines.push(b.text, '');
      }
      content = lines.join('\n');
      break;
    }
    case 'sheet':
      kind = 'sheet';
      content = sheetCellsToMarkdown(artifact.sheet?.cells ?? {});
      break;
    case 'slides':
      kind = 'slides';
      content = (artifact.deck?.slides ?? [])
        .map((s, i) => [`## Slide ${i + 1}: ${s.title}`, ...(s.bullets ?? []).map((b) => `- ${b}`)].join('\n'))
        .join('\n\n');
      break;
    case 'email':
      kind = 'email';
      content = `**Assunto:** ${artifact.subject ?? ''}\n\n${artifact.body ?? ''}`;
      break;
    case 'ebook':
      kind = 'ebook';
      content = String(artifact.content ?? '');
      break;
    default:
      return null;
  }
  content = content.trim();
  if (content.length < 20) return null;
  return { key, title, kind, content: clip(content, MAX_ENTRY_CHARS) };
}

export const chatNoteId = (entry: Pick<ChatNotebookEntry, 'key'>) => `n_vc_${entry.key}`;
export const skillNoteId = (skill: Pick<Skill, 'hash'>) => `n_sk_${skill.hash.slice(0, 20)}`;

function ensureNotebook(ws: Workspace, nb: Pick<Notebook, 'id' | 'name' | 'description' | 'emoji' | 'color'>): Workspace {
  if (ws.notebooks.some((n) => n.id === nb.id)) return ws;
  const t = nowIso();
  return { ...ws, notebooks: [{ ...nb, archived: false, createdAt: t, updatedAt: t }, ...ws.notebooks] };
}

function upsertNote(ws: Workspace, note: Omit<Note, 'createdAt' | 'updatedAt'>): Workspace {
  const t = nowIso();
  const at = ws.notes.findIndex((n) => n.id === note.id);
  const notes = [...ws.notes];
  if (at >= 0) notes[at] = { ...notes[at], ...note, updatedAt: t };
  else notes.unshift({ ...note, createdAt: t, updatedAt: t });
  const notebooks = ws.notebooks.map((n) => (n.id === note.notebookId ? { ...n, updatedAt: t } : n));
  return { ...ws, notes, notebooks };
}

const KIND_LABEL: Record<SkillKind, string> = { doc: 'Documento', sheet: 'Planilha', slides: 'Apresentação', email: 'E-mail', ebook: 'E-book', note: 'Nota' };

/** Grava a entrada no caderno "Vertal Chat" e, se houver, a skill no caderno "Skills do Vertal". Não muda o original. */
export function addChatEntryToWorkspace(ws: Workspace, entry: ChatNotebookEntry, skill?: Skill | null): Workspace {
  let next = ensureNotebook(ws, {
    id: CHAT_NOTEBOOK_ID,
    name: 'Vertal Chat',
    description: 'Tudo o que o Vertal Chat criou para você, salvo automaticamente.',
    emoji: '💬',
    color: 2 % NOTEBOOK_COLORS.length,
  });
  next = upsertNote(next, {
    id: chatNoteId(entry),
    notebookId: CHAT_NOTEBOOK_ID,
    title: `${KIND_LABEL[entry.kind]} · ${entry.title}`,
    content: entry.content,
    origin: 'ai',
    inContext: true,
  });
  if (!skill) return next;
  next = ensureNotebook(next, {
    id: SKILLS_NOTEBOOK_ID,
    name: 'Skills do Vertal',
    description: 'O que o Vertal aprendeu com os seus documentos, sem dados pessoais. O chat usa isso para te ajudar.',
    emoji: '🧠',
    color: 1 % NOTEBOOK_COLORS.length,
  });
  return upsertNote(next, {
    id: skillNoteId(skill),
    notebookId: SKILLS_NOTEBOOK_ID,
    title: `Skill · ${skill.title}`,
    content: [`> ${skill.summary}`, '', skill.body, '', `_Tags: ${skill.tags.join(', ')}_`].join('\n'),
    origin: 'ai',
    inContext: true,
  });
}
