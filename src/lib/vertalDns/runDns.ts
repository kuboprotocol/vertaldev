// Ferramenta dns do Vertal Chat, executada no navegador (fica fora de runAction.ts: lá entra só o "case").
// Leitura e mudança simples executam direto; mudança arriscada volta com o resumo do Vertal.app e SÓ é
// aplicada depois do clique do cliente em aprovar no cartão (o "sim"). O modelo nunca confirma: o selo da
// confirmação não passa por ele, e o confirmationToken que ele mandar é descartado no servidor.
import { callDnsTool, confirmDnsTool } from './client';
import { DNS_KEY_SECRET, formatDnsResultForModel, type DnsCall, type DnsToolName } from '../../../supabase/functions/_shared/vertalDns/core';

export interface DnsApprovalRequest {
  method: string;
  url: string;
  host: string;
  reason: string;
  secrets: string[];
  hasBody: boolean;
}

export interface DnsActionOutcome {
  panel?: 'secrets';
  error?: string;
  result: { tool: string; ok: boolean; summary: string };
  needsFollowUp: true;
}

const out = (ok: boolean, summary: string, error?: string): DnsActionOutcome => ({
  result: { tool: 'dns', ok, summary },
  needsFollowUp: true,
  ...(error ? { error } : {}),
});

export async function runDns(
  action: { tool: 'dns'; name: DnsToolName; args: Record<string, unknown> },
  ctx: { approveApi: (request: DnsApprovalRequest) => Promise<boolean> },
): Promise<DnsActionOutcome> {
  const call: DnsCall = { name: action.name, args: action.args };
  const domain = String(action.args.domain ?? '');
  const fail = (message: string) => out(false, formatDnsResultForModel(call, { status: 'error', code: 'dns_unavailable', message, httpStatus: 0 }), message);
  const first = await callDnsTool(action.name, action.args);
  if (first.status === 'error') return first.code === 'missing_secrets' ? { ...fail(first.message), panel: 'secrets' } : fail(first.message);
  if (first.status === 'ok' || first.status === 'applied') return out(true, formatDnsResultForModel(call, { status: 'ok', data: first.data }));
  if (first.status !== 'confirmation_required') return fail('O DNS da Vertal respondeu num formato inesperado.');
  const approved = await ctx.approveApi({
    method: 'DNS', url: domain, host: 'DNS da Vertal',
    reason: `${first.summary} Confirma esta mudança?`,
    secrets: [DNS_KEY_SECRET], hasBody: true,
  });
  if (!approved) return out(false, formatDnsResultForModel(call, { status: 'declined' }), 'Mudança de DNS não confirmada. Nada foi alterado.');
  const done = await confirmDnsTool(first.pending);
  if (done.status === 'error') return fail(done.message);
  if (done.status !== 'applied' && done.status !== 'ok') return out(false, formatDnsResultForModel(call, { status: 'declined' }), 'Nada foi alterado.');
  return out(true, formatDnsResultForModel(call, { status: 'applied', data: done.data }));
}
