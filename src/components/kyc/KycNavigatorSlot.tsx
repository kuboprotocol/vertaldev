// Ponto de montagem do "Continuar no celular" no cartão ao vivo do Navigator.
// Flag desligada (VITE_VERTAL_KYC_HANDOFF / allowlist) → devolve null e não faz nenhuma chamada.
import { useEffect, useState } from 'react';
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

const LIVE = new Set(['waiting', 'opened', 'applied']);

/**
 * A tarefa do navegador parou (agente fora de running/waiting/paused) e a passagem ainda parece aberta:
 * o cartão mostra o fim ("a tarefa parou"), nunca um QR/contagem esperando (bug do teste real 05/12).
 */
export function closeWhenRunStopped<T extends { status: string; reason?: string | null; updatedAt?: number }>(h: T | null, active: boolean, stoppedAt: number): T | null {
  if (!h || active || !LIVE.has(h.status)) return h;
  return { ...h, status: 'cancelled', reason: 'run_stopped', updatedAt: Math.max(h.updatedAt ?? 0, stoppedAt) };
}

function KycNavigatorSlotInner({ sessionId, active }: { sessionId: string | null; active: boolean }) {
  const w = useKycWatch(sessionId, active);
  const [stoppedAt, setStoppedAt] = useState(() => Date.now());
  useEffect(() => {
    if (!active) setStoppedAt(Date.now());
  }, [active]);
  const handoff = closeWhenRunStopped(w.handoff, active, stoppedAt);
  if (!w.supported || !handoff || !showKycHandoff(handoff)) return null;
  return <KycHandoffCard handoff={handoff} link={active ? w.link : null} onCancel={w.cancel} />;
}
