// Vertal Chat · Arquivos — executor da ferramenta "files" do agente (list | search | read), pelo servidor.
// O resultado volta ao agente já cortado no orçamento (≤ 6000 caracteres por resultado).
import type { ChatFilesAction } from '../../../supabase/functions/_shared/chatFiles/prompt';
import { ChatFilesError, chatFilesOp } from './client';

export interface ChatFilesToolOutcome {
  result: { tool: string; ok: boolean; summary: string };
  needsFollowUp: true;
  error?: string;
}

const out = (ok: boolean, summary: string, error?: string): ChatFilesToolOutcome => ({
  result: { tool: 'files', ok, summary: summary.slice(0, 6_000) },
  needsFollowUp: true,
  ...(error ? { error } : {}),
});

export function chatFilesActionLabel(action: ChatFilesAction): string {
  if (action.op === 'search') return `Procurando nos seus arquivos: ${action.query.slice(0, 40)}`;
  if (action.op === 'read') return 'Lendo arquivo';
  return 'Consultando seus arquivos';
}

export async function runChatFilesAction(action: ChatFilesAction, ctx: { conversationId?: string | null } = {}): Promise<ChatFilesToolOutcome> {
  try {
    if (action.op === 'list') {
      const r = await chatFilesOp<{ summary?: string }>({
        op: 'list', limit: 30, ...(action.query ? { query: action.query } : {}),
        ...(action.scope === 'conversation' && ctx.conversationId ? { conversation_id: ctx.conversationId } : {}),
      });
      return out(true, r.summary ?? 'Sem arquivos.');
    }
    if (action.op === 'search') {
      const r = await chatFilesOp<{ ok?: boolean; summary?: string }>({ op: 'search', query: action.query, ...(action.file ? { file_id: action.file } : {}) });
      return out(Boolean(r.ok), r.summary ?? 'Nada encontrado.');
    }
    const r = await chatFilesOp<{ ok?: boolean; summary?: string }>({ op: 'read', file_id: action.file, part: action.part ?? 0 });
    return out(Boolean(r.ok), r.summary ?? 'Arquivo sem texto.');
  } catch (e) {
    if (e instanceof ChatFilesError && e.code === 'chat_files_disabled') return out(false, 'Os arquivos do chat não estão liberados para esta conta.');
    if (e instanceof ChatFilesError && e.code.startsWith('rate_limit_exceeded')) return out(false, 'Muitas consultas aos arquivos em pouco tempo. Aguarde um minuto.');
    return out(false, 'Não consegui consultar os arquivos agora. Diga isso ao usuário; não invente o conteúdo.');
  }
}
