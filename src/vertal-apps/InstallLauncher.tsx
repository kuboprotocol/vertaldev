/**
 * Vertal Apps · botão "Instalar como app" no Vertal Chat, Vibe Code, Builder e Dashboard.
 * Montado por main.tsx numa raiz própria (fora do App.tsx e dos arquivos do motor), só para quem está na allowlist.
 * Sabe o projeto aberto pela URL (/builder/<id>, /vibe-code?project=<id>) ou pelo projeto ativo do Vibe Code;
 * senão mostra os apps mais recentes da pessoa para escolher.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { supabase } from "@/integrations/supabase/client";
import { appBase, appColor, DEFAULT_PERMISSIONS, detectPlatform, isAppId, isMobilePlatform, permissionsToCode, upsertInstalled, getInstalled, type AppPermissions } from "@/lib/vertalApps/core";
import { vertalAppsAllowed } from "@/lib/vertalApps/flags";
import { appsT, deviceAppsLang } from "@/lib/vertalApps/i18n";
import { fetchLatest, saveSnapshot } from "@/lib/vertalApps/snapshot";
import { PermissionsList } from "./PermissionsList";

/** Telas onde o botão aparece (apps gerados ou salvos). */
export const LAUNCHER_PATHS = [/^\/builder(\/|$)/, /^\/vibe-code(\/|$)/, /^\/creative\/chat(\/|$)/, /^\/dashboard(\/|$)/, /^\/m(obile)?(\/|$)/];

export function launcherVisibleOn(pathname: string): boolean {
  return LAUNCHER_PATHS.some((re) => re.test(pathname));
}

/** Projeto aberto na tela, se der para saber sem tocar no motor. */
export function currentProjectId(loc: { pathname: string; search: string }, storage: Pick<Storage, "getItem"> | null): string | null {
  const m = /^\/builder\/([0-9a-fA-F-]{36})/.exec(loc.pathname);
  if (m && isAppId(m[1])) return m[1].toLowerCase();
  const q = new URLSearchParams(loc.search).get("project");
  if (isAppId(q)) return q.toLowerCase();
  if (/^\/(vibe-code|m|mobile)(\/|$)/.test(loc.pathname)) {
    try {
      const ws = JSON.parse(storage?.getItem("kubo:workspace:v1") || "{}") as { projectId?: string };
      if (isAppId(ws.projectId)) return ws.projectId.toLowerCase();
    } catch {
      /* ignore */
    }
  }
  return null;
}

interface ProjectRow {
  id: string;
  title: string;
}

export default function InstallLauncher() {
  const [userId, setUserId] = useState<string | null>(null);
  const [path, setPath] = useState(window.location.pathname);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user?.id ?? null));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setUserId(s?.user?.id ?? null));
    // O React Router troca a URL com pushState (sem evento): uma olhada por segundo basta.
    const timer = window.setInterval(() => setPath(window.location.pathname), 1000);
    return () => {
      data.subscription.unsubscribe();
      window.clearInterval(timer);
    };
  }, []);

  if (!vertalAppsAllowed(userId) || !launcherVisibleOn(path)) return null;
  const t = appsT(deviceAppsLang());
  return (
    <>
      <button
        type="button"
        aria-label={t.installAsApp}
        title={t.installAsApp}
        data-testid="vertal-apps-launcher"
        onClick={() => setOpen(true)}
        className="fixed left-0 top-1/2 z-[60] -translate-y-1/2 rounded-r-lg border border-l-0 border-neutral-300 bg-white/90 px-1.5 py-3 text-[11px] font-medium tracking-wide text-neutral-700 shadow-sm backdrop-blur [writing-mode:vertical-rl] hover:text-neutral-950"
      >
        {t.installAsApp}
      </button>
      {open && userId && <InstallSheet userId={userId} onClose={() => setOpen(false)} />}
    </>
  );
}

