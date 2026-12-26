// Cliente das ações de provisionamento (edge function kubo-secrets, actions provision_*).
// O navegador só vê: texto do cartão, token assinado do cartão e, no fim, nome da variável + dica mascarada.
// O valor do segredo criado nunca chega aqui. Doc: docs/PROVISIONING-ACTIONS.md
import { supabase } from '@/integrations/supabase/client';
import { PROVISION_ERRORS } from '../../../supabase/functions/_shared/provisioning/core';

export type ProvisionCallResult =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; code: string; message: string; body: Record<string, unknown> };

export type ProvisionInvoke = (body: Record<string, unknown>) => Promise<ProvisionCallResult>;

export const invokeProvision: ProvisionInvoke = async (body) => {
  const { data, error } = await supabase.functions.invoke('kubo-secrets', { body });
  let d = (data ?? {}) as Record<string, unknown>;
  if (error) {
    const ctx = (error as { context?: unknown }).context;
    if (ctx && typeof (ctx as Response).json === 'function') d = ((await (ctx as Response).clone().json().catch(() => null)) ?? {}) as Record<string, unknown>;
  }
  if (!error && d.ok === true) return { ok: true, body: d };
  const code = typeof d.code === 'string' ? d.code : 'provider_error';
  const message = typeof d.message === 'string' ? d.message : PROVISION_ERRORS[code] ?? 'Não consegui falar com o Cofre agora.';
  return { ok: false, code, message, body: d };
};
