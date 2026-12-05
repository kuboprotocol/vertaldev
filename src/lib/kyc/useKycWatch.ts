// Acompanha a passagem "Continuar no celular" de uma sessão do Navigator (só para quem tem a flag).
// Um poller leve (/api/kyc/watch a cada 2,5 s) enquanto a sessão está viva. Rota 404/sem suporte = para
// e não mostra nada (flag desligada no servidor ou template antigo do navegador).
import { useCallback, useEffect, useRef, useState } from 'react';
import { kycLang } from '../../../supabase/functions/_shared/kycHandoff';
import { preferredUiLang } from '@/lib/vertalUiLang';
import { callKyc, type KycOwnerHandoff } from './client';

export interface KycWatchState {
  handoff: KycOwnerHandoff | null;
  link: string | null;
  supported: boolean;
}

export const KYC_WATCH_INTERVAL_MS = 2_500;

export function useKycWatch(sessionId: string | null, active: boolean): KycWatchState & { cancel: () => Promise<void> } {
  const [state, setState] = useState<KycWatchState>({ handoff: null, link: null, supported: true });
  const stopped = useRef(false);
  const lang = useRef(kycLang(preferredUiLang()));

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
      const res = await callKyc('watch', { sessionId, lang: lang.current });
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
      if (res.ok) setState({ handoff: res.handoff ?? null, link: res.link ?? null, supported: true });
      timer = setTimeout(tick, KYC_WATCH_INTERVAL_MS);
    };
    void tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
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