export function InstallSheet({ userId, onClose }: { userId: string; onClose: () => void }) {
  const t = appsT(useMemo(deviceAppsLang, []));
  const platform = useMemo(() => detectPlatform(navigator.userAgent, navigator.maxTouchPoints || 0), []);
  const [projectId, setProjectId] = useState<string | null>(() => currentProjectId(window.location, localStorage));
  const [projects, setProjects] = useState<ProjectRow[] | null>(null);
  const [picking, setPicking] = useState(!projectId);
  const [perms, setPerms] = useState<AppPermissions>(() => (projectId ? getInstalled(localStorage, projectId)?.permissions : null) ?? DEFAULT_PERMISSIONS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    supabase
      .from("projects")
      .select("id, title")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(12)
      .then(({ data }) => setProjects(((data ?? []) as ProjectRow[]).filter((p) => isAppId(p.id))));
  }, [userId]);

  const current = projects?.find((p) => p.id === projectId) ?? null;

  const prepare = useCallback(async () => {
    if (!projectId) return;
    setBusy(true);
    setError(null);
    // Computador: abre a aba já no clique (o navegador bloqueia janela aberta depois de esperar).
    const win = isMobilePlatform(platform) ? null : window.open("about:blank", "_blank");
    try {
      const snap = await fetchLatest(projectId);
      if (!snap || snap === "same") throw new Error(t.loadError);
      await saveSnapshot(snap);
      const now = new Date().toISOString();
      const prev = getInstalled(localStorage, projectId);
      upsertInstalled(localStorage, {
        id: projectId,
        name: snap.name,
        color: appColor(null, snap.name),
        version: snap.version,
        permissions: perms,
        installedAt: prev?.installedAt ?? now,
        updatedAt: now,
        source: snap.source,
      });
      const target = `${appBase(projectId)}?instalar=1`;
      if (win) {
        win.location.href = target;
        onClose();
      } else {
        window.location.assign(target);
      }
    } catch (e) {
      win?.close();
      setError((e as Error).message || t.loadError);
    } finally {
      setBusy(false);
    }
  }, [projectId, perms, platform, onClose, t]);

  const makeQr = useCallback(async () => {
    if (!projectId) return;
    setError(null);
    try {
      const { data } = await supabase.auth.getSession();
      const r = await fetch("/apps/api/ticket", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
        body: JSON.stringify({ projectId }),
      });
      const j = (await r.json().catch(() => ({}))) as { ticket?: string };
      if (!r.ok || !j.ticket) throw new Error(t.qrError);
      const code = permissionsToCode(perms);
      setQr(`${window.location.origin}${appBase(projectId)}?instalar=1&t=${encodeURIComponent(j.ticket)}${code ? `&p=${code}` : ""}`);
    } catch {
      setError(t.qrError);
    }
  }, [projectId, perms, t]);

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 font-sans sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-label={t.installAsApp}
        data-testid="vertal-apps-sheet"
        className="max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-neutral-50 p-5 text-neutral-900 shadow-xl sm:max-w-md sm:rounded-2xl"
        style={{ paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[19px] font-semibold tracking-tight">{t.installAsApp}</h2>
          <button type="button" onClick={onClose} className="text-[14px] text-neutral-500 hover:text-neutral-900">{t.close}</button>
        </div>

        <div className="mt-4">
          {picking ? (
            <div>
              <p className="text-[13px] font-medium uppercase tracking-wide text-neutral-500">{t.recentApps}</p>
              {projects && projects.length === 0 && <p className="mt-2 text-[14px] text-neutral-500">{t.noApps}</p>}
              <ul className="mt-2 divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
                {(projects ?? []).map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="w-full px-4 py-3 text-left text-[15px] hover:bg-neutral-50"
                      onClick={() => {
                        setProjectId(p.id);
                        setPerms(getInstalled(localStorage, p.id)?.permissions ?? DEFAULT_PERMISSIONS);
                        setQr(null);
                        setPicking(false);
                      }}
                    >
                      {p.title || "App"}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="flex items-center justify-between rounded-xl border border-neutral-200 bg-white px-4 py-3">
              <span className="truncate text-[15px] font-medium">{current?.title ?? "App"}</span>
              <button type="button" className="text-[14px] text-neutral-500 hover:text-neutral-900" onClick={() => setPicking(true)}>{t.change}</button>
            </div>
          )}
        </div>

        {projectId && !picking && (
          <>
            <h3 className="mt-6 text-[15px] font-semibold">{t.whatItCanDo}</h3>
            <p className="mt-1 text-[13px] text-neutral-500">{t.permsIntro}</p>
            <div className="mt-3"><PermissionsList perms={perms} onChange={(n) => { setPerms(n); setQr(null); }} t={t} disabled={busy} /></div>
            <p className="mt-3 text-[13px] leading-relaxed text-neutral-500">{t.isolated} {t.safety}</p>

            <p className="mt-6 text-[13px] font-medium uppercase tracking-wide text-neutral-500">{t.thisDevice}</p>
            <button type="button" disabled={busy} onClick={() => void prepare()} className="mt-2 h-12 w-full rounded-xl bg-neutral-900 text-[15px] font-medium text-white disabled:opacity-60">
              {busy ? t.preparing : t.prepare}
            </button>

            {!isMobilePlatform(platform) && (
              <>
                <p className="mt-6 text-[13px] font-medium uppercase tracking-wide text-neutral-500">{t.onPhone}</p>
                {qr ? (
                  <div className="mt-2 flex items-center gap-4 rounded-xl border border-neutral-200 bg-white p-4">
                    <QRCodeSVG value={qr} size={148} level="M" data-testid="vertal-apps-qr" />
                    <p className="text-[13px] leading-relaxed text-neutral-500">{t.qrHint}</p>
                  </div>
                ) : (
                  <button type="button" onClick={() => void makeQr()} className="mt-2 h-11 w-full rounded-xl border border-neutral-300 text-[15px] text-neutral-900">{t.qrMake}</button>
                )}
              </>
            )}
          </>
        )}

        {error && <p role="alert" className="mt-4 text-[14px] text-red-700">{error}</p>}
        <a href="/apps/" className="mt-6 inline-block text-[14px] font-medium text-neutral-900 underline underline-offset-4">{t.myApps}</a>
      </div>
    </div>
  );
}
