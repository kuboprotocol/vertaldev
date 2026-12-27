// BG_TASKS · partes puras da tela (tipos, textos, qual tarefa mostrar). Sem rede: roda no Vitest.

export type BgSurface = 'chat' | 'vibe';
export type BgStatus = 'running' | 'waiting_job' | 'needs_device' | 'done' | 'failed' | 'stopped';

export interface BgRun {
  id: string;
  surface: BgSurface;
  conversation_id: string;
  status: BgStatus;
  title: string;
  steps: number;
  last_label: string;
  progress: string[];
  pending: Array<Record<string, unknown>>;
  reason: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
  seen_at: string | null;
}

export const BG_ACTIVE: readonly BgStatus[] = ['running', 'waiting_job', 'needs_device'];
export const isActive = (r: Pick<BgRun, 'status'> | null | undefined): boolean => !!r && BG_ACTIVE.includes(r.status);

/** Linha que fica na conversa quando o pedido passa para o servidor. */
export function handoffLine(lang: 'pt' | 'en' | 'es'): string {
  if (lang === 'en') return "_I'm still working on this on the server. I'll let you know when it's done._";
  if (lang === 'es') return '_Sigo trabajando en esto en el servidor. Te aviso cuando termine._';
  return '_Continuo trabalhando nisso no servidor. Aviso quando terminar._';
}

/** Texto do cartão da tarefa para quem volta. */
export function bgBannerText(run: Pick<BgRun, 'status' | 'last_label' | 'steps' | 'surface'>): string {
  const where = run.surface === 'vibe' ? 'O Vibe Code' : 'O Vertal Chat';
  if (run.status === 'needs_device') return `${where} precisa de você para continuar${run.last_label ? `: ${run.last_label.replace(/^Esperando você: /, '')}` : ''}.`;
  const steps = run.steps > 0 ? ` (${run.steps} passo${run.steps === 1 ? '' : 's'})` : '';
  return `${where} continua trabalhando nisso no servidor${steps}${run.last_label ? `: ${run.last_label}` : ''}.`;
}

/** Qual tarefa mostrar: a ativa, senão a última que terminou e a pessoa ainda não viu. */
export function pickRun(runs: BgRun[]): BgRun | null {
  return runs.find((r) => isActive(r)) ?? runs.find((r) => !r.seen_at && (r.status === 'done' || r.status === 'failed')) ?? null;
}
