// LONG_RUN (2026-12-20): numa tarefa de até 2000 passos a lista de passos na tela não pode crescer sem fim.
// Guardamos só os últimos VISIBLE_STEPS e contamos os que saíram (stepsHidden). Os índices dos passos continuam
// absolutos: a posição real na lista é índice − stepsHidden. Só sai do começo passo já terminado.

export const VISIBLE_STEPS = 30;

export interface StepLike {
  label: string;
  state: 'running' | 'done' | 'error';
}

export interface StepsView<S extends StepLike> {
  steps: S[];
  stepsHidden: number;
}

/** Acrescenta um passo e encurta pelo começo (só passos terminados). */
export function appendStep<S extends StepLike>(view: StepsView<S>, step: S, max = VISIBLE_STEPS): StepsView<S> {
  const steps = [...view.steps, step];
  let hidden = view.stepsHidden;
  while (steps.length > max && steps[0].state !== 'running') {
    steps.shift();
    hidden++;
  }
  return { steps, stepsHidden: hidden };
}

/** Muda um passo pelo índice absoluto (some sem erro se o passo já saiu da tela). */
export function updateStep<S extends StepLike>(view: StepsView<S>, index: number, fn: (s: S) => S): StepsView<S> {
  const at = index - view.stepsHidden;
  if (at < 0 || at >= view.steps.length) return view;
  return { steps: view.steps.map((s, i) => (i === at ? fn(s) : s)), stepsHidden: view.stepsHidden };
}

/** Linha de contador acima da lista ("+120 passos anteriores · 150 no total"). */
export function hiddenStepsLine(hidden: number, total: number, lang: 'pt' | 'en' | 'es' = 'pt'): string {
  if (lang === 'en') return `+${hidden} earlier steps · ${total} in total`;
  if (lang === 'es') return `+${hidden} pasos anteriores · ${total} en total`;
  return `+${hidden} passos anteriores · ${total} no total`;
}
