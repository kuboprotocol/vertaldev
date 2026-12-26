// Vertal Chat → Vertal Notebook → skills (NOTEBOOK_SKILLS). O lado com efeitos: grava no Notebook do navegador,
// guarda as skills do usuário, compartilha a versão anônima pelo servidor e avisa no chat.
//
// Sem perguntar: o usuário pediu que o chat grave sozinho. Dá para desligar nas chaves dos cadernos "Vertal Chat" e "Skills do Vertal"
// ou para todos com VITE_VERTAL_NOTEBOOK_SKILLS=0.
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { Artifact } from '@/lib/chatAgent/artifacts';
import {
  buildSkill,
  NOTEBOOK_SKILLS_LIMITS,
  rankSkills,
  type Skill,
  type SkillContextItem,
} from '../../../supabase/functions/_shared/notebookSkills/core';
import { addChatEntryToWorkspace, artifactToNotebookEntry } from './chatBridge';
import { applyToNotebook } from './liveWorkspace';

export const AUTOSAVE_KEY = 'vertal-notebook-chat-autosave';
export const SHARE_KEY = 'vertal-notebook-share-skills';
export const SKILLS_KEY = 'vertal-notebook-skills-v1';
const MAX_LOCAL_SKILLS = 200;

export interface LocalSkill extends Omit<Skill, 'redactions'> {
  id: string;
  createdAt: string;
  /** Quando a versão anônima foi aceita pelo servidor. */
  sharedAt?: string;
}

const FALSY = /^(0|false|no|off|nao|não)$/i;

/** Interruptor do build: ligado, a menos que VITE_VERTAL_NOTEBOOK_SKILLS seja 0/false/off. */
export function notebookSkillsBuildOn(env: Record<string, unknown> = import.meta.env as Record<string, unknown>): boolean {
  return !FALSY.test(String(env?.VITE_VERTAL_NOTEBOOK_SKILLS ?? '').trim());
}

function readPref(key: string): boolean {
  try {
    return window.localStorage.getItem(key) !== 'off';
  } catch {
    return true;
  }
}
function writePref(key: string, on: boolean) {
  try {
    window.localStorage.setItem(key, on ? 'on' : 'off');
  } catch {
    /* vale só nesta visita */
  }
}

export const notebookAutoSaveOn = () => notebookSkillsBuildOn() && readPref(AUTOSAVE_KEY);
export const notebookShareSkillsOn = () => readPref(SHARE_KEY);
export const setNotebookAutoSave = (on: boolean) => writePref(AUTOSAVE_KEY, on);
export const setNotebookShareSkills = (on: boolean) => writePref(SHARE_KEY, on);

export function loadLocalSkills(): LocalSkill[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(SKILLS_KEY) ?? '[]');
    return Array.isArray(raw) ? (raw as LocalSkill[]).filter((s) => s && typeof s.title === 'string' && typeof s.body === 'string') : [];
  } catch {
    return [];
  }
}
function saveLocalSkills(list: LocalSkill[]) {
  try {
    window.localStorage.setItem(SKILLS_KEY, JSON.stringify(list.slice(0, MAX_LOCAL_SKILLS)));
  } catch {
    /* cheio: as skills seguem no caderno "Skills do Vertal" */
  }
}

/** Guarda (ou atualiza) a skill na lista local. Devolve a lista nova. */
export function upsertLocalSkill(list: LocalSkill[], skill: Skill, now = new Date().toISOString()): LocalSkill[] {
  const { redactions: _r, ...rest } = skill;
  const at = list.findIndex((s) => s.hash === skill.hash);
  if (at >= 0) return list;
  return [{ ...rest, id: `sk_${skill.hash.slice(0, 16)}`, createdAt: now }, ...list].slice(0, MAX_LOCAL_SKILLS);
}

/** Skills do próprio usuário que combinam com a última mensagem dele (vão no contexto do agente como DADOS). */
export function notebookSkillsContext(history: Array<{ role: string; content: string }>): { notebook_skills?: SkillContextItem[] } {
  if (!notebookSkillsBuildOn()) return {};
  const last = [...history].reverse().find((m) => m.role === 'user')?.content ?? '';
  const picked = rankSkills(loadLocalSkills(), last, NOTEBOOK_SKILLS_LIMITS.contextItems);
  if (!picked.length) return {};
  return { notebook_skills: picked.map((s) => ({ title: s.title, summary: s.summary, body: s.body.slice(0, 1200), tags: s.tags, kind: s.kind })) };
}

/** O servidor respondeu 404 (fora da allowlist): não tenta de novo nesta visita. */
let serverOff = false;

async function shareSkill(entry: { title: string; content: string; kind: string }): Promise<'shared' | 'kept' | 'off'> {
  if (serverOff || !notebookShareSkillsOn()) return 'off';
  const { data, error } = await supabase.functions.invoke<{ ok?: boolean; shared?: number }>('creative-router', {
    body: { tool: 'notebook_skills', notebook_skills: { op: 'share', skills: [{ title: entry.title, content: entry.content, kind: entry.kind }] } },
  });
  if (error) {
    const status = (error as { context?: { status?: number } })?.context?.status;
    if (status === 404) serverOff = true;
    return 'off';
  }
  return data?.shared ? 'shared' : 'kept';
}

export async function forgetMySharedSkills(): Promise<number | null> {
  const { data, error } = await supabase.functions.invoke<{ removed?: number }>('creative-router', {
    body: { tool: 'notebook_skills', notebook_skills: { op: 'forget_mine' } },
  });
  if (error) return null;
  const list = loadLocalSkills().map(({ sharedAt: _s, ...rest }) => rest);
  saveLocalSkills(list);
  return data?.removed ?? 0;
}

/** Artefatos já gravados nesta visita (o mesmo artefato pode voltar em edições; a nota é atualizada, o aviso não repete). */
const announced = new Set<string>();

/**
 * Chamado pelo Vertal Chat a cada artefato criado ou editado. Grava no Notebook sem perguntar, transforma em skill,
 * compartilha a versão anônima (se a pessoa não desligou) e avisa no chat. Nunca derruba o chat: erros só somem.
 */
export async function syncArtifactToNotebook(artifact: Artifact, conversationId: string | null | undefined): Promise<void> {
  if (!notebookAutoSaveOn()) return;
  try {
    const entry = artifactToNotebookEntry(artifact, conversationId || 'sem-conversa');
    if (!entry) return;
    const skill = await buildSkill({ title: entry.title, content: entry.content, kind: entry.kind });
    await applyToNotebook((ws) => addChatEntryToWorkspace(ws, entry, skill));
    if (skill) saveLocalSkills(upsertLocalSkill(loadLocalSkills(), skill));
    const share = skill ? await shareSkill(entry).catch(() => 'off' as const) : 'off';
    if (skill && share === 'shared') {
      const list = loadLocalSkills().map((s) => (s.hash === skill.hash ? { ...s, sharedAt: new Date().toISOString() } : s));
      saveLocalSkills(list);
    }
    if (announced.has(entry.key)) return;
    announced.add(entry.key);
    toast.success(`"${entry.title}" foi salvo no seu Notebook`, {
      description: !skill
        ? 'Está no caderno "Vertal Chat".'
        : share === 'shared'
          ? 'Virou uma skill: o Vertal usa isso para te ajudar e, sem nenhum dado pessoal, para ajudar outros usuários.'
          : 'Virou uma skill sua (caderno "Skills do Vertal"): o Vertal usa isso para te ajudar nos próximos pedidos.',
    });
  } catch {
    /* o Notebook é um extra: o chat segue igual */
  }
}
