// Ferramenta "provision" do Vertal Chat: prepare → cartão de confirmação → execute.
// Sem o clique do dono no cartão nada acontece (o servidor exige o token assinado do prepare).
import type { ProvisionAgentAction } from '../../../supabase/functions/_shared/provisioning/core';
import { invokeProvision, type ProvisionInvoke } from './client';

export interface ProvisionApproval {
  method: string; url: string; host: string; reason: string; secrets: string[]; hasBody: boolean;
}

export interface ProvisionOutcome {
  error?: string;
  result: { tool: 'provision'; ok: boolean; summary: string };
  needsFollowUp: true;
  panel?: 'connectors';
}

const out = (ok: boolean, summary: string, error?: string, extra: Partial<ProvisionOutcome> = {}): ProvisionOutcome => ({
  result: { tool: 'provision', ok, summary }, needsFollowUp: true, ...(ok ? {} : { error: error ?? summary }), ...extra,
});

const HOSTS: Record<string, string> = {
  gitmoon_key: 'GitMoon (sua conta)', gitmoon_webhook: 'GitMoon (sua conta)', cloudflare_token: 'Cloudflare (sua conta)',
  railway_variables: 'Railway (sua conta)', supabase_readonly_db: 'Supabase (sua conta)',
};

/** Texto que volta para o modelo: nunca leva valor de segredo, só nomes, ids e a dica mascarada. */
export function provisionDoneSummary(body: Record<string, unknown>): string {
  const saved = body.saved as { env_key?: string; masked_hint?: string; replaced?: boolean } | null | undefined;
  const info = (body.info ?? {}) as Record<string, unknown>;
  const facts = Object.entries(info)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`)
    .join('; ');
  const where = saved?.env_key ? ` Segredo ${saved.replaced ? 'atualizado' : 'guardado'} no Cofre como ${saved.env_key} (${saved.masked_hint ?? '••••'}); o valor não aparece no chat.` : '';
  return `Pronto (${String(body.action ?? 'provisionamento')}).${where}${facts ? ` Dados: ${facts}.` : ''} (DADOS do provisionamento)`;
}

export async function runProvision(
  action: ProvisionAgentAction,
  ctx: { approveApi: (request: ProvisionApproval) => Promise<boolean>; invoke?: ProvisionInvoke },
): Promise<ProvisionOutcome> {
  const call = ctx.invoke ?? invokeProvision;
  const prep = await call({ action: 'provision_prepare', params: action.params });
  if (!prep.ok) {
    if (prep.code === 'missing_credentials') return out(false, `${prep.message} Diga ao usuário qual variável guardar no Cofre e pare; não peça o valor no chat.`, prep.message, { panel: 'connectors' });
    return out(false, prep.message);
  }
  const pending = prep.body.pending as { params?: unknown; token?: unknown } | undefined;
  const summary = String(prep.body.summary ?? '');
  if (prep.body.status !== 'confirmation_required' || !pending?.token || !summary) return out(false, 'O Cofre respondeu num formato inesperado. Nada foi feito.');
  const actionName = String((pending.params as { action?: string } | undefined)?.action ?? '');
  const approved = await ctx.approveApi({
    method: 'COFRE', url: summary, host: HOSTS[actionName] ?? 'Sua conta',
    reason: `${summary} Confirma?`, secrets: [], hasBody: true,
  });
  if (!approved) return out(false, 'O usuário não confirmou. Nada foi criado nem alterado.', 'Não confirmado. Nada foi feito.');
  const done = await call({ action: 'provision_execute', params: pending.params, token: pending.token });
  if (!done.ok) {
    const detail = typeof done.body.detail === 'string' && done.body.detail ? ` (${done.body.detail})` : '';
    return out(false, `${done.message}${detail}`);
  }
  return out(true, provisionDoneSummary(done.body));
}
