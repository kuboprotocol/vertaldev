import { useCallback, useEffect, useRef, useState } from 'react';
import { emptyWorkspace, type Workspace } from '@/lib/notebook/model';
import { loadWorkspace, saveWorkspace } from '@/lib/notebook/storage';
import { registerLiveNotebook } from '@/lib/notebook/liveWorkspace';

export type UpdateWorkspace = (fn: (ws: Workspace) => Workspace) => void;

/** Estado do Vertal Notebook, carregado do navegador e salvo 400 ms depois de cada mudança. */
export function useNotebookWorkspace() {
  const [ws, setWs] = useState<Workspace>(emptyWorkspace);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(ws);
  const dirty = useRef(false);

  useEffect(() => {
    let alive = true;
    loadWorkspace().then((loaded) => {
      if (!alive) return;
      latest.current = loaded;
      setWs(loaded);
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const flush = useCallback(() => {
    if (!dirty.current) return;
    dirty.current = false;
    setSaving(true);
    saveWorkspace(latest.current).finally(() => setSaving(false));
  }, []);

  // Salva o que estiver pendente ao sair.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      flush();
    },
    [flush],
  );

  const update: UpdateWorkspace = useCallback(
    (fn) => {
      setWs((prev) => {
        const next = fn(prev);
        latest.current = next;
        return next;
      });
      dirty.current = true;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, 400);
    },
    [flush],
  );

  // O Vertal Chat grava aqui enquanto a tela está aberta (assim a tela não sobrescreve o que o chat salvou).
  // Antes de carregar, a mudança entra depois da carga.
  const pendingExternal = useRef<Array<(ws: Workspace) => Workspace>>([]);
  useEffect(() => {
    if (!ready) return registerLiveNotebook((fn) => pendingExternal.current.push(fn));
    if (pendingExternal.current.length) {
      const fns = pendingExternal.current.splice(0);
      update((w) => fns.reduce((acc, fn) => fn(acc), w));
    }
    return registerLiveNotebook(update);
  }, [ready, update]);

  return { ws, ready, saving, update };
}
