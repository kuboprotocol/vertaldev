// Linha de public.agent_jobs e reembolso dos agentes do hub /agents.
//
// Módulo puro (sem APIs do Deno): `_shared/agentRuntime.ts` usa este código e o Vitest testa exatamente
// o que roda em produção.
//
// Por que existe (2026-12-07): o hub /agents inteiro respondia 500 "job_create_failed" porque o runtime
// inseria a coluna `correlation_id`, que não existe em agent_jobs (o insert falhava antes de qualquer agente
// rodar). E o reembolso em caso de falha inseria em credit_transactions com balance_after = null (coluna
// NOT NULL) e sem devolver o saldo em subscriptions — ou seja, nunca devolvia nada.

/** Colunas reais de public.agent_jobs em produção (verificado 2026-12-07). */
export const AGENT_JOB_COLUMNS = [
  "id", "user_id", "agent_slug", "status", "input", "output", "error_message", "credits_charged",
  "duration_ms", "request_id", "created_at", "updated_at", "completed_at", "idempotency_key", "result",
] as const;

export type AgentJobInsert = {
  user_id: string;
  agent_slug: string;
  status: "queued";
  input: Record<string, unknown>;
  request_id: string;
};

/**
 * Linha inicial do job. Só colunas que existem em agent_jobs — o correlation id do pedido vai para a trilha de
 * auditoria (metadata), não para a tabela.
 */
export function buildAgentJobInsert(p: {
  userId: string;
  agentSlug: string;
  input: Record<string, unknown>;
  requestId: string;
}): AgentJobInsert {
  return {
    user_id: p.userId,
    agent_slug: p.agentSlug,
    status: "queued",
    input: p.input,
    request_id: p.requestId,
  };
}

type RpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
};

/** Chave de idempotência do reembolso de um job (um job nunca é reembolsado duas vezes). */
export function agentRefundKey(jobId: string): string {
  return `refund:agent-${jobId}`;
}

/**
 * Devolve os créditos de um job que falhou, pelo mesmo RPC atômico dos outros reembolsos
 * (execute_atomic_credit_topup: soma no saldo + linha no ledger, idempotente).
 * `charged` = o que a dedução realmente debitou (0 = nada a devolver). Nunca lança.
 */
export async function refundAgentJob(
  admin: RpcClient,
  p: { userId: string; agentSlug: string; jobId: string; charged: number; error?: string },
): Promise<{ refunded: boolean; amount: number; error?: string }> {
  const amount = Math.max(0, Math.floor(Number(p.charged) || 0));
  if (amount <= 0) return { refunded: true, amount: 0 };
  try {
    const { error } = await admin.rpc("execute_atomic_credit_topup", {
      _user_id: p.userId,
      _amount: amount,
      _reason: `refund:${p.agentSlug}`,
      _category: "agent_refund",
      _metadata: { job_id: p.jobId, agent_slug: p.agentSlug, error: (p.error ?? "").slice(0, 300) },
      _idempotency_key: agentRefundKey(p.jobId),
    });
    if (error) return { refunded: false, amount, error: error.message ?? "refund_failed" };
    return { refunded: true, amount };
  } catch (e) {
    return { refunded: false, amount, error: e instanceof Error ? e.message : "refund_failed" };
  }
}

/** Quanto a dedução realmente cobrou: admins passam sem débito (o RPC devolve charged:false ou nada). */
export function chargedFromDebit(debit: unknown, creditCost: number): number {
  const d = debit as { success?: boolean; replayed?: boolean; charged?: boolean } | null;
  if (!d || d.success === false || d.charged === false) return 0;
  return Math.max(0, Math.floor(Number(creditCost) || 0));
}
