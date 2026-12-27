// BG_TASKS · acompanha a tarefa da conversa aberta (a que seguiu no servidor quando a pessoa saiu).
// Consulta ao abrir a conversa, ao voltar para a tela e a cada 5 s enquanto a tarefa está ativa.
import { useCallback, useEffect, useRef, useState } from 'react';
import { bgRunsFor, bgSeen, bgTasksEnabled } from './client';
import { isActive, pickRun, type BgRun, type BgSurface } from './view';
export { pickRun } from './view';

export const BG_POLL_MS = 5_000;

export function useBgRun(conversationId: string | null, surface: BgSurface, opts: { onFinished?: (run: BgRun) => void } = {}) {
  const [enabled, setEnabled] = useState(false);
  const [run, setRun] = useState<BgRun | null>(null);
  const onFinishedRef = useRef(opts.onFinished);
  onFinishedRef.current = opts.onFinished;
  const lastActiveRef = useRef<string | null>(null);
  const convRef = useRef(conversationId);
  convRef.current = conversationId;

  useEffect(() => {
    let alive = true;
    void bgTasksEnabled().then((on) => { if (alive) setEnabled(on); });
    return () => { alive = false; };
  }, []);

  const refresh = useCallback(async () => {
    const id = convRef.current;
    if (!enabled || !id) { setRun(null); return; }
    const { runs } = await bgRunsFor(id, surface);
    if (convRef.current !== id) return;
    const picked = pickRun(runs);
    // Terminou enquanto a tela olhava (ou ao voltar): avisa uma vez e marca como vista.
    if (picked && !isActive(picked) && !picked.seen_at) {
      lastActiveRef.current = null;
      onFinishedRef.current?.(picked);
      void bgSeen(picked.id);
      setRun(null);
      return;
    }
    if (picked && isActive(picked)) lastActiveRef.current = picked.id;
    setRun(picked);
  }, [enabled, surface]);

  useEffect(() => {
    void refresh();
  }, [refresh, conversationId]);

  // Enquanto há tarefa ativa: consulta a cada 5 s (só com a tela visível).
  useEffect(() => {
    if (!run || !isActive(run)) return;
    const t = setInterval(() => { if (typeof document === 'undefined' || document.visibilityState === 'visible') void refresh(); }, BG_POLL_MS);
    return () => clearInterval(t);
  }, [run, refresh]);

  // Voltou para a tela: confere na hora.
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [enabled, refresh]);

  return { enabled, run, refresh, setRun };
}
