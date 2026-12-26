/**
 * Vertal Apps · moldura do app instalado (/apps/<id>/). O app roda num iframe isolado (sem allow-same-origin);
 * a moldura cuida de: manifesto + ícone + service worker próprios, botão/instruções de instalar por plataforma,
 * permissões (desligadas por padrão), notificações, atalhos, arquivos, compartilhar, atualização automática e offline.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  appBase,
  assetQuery,
  detectPlatform,
  DEFAULT_PERMISSIONS,
  getInstalled,
  iframeAllowFor,
  installMethodFor,
  normalizePermissions,
  permissionsFromCode,
  readAppData,
  removeInstalled,
  sandboxFor,
  shortcutFor,
  upsertInstalled,
  writeAppData,
  appColor,
  type AppPermissions,
  type InstalledApp,
} from "@/lib/vertalApps/core";
import { applyStorageMessage, injectBridge, makeNotifyLimiter, parseBridgeMessage } from "@/lib/vertalApps/bridge";
import { deleteAppFromDevice, fetchLatest, readSnapshot, saveSnapshot, type AppSnapshot } from "@/lib/vertalApps/snapshot";
import { vertalAppsAllowed } from "@/lib/vertalApps/flags";
import { appsT, deviceAppsLang } from "@/lib/vertalApps/i18n";
import { PermissionsList } from "./PermissionsList";
import { CodeStorage } from "./CodeStorage";
import { applyAppHead } from "@/lib/vertalApps/head";
import { getInstallPrompt, isStandaloneDisplay, onInstallPromptChange, runInstallPrompt, wasInstalledNow } from "./installPrompt";
// Bibliotecas offline e notificações com o app fechado (flags VITE_VERTAL_APPS_OFFLINE_LIBS / VITE_VERTAL_APPS_PUSH; desligadas = como antes).
import { inlineDeps, offlineLibsEnabled, openLibsCache, precacheDeps, type CachesLike } from "@/lib/vertalApps/offlineDeps";
import { ensurePushSubscription, removePushSubscription, sendPushToInstalls, vertalAppsPushEnabled } from "@/lib/vertalApps/push";

type Phase = "loading" | "confirm" | "ready" | "notReady" | "unavailable" | "error";

const UPDATE_GAP_MS = 10 * 60 * 1000;

export default function AppShell({ id }: { id: string }) {
  const lang = useMemo(deviceAppsLang, []);
  const t = appsT(lang);
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const ticket = params.get("t");
  const wantsInstall = params.get("instalar") === "1" || !!ticket;
  const platform = useMemo(() => detectPlatform(navigator.userAgent, navigator.maxTouchPoints || 0), []);
  const method = installMethodFor(platform);

  const [phase, setPhase] = useState<Phase>("loading");
  const [entry, setEntry] = useState<InstalledApp | null>(null);
  const [snap, setSnap] = useState<AppSnapshot | null>(null);
  const [pending, setPending] = useState<AppSnapshot | null>(null);
  const [perms, setPerms] = useState<AppPermissions>(DEFAULT_PERMISSIONS);
  const [nonce, setNonce] = useState(0);
  const [menuOpen, setMenuOpen] = useState(params.get("menu") === "1");
  const [note, setNote] = useState<string | null>(null);
  const [askNotify, setAskNotify] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [canPrompt, setCanPrompt] = useState(!!getInstallPrompt());
  const [installedNow, setInstalledNow] = useState(false);
  const [showInstall, setShowInstall] = useState(wantsInstall && !isStandaloneDisplay());
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const dataRef = useRef<Record<string, string>>(readAppData(localStorage, id));
  const lastCheck = useRef(0);
  const limiter = useRef(makeNotifyLimiter());
  const writeTimer = useRef<number | null>(null);
  const [frameHtml, setFrameHtml] = useState<string | null>(null); // offline libs: HTML com as bibliotecas guardadas
  const [pushTitle, setPushTitle] = useState("");
  const [pushBody, setPushBody] = useState("");
  const [pushBusy, setPushBusy] = useState(false);

  const flash = useCallback((msg: string) => {
    setNote(msg);
    window.setTimeout(() => setNote((cur) => (cur === msg ? null : cur)), 5000);
  }, []);

  // ---- primeira carga ------------------------------------------------------------------------------------------
  useEffect(() => {
    let alive = true;
    (async () => {
      const found = getInstalled(localStorage, id);
      const saved = await readSnapshot(id);
      if (!alive) return;
      if (found && saved) {
        setEntry(found);
        setPerms(found.permissions);
        setSnap(saved);
        setPhase("ready");
        return;
      }
      // Primeira vez neste aparelho: QR code (o servidor confere o ticket) ou dono com a conta liberada.
      let allowed = !!ticket || !!found;
      if (!allowed) {
        const { data } = await supabase.auth.getSession();
        allowed = vertalAppsAllowed(data.session?.user?.id);
      }
      if (!alive) return;
      if (!allowed) {
        setPhase("unavailable");
        return;
      }
      try {
        const latest = await fetchLatest(id, { ticket });
        if (!alive) return;
        if (!latest || latest === "same") {
          setPhase("notReady");
          return;
        }
        if (found) {
          await saveSnapshot(latest);
          setEntry(found);
          setPerms(found.permissions);
          setSnap(latest);
          setPhase("ready");
          return;
        }
        setPending(latest);
        setPerms(permissionsFromCode(params.get("p")));
        setPhase("confirm");
      } catch {
        if (alive) setPhase("error");
      }
    })();
    return () => {
      alive = false;
    };
  }, [id, ticket, params]);

  const confirmInstall = useCallback(async () => {
    if (!pending) return;
    await saveSnapshot(pending);
    const now = new Date().toISOString();
    const app: InstalledApp = { id, name: pending.name, color: appColor(null, pending.name), version: pending.version, permissions: normalizePermissions(perms), installedAt: now, updatedAt: now, source: pending.source };
    upsertInstalled(localStorage, app);
    if (perms.notifications && "Notification" in window && Notification.permission === "default") await Notification.requestPermission().catch(() => undefined);
    // O ticket não fica na barra de endereço (nem no histórico) depois de usado.
    const clean = new URL(window.location.href);
    clean.searchParams.delete("t");
    clean.searchParams.delete("p");
    window.history.replaceState(null, "", clean.pathname + clean.search);
    setEntry(app);
    setSnap(pending);
    setPending(null);
    setPhase("ready");
  }, [id, pending, perms]);

  // ---- manifesto, ícone, service worker ----------------------------------------------------------------------
  useEffect(() => {
    if (phase !== "ready" || !snap || !entry) return;
    applyAppHead(id, entry.name, entry.color, snap.version);
    if (!("serviceWorker" in navigator)) return;
    const base = appBase(id);
    navigator.serviceWorker
      .register(`${base}sw.js?v=${encodeURIComponent(snap.version)}`, { scope: base })
      .then(async (reg) => {
        await navigator.serviceWorker.ready.catch(() => undefined);
        const urls = performance
          .getEntriesByType("resource")
          .map((e) => e.name)
          .filter((u) => u.startsWith(window.location.origin) && /\/(js|assets|fonts)\//.test(u));
        (reg.active || reg.waiting || reg.installing)?.postMessage({ type: "warm", urls });
      })
      .catch(() => undefined);
  }, [phase, snap, entry, id]);

  // ---- instalar ------------------------------------------------------------------------------------------------
  useEffect(() => onInstallPromptChange(() => {
    setCanPrompt(!!getInstallPrompt());
    if (wasInstalledNow()) setInstalledNow(true);
  }), []);

  // ---- atualização automática --------------------------------------------------------------------------------
  const checkUpdate = useCallback(async (manual: boolean) => {
    if (!snap || !entry) return;
    if (!navigator.onLine) {
      if (manual) flash(t.offline);
      return;
    }
    lastCheck.current = Date.now();
    const latest = await fetchLatest(id, { currentVersion: snap.version }).catch(() => null);
    if (latest && latest !== "same") {
      await saveSnapshot(latest);
      const next = upsertInstalled(localStorage, { ...entry, name: latest.name, version: latest.version, updatedAt: new Date().toISOString() })[0];
      setEntry(next);
      setSnap(latest);
      // Versão nova no aparelho do dono: confere o GitMoon pela mesma função de sempre (código igual é pulado).
      if (latest.source === "owner") void import("@/lib/vertalApps/codeStore").then((m) => m.ensureGitMoon(id)).catch(() => undefined);
      flash(t.updated);
    } else if (manual) {
      flash(t.upToDate);
    }
  }, [snap, entry, id, flash, t]);

  useEffect(() => {
    if (phase !== "ready") return;
    if (!lastCheck.current) void checkUpdate(false);
    const onVis = () => {
      if (document.visibilityState === "visible" && Date.now() - lastCheck.current > UPDATE_GAP_MS) void checkUpdate(false);
    };
    const onNet = () => setOnline(navigator.onLine);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onNet);
    window.addEventListener("offline", onNet);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", onNet);
      window.removeEventListener("offline", onNet);
    };
  }, [phase, checkUpdate]);

  // ---- permissões ----------------------------------------------------------------------------------------------
  const changePerms = useCallback(async (next: AppPermissions) => {
    if (next.notifications && !perms.notifications && "Notification" in window && Notification.permission === "default") {
      const r = await Notification.requestPermission().catch(() => "denied" as NotificationPermission);
      if (r !== "granted") next = { ...next, notifications: false };
    }
    setPerms(next);
    if (entry) setEntry(upsertInstalled(localStorage, { ...entry, permissions: next })[0]);
    setNonce((n) => n + 1); // recarrega o app com o novo sandbox/allow
  }, [perms, entry]);

  // ---- ponte com o app -------------------------------------------------------------------------------------------
  useEffect(() => {
    if (phase !== "ready") return;
    const onMessage = (e: MessageEvent) => {
      if (!iframeRef.current || e.source !== iframeRef.current.contentWindow) return;
      const msg = parseBridgeMessage(e.data);
      if (!msg) return;
      if (msg.type === "vtl:storage") {
        dataRef.current = applyStorageMessage(dataRef.current, msg);
        if (writeTimer.current) window.clearTimeout(writeTimer.current);
        writeTimer.current = window.setTimeout(() => writeAppData(localStorage, id, dataRef.current), 250);
      } else if (msg.type === "vtl:notify") {
        if (!perms.notifications || !("Notification" in window) || Notification.permission !== "granted" || !limiter.current()) return;
        const icon = entry ? `${appBase(id)}icon-192.png?${assetQuery(entry.name, entry.color, snap?.version ?? "0")}` : undefined;
        navigator.serviceWorker?.getRegistration(appBase(id)).then((reg) => {
          if (reg) return reg.showNotification(msg.title, { body: msg.body, tag: msg.tag, icon });
          new Notification(msg.title, { body: msg.body, tag: msg.tag, icon });
        }).catch(() => undefined);
      } else if (msg.type === "vtl:ask") {
        if (!perms.notifications) setAskNotify(true);
      } else if (msg.type === "vtl:blocked") {
        flash(t.filesBlocked);
      } else if (msg.type === "vtl:key") {
        if (msg.action === "menu") setMenuOpen((v) => !v);
        else if (msg.action === "update") void checkUpdate(true);
        else setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      const a = shortcutFor(e);
      if (!a) return;
      if (a !== "close-menu") e.preventDefault();
      if (a === "menu") setMenuOpen((v) => !v);
      else if (a === "update") void checkUpdate(true);
      else setMenuOpen(false);
    };
    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKey);
      if (writeTimer.current) {
        window.clearTimeout(writeTimer.current);
        writeAppData(localStorage, id, dataRef.current);
      }
    };
  }, [phase, perms, entry, snap, id, flash, t, checkUpdate]);

  // ---- bibliotecas externas offline: usa as guardadas (cache-first) e guarda as que faltam ----------------------
  useEffect(() => {
    if (!snap || !offlineLibsEnabled()) return;
    let alive = true;
    setFrameHtml(null);
    (async () => {
      const cache = await openLibsCache(id, snap.version);
      const wait = new Promise<null>((r) => window.setTimeout(() => r(null), 2000));
      const r = await Promise.race([inlineDeps(snap.html, cache).catch(() => null), wait]);
      if (alive) setFrameHtml(r ? r.html : snap.html);
      if (navigator.onLine && typeof caches !== "undefined") void precacheDeps(id, snap.version, snap.html, { fetch: window.fetch.bind(window), caches: caches as unknown as CachesLike });
    })();
    return () => {
      alive = false;
    };
  }, [snap, id]);

  // ---- notificações com o app fechado: assina com a permissão ligada, desassina quando desligada -------------
  useEffect(() => {
    if (phase !== "ready" || !vertalAppsPushEnabled()) return;
    if (perms.notifications) void ensurePushSubscription(id);
    else void removePushSubscription(id);
  }, [phase, perms.notifications, id]);

  const sendPush = useCallback(async () => {
    if (!pushTitle.trim() || pushBusy) return;
    setPushBusy(true);
    const r = await sendPushToInstalls(id, pushTitle.trim(), pushBody.trim());
    setPushBusy(false);
    if (r.ok) {
      setPushTitle("");
      setPushBody("");
      flash(t.pushSent.replace("{n}", String(r.devices ?? 0)));
    } else flash(r.error === "too_fast" ? t.pushTooFast : t.pushFailed);
  }, [id, pushTitle, pushBody, pushBusy, flash, t]);

  const srcDoc = useMemo(() => {
    if (!snap) return "";
    const baseHtml = offlineLibsEnabled() ? frameHtml : snap.html; // offline libs: espera o HTML com as bibliotecas guardadas
    if (baseHtml === null) return "";
    const notificationPermission = "Notification" in window ? (Notification.permission as "granted" | "denied" | "default") : "denied";
    return injectBridge(baseHtml, { appId: id, storage: dataRef.current, permissions: perms, notificationPermission, lang });
    // nonce: recarregar de propósito (permissão mudou)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap, perms, id, lang, nonce, frameHtml]);

  const onFrameLoad = useCallback(() => {
    const title = params.get("share_title");
    const text = params.get("share_text");
    const url = params.get("share_url");
    if (title || text || url) iframeRef.current?.contentWindow?.postMessage({ type: "vtl:share", data: { title, text, url } }, "*");
  }, [params]);

  const removeHere = useCallback(async () => {
    if (!window.confirm(t.removeConfirm)) return;
    await deleteAppFromDevice(id);
    removeInstalled(localStorage, id);
    window.alert(t.removedOsHint);
    window.location.assign("/apps/");
  }, [id, t]);

  const allowNotifications = useCallback(async () => {
    setAskNotify(false);
    await changePerms({ ...perms, notifications: true });
  }, [changePerms, perms]);

  // ---- telas ----------------------------------------------------------------------------------------------------
  if (phase === "loading") return <Center><p className="text-[15px] text-neutral-500">{t.preparing}</p></Center>;
  if (phase === "unavailable" || phase === "notReady" || phase === "error") {
    const title = phase === "unavailable" ? t.notAvailable : phase === "notReady" ? t.notReady : t.loadError;
    return (
      <Center>
        <div className="max-w-sm space-y-3 text-center">
          <p className="text-[17px] font-semibold text-neutral-900">{title}</p>
          {phase === "notReady" && <p className="text-[14px] leading-relaxed text-neutral-500">{t.notReadyHint}</p>}
          <a href="/" className="inline-block text-[14px] font-medium text-neutral-900 underline underline-offset-4">{t.backToVertal}</a>
        </div>
      </Center>
    );
  }
  if (phase === "confirm" && pending) {
    return (
      <div className="min-h-[100dvh] bg-neutral-50 px-5 py-10 font-sans text-neutral-900">
        <div className="mx-auto max-w-md space-y-5">
          <AppBadge id={id} name={pending.name} version={pending.version} />
          <div>
            <h1 className="text-[20px] font-semibold tracking-tight">{t.whatItCanDo}</h1>
            <p className="mt-1 text-[14px] text-neutral-500">{t.permsIntro}</p>
          </div>
          <PermissionsList perms={perms} onChange={setPerms} t={t} />
          <p className="text-[13px] leading-relaxed text-neutral-500">{t.isolated} {t.safety}</p>
          <button type="button" onClick={() => void confirmInstall()} className="h-12 w-full rounded-xl bg-neutral-900 text-[15px] font-medium text-white">
            {t.prepare}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-white font-sans" data-testid="vertal-app-shell">
      <iframe
        key={nonce}
        ref={iframeRef}
        title={entry?.name ?? "App"}
        srcDoc={srcDoc}
        sandbox={sandboxFor(perms)}
        allow={iframeAllowFor(perms)}
        onLoad={onFrameLoad}
        className="h-full w-full border-0"
      />
      <button
        type="button"
        aria-label={t.permissions}
        onClick={() => setMenuOpen(true)}
        className="fixed right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/40 text-[13px] leading-none text-white opacity-60 backdrop-blur hover:opacity-100"
        style={{ top: "max(8px, env(safe-area-inset-top))" }}
      >
        ···
      </button>
      {!online && <Toast>{t.offline}</Toast>}
      {note && <Toast>{note}</Toast>}
      {askNotify && (
        <Sheet onClose={() => setAskNotify(false)}>
          <p className="text-[15px] font-medium text-neutral-900">{t.askNotifications}</p>
          <div className="mt-4 flex gap-2">
            <button type="button" className="h-10 flex-1 rounded-lg bg-neutral-900 text-[14px] font-medium text-white" onClick={() => void allowNotifications()}>{t.allow}</button>
            <button type="button" className="h-10 flex-1 rounded-lg border border-neutral-300 text-[14px] text-neutral-900" onClick={() => setAskNotify(false)}>{t.notNow}</button>
          </div>
        </Sheet>
      )}
      {showInstall && !menuOpen && (
        <Sheet onClose={() => setShowInstall(false)}>
          <p className="text-[15px] font-semibold text-neutral-900">{t.installAsApp}</p>
          {installedNow ? (
            <p className="mt-2 text-[14px] text-neutral-600">{t.installed}</p>
          ) : method === "prompt" && canPrompt ? (
            <button
              type="button"
              data-testid="vertal-apps-install"
              className="mt-3 h-11 w-full rounded-lg bg-neutral-900 text-[15px] font-medium text-white"
              onClick={() => void runInstallPrompt().then((ok) => ok && setInstalledNow(true))}
            >
              {t.installNow}
            </button>
          ) : (
            <p className="mt-2 text-[14px] leading-relaxed text-neutral-600">{method === "ios-share" ? t.iosSteps : method === "mac-dock" ? t.macSteps : t.menuSteps}</p>
          )}
        </Sheet>
      )}
      {menuOpen && entry && (
        <Sheet onClose={() => setMenuOpen(false)} wide>
          <AppBadge id={id} name={entry.name} version={snap?.version ?? ""} color={entry.color} />
          <p className="mt-4 text-[13px] font-medium uppercase tracking-wide text-neutral-500">{t.permissions}</p>
          <div className="mt-2"><PermissionsList perms={perms} onChange={(n) => void changePerms(n)} t={t} /></div>
          <p className="mt-3 text-[13px] leading-relaxed text-neutral-500">{t.isolated}</p>
          {entry.source === "owner" && (
            <>
              <p className="mt-4 text-[13px] font-medium uppercase tracking-wide text-neutral-500">{t.codeWhere}</p>
              <div className="mt-2"><CodeStorage projectId={id} appName={entry.name} t={t} refreshKey={snap?.version} /></div>
            </>
          )}
          {entry.source === "owner" && vertalAppsPushEnabled() && (
            <div className="mt-4" data-testid="vertal-apps-push-owner">
              <p className="text-[13px] font-medium uppercase tracking-wide text-neutral-500">{t.pushOwnerTitle}</p>
              <input value={pushTitle} maxLength={120} onChange={(e) => setPushTitle(e.target.value)} placeholder={t.pushFieldTitle} className="mt-2 h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-[14px] text-neutral-900" />
              <input value={pushBody} maxLength={400} onChange={(e) => setPushBody(e.target.value)} placeholder={t.pushFieldBody} className="mt-2 h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-[14px] text-neutral-900" />
              <button type="button" disabled={pushBusy || !pushTitle.trim()} onClick={() => void sendPush()} className="mt-2 h-10 w-full rounded-lg bg-neutral-900 text-[14px] font-medium text-white disabled:opacity-50">{pushBusy ? t.sending : t.pushSend}</button>
              <p className="mt-2 text-[12px] leading-snug text-neutral-400">{t.pushIosHint}</p>
            </div>
          )}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" className="h-10 rounded-lg border border-neutral-300 text-[14px] text-neutral-900" onClick={() => void checkUpdate(true)}>{t.updateNow}</button>
            <a href="/apps/" className="flex h-10 items-center justify-center rounded-lg border border-neutral-300 text-[14px] text-neutral-900">{t.myApps}</a>
            {!isStandaloneDisplay() && (
              <button type="button" className="h-10 rounded-lg border border-neutral-300 text-[14px] text-neutral-900" onClick={() => { setMenuOpen(false); setShowInstall(true); }}>{t.installNow}</button>
            )}
            <button type="button" className="h-10 rounded-lg border border-red-200 text-[14px] text-red-700" onClick={() => void removeHere()}>{t.remove}</button>
          </div>
          {platform !== "android" && platform !== "ios" && <p className="mt-4 text-[12px] text-neutral-400">{t.shortcuts}</p>}
        </Sheet>
      )}
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-[100dvh] items-center justify-center bg-neutral-50 px-6 font-sans">{children}</div>;
}

function Toast({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-4 z-20 flex justify-center px-4" style={{ bottom: "max(16px, env(safe-area-inset-bottom))" }}>
      <div className="rounded-full bg-neutral-900/90 px-4 py-2 text-[13px] text-white">{children}</div>
    </div>
  );
}

function Sheet({ children, onClose, wide }: { children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/30 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        className={`max-h-[90dvh] w-full overflow-y-auto rounded-t-2xl bg-neutral-50 p-5 shadow-xl sm:rounded-2xl ${wide ? "sm:max-w-md" : "sm:max-w-sm"}`}
        style={{ paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

export function AppBadge({ id, name, version, color }: { id: string; name: string; version: string; color?: string }) {
  const c = color ?? appColor(null, name);
  return (
    <div className="flex items-center gap-3">
      <img src={`${appBase(id)}icon-192.png?${assetQuery(name, c, version || "0")}`} alt="" width={44} height={44} className="h-11 w-11 rounded-[10px]" />
      <div className="min-w-0">
        <p className="truncate text-[16px] font-semibold text-neutral-900">{name}</p>
        {version && <p className="text-[12px] text-neutral-400">v{version.slice(0, 7)}</p>}
      </div>
    </div>
  );
}
