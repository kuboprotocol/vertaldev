/**
 * Orquestrador (UNIVERSAL_INPUT): executa o plano dos agentes, passo a passo, com contexto compartilhado,
 * alternativa entre conectores (fallback) e progresso para a tela. Não conhece rede nem provedores: recebe os
 * executores prontos (executors.ts), o que deixa a lógica testável e independente da tecnologia.
 */
import type { Attachment, ExecutionPlan, Need, PlanStep, StepOutput, StepResult } from './types';

export type ConnectorErrorCode = 'insufficient_credits' | 'rate_limited' | 'invalid_input' | 'unavailable' | 'failed';

/** Erro de conector com código; a mensagem técnica fica só para a área administrativa. */
export class ConnectorError extends Error {
  constructor(public code: ConnectorErrorCode, public technical: string) {
    super(technical);
    this.name = 'ConnectorError';
  }
}

export interface ExecutorInput {
  step: PlanStep;
  /** Prompt já com o contexto compartilhado da campanha. */
  prompt: string;
  need?: Need;
  attachments: Attachment[];
  signal?: AbortSignal;
}

export type Executor = (input: ExecutorInput) => Promise<StepOutput>;

export interface RunOptions {
  executors: Record<string, Executor>;
  attachments?: Attachment[];
  /** Quantos passos independentes rodam ao mesmo tempo. */
  concurrency?: number;
  signal?: AbortSignal;
  onUpdate?: (results: StepResult[]) => void;
  now?: () => number;
}

/** Só estes erros justificam tentar outro conector; crédito, limite e pedido inválido não mudam trocando de conector. */
export function shouldFallback(code: ConnectorErrorCode): boolean {
  return code === 'unavailable' || code === 'failed';
}

function toConnectorError(e: unknown): ConnectorError {
  if (e instanceof ConnectorError) return e;
  const msg = e instanceof Error ? e.message : String(e);
  return new ConnectorError('failed', msg);
}

/** Texto do briefing que vira contexto comum dos outros agentes. */
export function sharedContextFrom(brief?: StepOutput): string {
  if (!brief?.text) return '';
  return brief.text.slice(0, 1500);
}

export function withContext(prompt: string, context: string): string {
  if (!context) return prompt;
  return `${prompt}\n\nContexto da campanha (siga o mesmo conceito, tom e direção visual):\n${context}`;
}

export async function runPlan(plan: ExecutionPlan, opts: RunOptions): Promise<StepResult[]> {
  const now = opts.now ?? (() => Date.now());
  const results: StepResult[] = plan.steps.map((s) => ({
    stepId: s.id,
    state: s.mode === 'open' ? 'ready_to_open' : 'waiting',
    attempts: [],
  }));
  const emit = () => opts.onUpdate?.(results.map((r) => ({ ...r, attempts: [...r.attempts] })));
  const byId = new Map(results.map((r) => [r.stepId, r]));
  const needOf = (s: PlanStep) => plan.interpretation.needs.find((n) => n.capability === s.capability);
  let stopAll: ConnectorError | null = null;
  emit();

  const runStep = async (step: PlanStep) => {
    const res = byId.get(step.id)!;
    if (opts.signal?.aborted) {
      res.state = 'skipped';
      return;
    }
    if (stopAll) {
      res.state = 'skipped';
      res.message = stopAll.code;
      return;
    }
    const context = step.dependsOn.map((d) => sharedContextFrom(byId.get(d)?.output)).filter(Boolean).join('\n');
    const prompt = withContext(step.prompt, context);
    res.state = 'running';
    emit();
    let last: ConnectorError | null = null;
    for (const connectorId of step.connectorIds) {
      const exec = opts.executors[connectorId];
      if (!exec) continue;
      const t0 = now();
      try {
        const output = await exec({ step, prompt, need: needOf(step), attachments: opts.attachments ?? [], signal: opts.signal });
        res.attempts.push({ connectorId, ok: true, ms: now() - t0 });
        res.state = 'done';
        res.output = output;
        res.connectorId = connectorId;
        emit();
        return;
      } catch (e) {
        const err = toConnectorError(e);
        // Só o código vai para o histórico (o cliente lê o próprio histórico); o detalhe técnico fica no console.
        res.attempts.push({ connectorId, ok: false, error: err.code, ms: now() - t0 });
        if (typeof console !== 'undefined') console.warn('[universal-input]', connectorId, err.technical);
        last = err;
        emit();
        if (!shouldFallback(err.code)) break;
      }
    }
    res.state = 'failed';
    res.message = last?.code ?? 'unavailable';
    // Sem crédito: não adianta (nem é justo) seguir cobrando os outros passos.
    if (last?.code === 'insufficient_credits') stopAll = last;
    emit();
  };

  const auto = plan.steps.filter((s) => s.mode === 'auto');
  const first = auto.filter((s) => s.dependsOn.length === 0);
  const later = auto.filter((s) => s.dependsOn.length > 0);
  await runPool(first, opts.concurrency ?? 2, runStep);
  await runPool(later, opts.concurrency ?? 2, runStep);
  emit();
  return results;
}

async function runPool<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const workers = Array.from({ length: Math.max(1, Math.min(size, queue.length)) }, async () => {
    while (queue.length) {
      const item = queue.shift()!;
      await fn(item);
    }
  });
  await Promise.all(workers);
}

export function summarizeRun(results: StepResult[]): { status: 'done' | 'partial' | 'failed'; creditsCharged: number } {
  const auto = results.filter((r) => r.state !== 'ready_to_open');
  const done = auto.filter((r) => r.state === 'done').length;
  const creditsCharged = results.reduce((n, r) => n + (r.output?.creditsCharged ?? 0), 0);
  if (auto.length === 0 || done === auto.length) return { status: 'done', creditsCharged };
  return { status: done === 0 ? 'failed' : 'partial', creditsCharged };
}
