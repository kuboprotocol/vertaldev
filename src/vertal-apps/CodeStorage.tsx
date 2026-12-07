/**
 * Vertal Apps · cartão "Onde o código fica": selo do GitMoon (padrão, automático) e, opcional, envio para o
 * repositório da pessoa no GitHub (conector OAuth existente) ou atalho para conectar o GitLab.
 */
import { useEffect, useState } from "react";
import { useGitHubConnection } from "@/hooks/useGitHubConnection";
import { ensureGitMoon, pushToGithub, type GitMoonBadge } from "@/lib/vertalApps/codeStore";
import type { appsT } from "@/lib/vertalApps/i18n";
// Envio ao GitLab (opcional, depois do clique): flag VITE_VERTAL_APPS_GITLAB_PUSH. Desligada = cartão como antes.
import { deviceAppsLang } from "@/lib/vertalApps/i18n";
import { gitlabErrorText, gitlabStatus, pushToGitlab, startGitlabConnect, vertalAppsGitlabEnabled, type GitlabResult } from "@/lib/vertalApps/gitlab";

type T = ReturnType<typeof appsT>;

export function CodeStorage({ projectId, appName, t, refreshKey }: { projectId: string; appName: string; t: T; refreshKey?: string | number }) {
  const [badge, setBadge] = useState<GitMoonBadge | null>(null);
  const gh = useGitHubConnection();
  const [pushing, setPushing] = useState(false);
  const [pushed, setPushed] = useState<{ ok: boolean; url?: string; message: string } | null>(null);
  const gitlabOn = vertalAppsGitlabEnabled();
  const [gl, setGl] = useState<GitlabResult | null>(null);
  const [glBusy, setGlBusy] = useState(false);
  const [glDone, setGlDone] = useState<{ ok: boolean; url?: string; message: string } | null>(null);
  useEffect(() => {
    if (!gitlabOn) return;
    let alive = true;
    gitlabStatus().then((r) => alive && setGl(r));
    return () => {
      alive = false;
    };
  }, [gitlabOn]);

  useEffect(() => {
    let alive = true;
    setBadge(null);
    ensureGitMoon(projectId).then((b) => {
      if (alive) setBadge(b);
    });
    return () => {
      alive = false;
    };
  }, [projectId, refreshKey]);

  const line = !badge
    ? t.gitmoonSaving
    : badge.state === "saved"
      ? `${t.gitmoonSaved}${badge.sha ? ` · ${badge.sha}` : ""}`
      : badge.state === "paused"
        ? t.gitmoonPaused
        : badge.state === "error"
          ? t.gitmoonError
          : badge.state === "pending"
            ? t.gitmoonSaving
            : t.gitmoonUnavailable;

  return (
    <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3" data-testid="vertal-apps-code-storage">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-[14px] text-neutral-900">
          <span aria-hidden className={`h-2 w-2 rounded-full ${badge?.state === "saved" ? "bg-emerald-600" : badge?.state === "error" ? "bg-red-600" : "bg-neutral-300"}`} />
          <span data-testid="vertal-apps-gitmoon-status">{line}</span>
        </span>
        {badge?.url && (
          <a href={badge.url} target="_blank" rel="noopener noreferrer" className="text-[13px] text-neutral-500 underline underline-offset-4 hover:text-neutral-900">
            {t.view}
          </a>
        )}
      </div>
      <p className="mt-1 text-[12px] leading-snug text-neutral-500">{t.gitmoonHint}</p>

      <div className="mt-3 border-t border-neutral-200 pt-3">
        <p className="text-[13px] font-medium text-neutral-700">{t.ownRepo}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {gh.isConnected ? (
            <button
              type="button"
              disabled={pushing}
              onClick={async () => {
                setPushing(true);
                setPushed(await pushToGithub(projectId, appName));
                setPushing(false);
              }}
              className="rounded-lg border border-neutral-300 px-3 py-1.5 text-[13px] text-neutral-900 disabled:opacity-60"
            >
              {pushing ? t.sending : t.sendGithub}
            </button>
          ) : (
            <a href="/connectors/github" className="rounded-lg border border-neutral-300 px-3 py-1.5 text-[13px] text-neutral-900">{t.connectGithub}</a>
          )}
          {gitlabOn && gl?.ok && gl.connected ? (
            <button
              type="button"
              disabled={glBusy}
              data-testid="vertal-apps-send-gitlab"
              onClick={async () => {
                setGlBusy(true);
                const r = await pushToGitlab(projectId, appName);
                setGlDone(r.ok ? { ok: true, url: r.url, message: t.sentGitlab } : { ok: false, message: gitlabErrorText(deviceAppsLang(), r.code) });
                if (!r.ok && (r.code === "reconsent_required" || r.code === "gitlab_not_connected" || r.code === "gitlab_auth")) setGl({ ok: true, connected: false });
                setGlBusy(false);
              }}
              className="rounded-lg border border-neutral-300 px-3 py-1.5 text-[13px] text-neutral-900 disabled:opacity-60"
            >
              {glBusy ? t.sending : t.sendGitlab}
            </button>
          ) : gitlabOn && gl?.ok ? (
            <button
              type="button"
              disabled={glBusy}
              data-testid="vertal-apps-connect-gitlab"
              onClick={async () => {
                setGlBusy(true);
                const r = await startGitlabConnect(window.location.pathname + window.location.search);
                if (!r.ok) {
                  setGlDone({ ok: false, message: gitlabErrorText(deviceAppsLang(), r.code) });
                  setGlBusy(false);
                }
              }}
              className="rounded-lg border border-neutral-300 px-3 py-1.5 text-[13px] text-neutral-900 disabled:opacity-60"
            >
              {glBusy ? t.gitlabConnecting : t.connectGitlab}
            </button>
          ) : (
          <a href="/connectors/gitlab" className="rounded-lg border border-neutral-300 px-3 py-1.5 text-[13px] text-neutral-900">{t.connectGitlab}</a>
          )}
        </div>
        {pushed && (
          <p role="status" className={`mt-2 text-[12px] ${pushed.ok ? "text-neutral-600" : "text-red-700"}`}>
            {pushed.ok ? t.sentGithub : pushed.message}
            {pushed.url && (
              <>
                {" "}
                <a href={pushed.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">{t.view}</a>
              </>
            )}
          </p>
        )}
        {glDone && (
          <p role="status" data-testid="vertal-apps-gitlab-result" className={`mt-2 text-[12px] ${glDone.ok ? "text-neutral-600" : "text-red-700"}`}>
            {glDone.message}
            {glDone.url && (
              <>
                {" "}
                <a href={glDone.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">{t.view}</a>
              </>
            )}
          </p>
        )}
        {!gitlabOn && (
        <p className="mt-2 text-[12px] leading-snug text-neutral-500">{t.gitlabSoon}</p>
        )}
      </div>
    </div>
  );
}
