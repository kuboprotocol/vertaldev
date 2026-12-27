// BG_TASKS: cartão da tarefa que seguiu no servidor (Vertal Chat e Vibe Code). Fica fora dos arquivos do motor:
// lá entra só a linha que renderiza este cartão.
import { bgBannerText, isActive, type BgRun } from '@/lib/bgTasks/client';

const T = {
  stop: 'Parar',
  continueHere: 'Continuar aqui',
} as const;

export function BgRunBanner(props: {
  run: BgRun | null;
  /** Some enquanto o próprio aparelho está trabalhando (evita dois cartões). */
  hidden?: boolean;
  onStop: (run: BgRun) => void;
  /** Só no chat: a tarefa espera o aparelho (painel, aprovação, sessão vencida). */
  onContinue?: (run: BgRun) => void;
  continuing?: boolean;
}) {
  const { run } = props;
  if (!run || props.hidden || !isActive(run)) return null;
  const waiting = run.status === 'needs_device';
  return (
    <div role="status" aria-live="polite" className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm">
      {!waiting && <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-primary" aria-hidden />}
      <span className="flex-1">{bgBannerText(run)}</span>
      {waiting && props.onContinue && (
        <button type="button" disabled={props.continuing} className="rounded-lg bg-primary px-3 py-1 text-primary-foreground disabled:opacity-60" onClick={() => props.onContinue?.(run)}>
          {T.continueHere}
        </button>
      )}
      <button type="button" className="rounded-lg px-2 py-1 text-muted-foreground hover:text-foreground" onClick={() => props.onStop(run)}>{T.stop}</button>
    </div>
  );
}
