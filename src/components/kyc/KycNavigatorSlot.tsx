// Ponto de montagem do "Continuar no celular" no cartão ao vivo do Navigator.
// Flag desligada (VITE_VERTAL_KYC_HANDOFF / allowlist) → devolve null e não faz nenhuma chamada.
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { kycHandoffClientAllowed } from '@/lib/kyc/flags';
import { useKycWatch } from '@/lib/kyc/useKycWatch';
import { KycHandoffCard } from './KycHandoffCard';

interface Props {
  sessionId: string | null;
  agentStatus: string;
  /** Tarefa do navegador que este cartão mostra (id local). Uma passagem que terminou antes dela não volta. */
  taskId?: string | null;
}

const ACTIVE = new Set(['running', 'waiting', 'paused']);
const ENDED = new Set(['done', 'cancelled', 'expired', 'failed']);
/** Um fim de passagem fica visível por pouco tempo (o recibo da tarefa continua contando o resto). */
export const KYC_ENDED_VISIBLE_MS = 3 * 60_000;

export function showKycHandoff(h: { status: string; updatedAt?: number } | null, now = Date.now()): boolean {
  if (!h) return false;
  return !ENDED.has(h.status) || now - (h.updatedAt ?? 0) < KYC_ENDED_VISIBLE_MS;
}

export function KycNavigatorSlot({ sessionId, agentStatus, taskId }: Props) {
  const { user } = useAuth();
  if (!kycHandoffClientAllowed(user?.id)) return null;
  return <KycNavigatorSlotInner sessionId={sessionId} active={ACTIVE.has(agentStatus)} taskId={taskId ?? null} />;
}

/**
 * Bug do teste 06/12: o cartão "Cancelado" de uma tarefa antiga voltava no cartão ao vivo das tarefas
 * seguintes da mesma sessão (o /api/kyc/watch devolve a última passagem da sessão). Regra: uma passagem
 * que já terminou só aparece se ESTA tarefa a viu aberta (esperando/aberta/aplicada). Assim o fim aparece
 * uma vez, na tarefa (no turno) em que aconteceu, e nunca é anexado a respostas seguintes.
 */
export function handoffForTask<T extends { id: string; status: string }>(h: T | null, seenOpen: ReadonlySet<string>): T | null {
  if (!h) return null;
  if (ENDED.has(h.status) && !seenOpen.has(h.id)) return null;
  return h;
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

function KycNavigatorSlotInner({ sessionId, active, taskId }: { sessionId: string | null; active: boolean; taskId: string | null }) {
  const w = useKycWatch(sessionId, active);
  // Passagens vistas abertas por ESTA tarefa (zera quando começa outra tarefa ou outra sessão).
  const seen = useRef<{ key: string; ids: Set<string> }>({ key: '', ids: new Set() });
  const key = `${sessionId ?? ''}|${taskId ?? ''}`;
  if (seen.current.key !== key) seen.current = { key, ids: new Set() };
  if (w.handoff && !ENDED.has(w.handoff.status)) seen.current.ids.add(w.handoff.id);
  const [stoppedAt, setStoppedAt] = useState(() => Date.now());
  useEffect(() => {
    if (!active) setStoppedAt(Date.now());
  }, [active]);
  const handoff = closeWhenRunStopped(handoffForTask(w.handoff, seen.current.ids), active, stoppedAt);
  if (!w.supported || !handoff || !showKycHandoff(handoff)) return null;
  return <KycHandoffCard handoff={handoff} link={active ? w.link : null} onCancel={w.cancel} />;
}
