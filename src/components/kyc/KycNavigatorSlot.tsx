// Ponto de montagem do "Continuar no celular" no cartão ao vivo do Navigator.
// Flag desligada (VITE_VERTAL_KYC_HANDOFF / allowlist) → devolve null e não faz nenhuma chamada.
import { useAuth } from '@/hooks/useAuth';
import { kycHandoffClientAllowed } from '@/lib/kyc/flags';
import { useKycWatch } from '@/lib/kyc/useKycWatch';
import { KycHandoffCard } from './KycHandoffCard';

interface Props {
  sessionId: string | null;
  agentStatus: string;
}

const ACTIVE = new Set(['running', 'waiting', 'paused']);
const ENDED = new Set(['done', 'cancelled', 'expired', 'failed']);
/** Um fim de passagem fica visível por pouco tempo (o recibo da tarefa continua contando o resto). */
export const KYC_ENDED_VISIBLE_MS = 3 * 60_000;

export function showKycHandoff(h: { status: string; updatedAt?: number } | null, now = Date.now()): boolean {
  if (!h) return false;
  return !ENDED.has(h.status) || now - (h.updatedAt ?? 0) < KYC_ENDED_VISIBLE_MS;
}

export function KycNavigatorSlot({ sessionId, agentStatus }: Props) {
  const { user } = useAuth();
  if (!kycHandoffClientAllowed(user?.id)) return null;
  return <KycNavigatorSlotInner sessionId={sessionId} active={ACTIVE.has(agentStatus)} />;
}

function KycNavigatorSlotInner({ sessionId, active }: { sessionId: string | null; active: boolean }) {
  const w = useKycWatch(sessionId, active);
  if (!w.supported || !w.handoff || !showKycHandoff(w.handoff)) return null;
  return <KycHandoffCard handoff={w.handoff} link={w.link} onCancel={w.cancel} />;
}
