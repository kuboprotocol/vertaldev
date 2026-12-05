/**
 * "KYC no celular" no navegador (Vertal Chat + Vibe Code + página do celular).
 *
 * VITE_VERTAL_KYC_HANDOFF=true liga; VITE_VERTAL_KYC_HANDOFF_USER_IDS escolhe quem vê o cartão (vazio = só a conta
 * do Laércio; "*" = todos, decisão dele). Desligado: o cartão não monta, a rota /k/:token nem é registrada e o
 * Navigator fica exatamente como antes. O servidor tem flag própria (VERTAL_KYC_HANDOFF_*, VERTAL_GPU_CONFIG):
 * sem ela, /api/kyc/* responde 404 e o cartão some sozinho.
 */
import { KYC_HANDOFF_OWNER_IDS } from '../../../supabase/functions/_shared/kycHandoff';

type Flags = Record<string, string | boolean | undefined>;
const ON = /^(1|true|yes|on|sim)$/i;

export function kycHandoffBuildEnabled(flags: Flags = import.meta.env as Flags): boolean {
  return ON.test(String(flags.VITE_VERTAL_KYC_HANDOFF ?? '').trim());
}

export function kycHandoffClientAllowed(userId: string | null | undefined, flags: Flags = import.meta.env as Flags): boolean {
  if (!kycHandoffBuildEnabled(flags) || !userId) return false;
  const raw = String(flags.VITE_VERTAL_KYC_HANDOFF_USER_IDS ?? '').trim();
  const ids = (raw || KYC_HANDOFF_OWNER_IDS.join(',')).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return ids.includes('*') || ids.includes(String(userId).toLowerCase());
}
