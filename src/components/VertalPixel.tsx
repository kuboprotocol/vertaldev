import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { hashedId, hidesConsentBanner, isCustomerAppPath, type VertalWindow } from '@/lib/vertalPixel';
import { exposeConsentGlobal, mountConsentBanner, onConsentGranted } from '@/lib/vertal-consent';

const PRIVACY_HREF = '/privacy';

/**
 * vertal.js (pixel do Vertal DePIN) no site e no builder do Vertal Dev.
 * Pergunta ao Worker (/api/vertal-pixel/config) se está ligado; desligado = nada carrega.
 * Mesmo snippet do docs/VERTAL-JS.md (vertal-ai-grid): o script só baixa no consent.grant().
 * PageView a cada troca de rota, exceto nos apps dos clientes (/app/*, /embed).
 * Usuário logado: só sha256("vertal-dev:<user id>").
 * Banner de cookies: o vertal.js só baixa depois de "Aceitar" (vertal_consent=granted, 12 meses renovados a cada
 * visita). "Recusar" vale só para esta sessão; sem resposta ou com GPC, nada carrega. Nunca nos apps dos clientes.
 */
export function VertalPixel() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const appId = useRef('');
  const started = useRef(false);
  const ready = useRef(false);
  const last = useRef('');
  const bannerOn = useRef(false);
  const uid = useRef<string | undefined>(undefined);
  uid.current = user?.id;

  useEffect(() => {
    if (started.current || isCustomerAppPath(pathname)) return;
    started.current = true;
    (async () => {
      const cfg = (await fetch('/api/vertal-pixel/config', { credentials: 'omit' })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)) as { on?: boolean; src?: string; appId?: string } | null;
      if (!cfg?.on || !cfg.src || !cfg.appId) return;
      exposeConsentGlobal(PRIVACY_HREF);
      bannerOn.current = true;
      if (!hidesConsentBanner(window.location.pathname)) mountConsentBanner({ privacyHref: PRIVACY_HREF });
      onConsentGranted(() => void start(cfg as { src: string; appId: string }));
    })();
    const start = async (cfg: { src: string; appId: string }) => {
      if (ready.current) return;
      const src = cfg.src;
      const w = window as VertalWindow;
      if (!w.Vertal) {
        const q: unknown[] = [];
        let loaded = false;
        const stub =
          (p: string) =>
          (...a: unknown[]) =>
            new Promise((res, rej) => q.push([p, a, res, rej]));
        w.Vertal = {
          q,
          init: stub('init'),
          track: stub('track'),
          trackCustom: stub('trackCustom'),
          identify: stub('identify'),
          consent: {
            grant: () => {
              const p = stub('consent.grant')() as Promise<void>;
              if (!loaded) {
                loaded = true;
                const s = document.createElement('script');
                s.async = true;
                s.src = src;
                document.head.appendChild(s);
              }
              return p;
            },
          },
        } as unknown as NonNullable<VertalWindow['Vertal']>;
      }
      const V = w.Vertal!;
      appId.current = cfg.appId;
      w.__vertalPixelOn = true;
      void V.init({ appId: cfg.appId, version: 'v1', pixel: true });
      void V.consent.grant();
      if (uid.current) {
        const h = await hashedId(cfg.appId, uid.current);
        if (h) V.identify(h);
      }
      ready.current = true;
      last.current = window.location.pathname;
      if (!isCustomerAppPath(last.current)) void V.track('PageView');
    };
  }, [pathname]);

  // Banner nunca aparece dentro dos apps dos clientes nem no Dona Maria Pix;
  // volta (se ainda faltar a escolha) ao sair dessas telas.
  useEffect(() => {
    if (hidesConsentBanner(pathname)) document.getElementById('vertal-consent')?.remove();
    else if (bannerOn.current) mountConsentBanner({ privacyHref: PRIVACY_HREF });
  }, [pathname]);

  // Id do usuário logado: só o hash.
  useEffect(() => {
    const w = window as VertalWindow;
    if (!ready.current || !w.Vertal || !appId.current) return;
    if (!user?.id) {
      w.Vertal.identify(null);
      return;
    }
    void hashedId(appId.current, user.id).then((h) => h && w.Vertal?.identify(h));
  }, [user?.id]);

  useEffect(() => {
    if (!ready.current || isCustomerAppPath(pathname) || last.current === pathname) return;
    last.current = pathname;
    void (window as VertalWindow).Vertal?.track('PageView');
  }, [pathname]);

  return null;
}
