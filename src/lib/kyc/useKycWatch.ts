// Acompanha a passagem "Continuar no celular" de uma sessão do Navigator (só para quem tem a flag).
// Um poller leve (/api/kyc/watch a cada 2,5 s) enquanto a sessão está viva. Rota 404/sem suporte = para
// e não mostra nada (flag desligada no servidor ou template antigo do navegador).
// Idioma: o da conversa (chatLang.ts), não o do navegador; o servidor grava com a passagem.
import { useCallback, useEffect, useRef, useState } from 'react';
import { callKyc, type KycOwnerHandoff } from './client';
import { kycHandoffLang, noteKycSessionLang } from './chatLang';

export interface KycWatchState {
  handoff: KycOwnerHandoff | null;
  link: string | null;
  supported: boolean;
}

export const KYC_WATCH_INTERVAL_MS = 2_500;

export function useKycWatch(sessionId: string | null, active: boolean): KycWatchState & { cancel: () => Promise<void> } {
  const [state, setState] = useState<KycWatchState>({ handoff: null, link: null, supported: true });
  const stopped = useRef(false);

  useEffect(() => {
    stopped.current = false;
    setState({ handoff: null, link: null, supported: true });
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId || !active) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let alive = true;
    const tick = async () => {
      if (!alive || stopped.current) return;
      const res = await callKyc('watch', { sessionId, lang: kycHandoffLang() });
      if (!alive) return;
      if (!res.ok && (res.error === 'not_found' || res.error === 'unauthorized')) {
        stopped.current = true;
        setState({ handoff: null, link: null, supported: false });
        return;
      }
      if (res.ok && res.supported === false) {
        // Template antigo do navegador ou sessão encerrada: nada a mostrar nesta sessão.
        stopped.current = true;
        setState({ handoff: null, link: null, supported: false });
        return;
      }
      if (res.ok) {
        noteKycSessionLang(sessionId, res.handoff?.lang);
        setState({ handoff: res.handoff ?? null, link: res.link ?? null, supported: true });
      }
      timer = setTimeout(tick, KYC_WATCH_INTERVAL_MS);
    };
    void tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [sessionId, active]);

  // A tarefa parou: uma última consulta (o servidor encerra a passagem órfã e o cartão mostra o fim).
  const wasActive = useRef(false);
  useEffect(() => {
    if (active) {
      wasActive.current = true;
      return;
    }
    if (!sessionId || !wasActive.current || stopped.current) return;
    wasActive.current = false;
    let alive = true;
    const t = setTimeout(() => {
      void callKyc('watch', { sessionId, lang: kycHandoffLang() }).then((res) => {
        if (alive && res.ok && res.supported !== false) setState({ handoff: res.handoff ?? null, link: null, supported: true });
      });
    }, 6_000); // depois da margem do servidor (o pedido do navd some só depois da resposta)
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [sessionId, active]);

  const cancel = useCallback(async () => {
    const id = state.handoff?.id;
    if (!id) return;
    const res = await callKyc('cancel', { handoffId: id });
    if (res.ok && res.handoff) setState((s) => ({ ...s, handoff: res.handoff ?? s.handoff, link: null }));
  }, [state.handoff?.id]);

  return { ...state, cancel };
}
