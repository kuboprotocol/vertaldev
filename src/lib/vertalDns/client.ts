// Cliente da ferramenta dns do Vertal Chat (creative-router, tool "dns").
// A chave vt_ do Vertal.app fica no Cofre e é usada só no servidor; aqui passam só o pedido, o resumo
// e o selo da confirmação (cifrado no servidor — o navegador não lê o token do Vertal.app).
import { supabase } from '@/integrations/supabase/client';
import { functionErrorCode } from '@/lib/functionError';
import { DNS_KEY_SECRET } from '../../../supabase/functions/_shared/vertalDns/core';

export type DnsClientResult =
  | { status: 'ok' | 'applied'; data: unknown }
  | { status: 'confirmation_required'; summary: string; pending: string }
  | { status: 'declined' }
  | { status: 'error'; code: string; message: string; missing?: string[] };

const MESSAGES: Record<string, string> = {
  dns_tools_off: 'O DNS pelo chat ainda não está liberado para a sua conta.',
  missing_secrets: `Falta salvar no Cofre a chave do Vertal.app (${DNS_KEY_SECRET}).`,
  confirmation_expired: 'Essa confirmação venceu. Peça de novo que eu preparo a mudança.',
  confirmation_mismatch: 'A mudança não bateu com a confirmação. Nada foi alterado.',
  invalid_input: 'O pedido de DNS saiu em um formato inválido.',
  dns_unavailable: 'O DNS da Vertal está indisponível agora.',
};

async function invoke(dns: Record<string, unknown>): Promise<DnsClientResult> {
  const { data, error } = await supabase.functions.invoke('creative-router', { body: { tool: 'dns', dns } });
  if (error) {
    const code = (await functionErrorCode(error)) ?? 'dns_unavailable';
    if (code.startsWith('rate_limit')) return { status: 'error', code: 'rate_limited', message: 'Muitos pedidos de DNS em pouco tempo. Aguarde um minuto.' };
    return { status: 'error', code, message: MESSAGES[code] ?? MESSAGES.dns_unavailable, ...(code === 'missing_secrets' ? { missing: [DNS_KEY_SECRET] } : {}) };
  }
  const d = (data ?? {}) as Record<string, unknown>;
  if (d.status === 'confirmation_required' && typeof d.summary === 'string' && typeof d.pending === 'string') {
    return { status: 'confirmation_required', summary: d.summary, pending: d.pending };
  }
  if (d.status === 'ok' || d.status === 'applied') return { status: d.status, data: d.data };
  if (d.status === 'declined') return { status: 'declined' };
  return { status: 'error', code: typeof d.code === 'string' ? d.code : 'dns_unavailable', message: typeof d.message === 'string' ? d.message : MESSAGES.dns_unavailable };
}

export const callDnsTool = (name: string, args: Record<string, unknown>) => invoke({ op: 'call', name, args });
/** Só depois do clique do cliente no cartão de confirmação. */
export const confirmDnsTool = (pending: string) => invoke({ op: 'confirm', pending, approved: true });
