// LONG_RUN (2026-12-20): tarefa longa cortada nesta conversa (a tela fechou ou a conexão caiu) → "Retomar tarefa".
// Fica fora do VertalChat.tsx (arquivo do motor): lá entra só a linha que renderiza este cartão.

function lang(): 'pt' | 'en' | 'es' {
  const l = typeof navigator !== 'undefined' ? String(navigator.language || 'pt').slice(0, 2).toLowerCase() : 'pt';
  return l === 'en' ? 'en' : l === 'es' ? 'es' : 'pt';
}

const TEXT = {
  body: {
    pt: (a: number, b: number) => `Uma tarefa longa parou no passo ${a} de ${b} (a tela fechou ou a conexão caiu).`,
    en: (a: number, b: number) => `A long task stopped at step ${a} of ${b} (the screen closed or the connection dropped).`,
    es: (a: number, b: number) => `Una tarea larga se detuvo en el paso ${a} de ${b} (se cerró la pantalla o se cayó la conexión).`,
  },
  resume: { pt: 'Retomar tarefa', en: 'Resume task', es: 'Retomar tarea' },
  dismiss: { pt: 'Descartar', en: 'Dismiss', es: 'Descartar' },
} as const;

export function LongRunResumeBanner(props: {
  info: { steps: number; maxSteps: number } | null;
  busy: boolean;
  onResume: () => void;
  onDismiss: () => void;
}) {
  if (!props.info || props.busy) return null;
  const L = lang();
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm">
      <span className="flex-1">{TEXT.body[L](props.info.steps, props.info.maxSteps)}</span>
      <button type="button" className="rounded-lg bg-primary px-3 py-1 text-primary-foreground" onClick={props.onResume}>{TEXT.resume[L]}</button>
      <button type="button" className="rounded-lg px-2 py-1 text-muted-foreground hover:text-foreground" onClick={props.onDismiss}>{TEXT.dismiss[L]}</button>
    </div>
  );
}
