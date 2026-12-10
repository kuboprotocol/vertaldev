import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, MonitorPlay, RefreshCw, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { normalizePreviewMessage, previewErrorStore } from "@/lib/vibeReview/previewErrors";
import { applyBundle, planPreview } from "@/lib/vibePreview/buildPreview";
import { injectPreviewNotice, isPreviewEnvError, planPreviewEnv, previewEnvNoticeText, projectEnvFromFiles, referencedPublicEnv, type PreviewEnvPlan } from "@/lib/vibePreview/env";
import { loadPublicEnvFromVault } from "@/lib/vibePreview/vaultEnv";
import { loadProjectSnapshot } from "@/lib/vibePreview/loadProject";
import { VibeLivePreview } from "@/components/vibe-code/VibeLivePreview";
import { VIBE_INSTANT_PREVIEW_OFF, VibeInstantPreviewContext, useVibeInstantPreview } from "@/lib/vibePreview/context";
import { useNavLang } from "@/lib/navigator/navLang";
import { useSchedulerUiLang } from "@/lib/chatScheduler/client";
import { vibePreviewStagedText, vibeUiLangOrApp } from "@/lib/vibeConversationLang";
import { GameSelfTest, isKitGameHtml } from "./GameSelfTest"; // VIBE_GAME_KIT v2: self-test do jogo
import { AppVisualQa } from "./AppVisualQa";
import { appQaClientOn } from "@/lib/appQa/client"; // Fase 7 (absorção): QA visual de qualquer app

type State =
  | { kind: "no-project" }
  | { kind: "loading"; note?: string }
  | { kind: "empty"; title: string }
  | { kind: "ready"; html: string; title: string; source: "vault" | "generated_code"; stamp: string; notice?: string; serverRoutes?: string[] }
  | { kind: "error"; title: string; message: string; files: string[] };

/** Sem allow-same-origin: o app do usuário nunca enxerga a sessão do Vertal Dev. */
export const INSTANT_PREVIEW_SANDBOX = "allow-scripts allow-forms allow-popups allow-modals allow-downloads";

async function e2bAvailable(): Promise<boolean> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) return false;
    const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/vibe-e2b-preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
      body: JSON.stringify({ action: "status" }),
    });
    const j = (await r.json().catch(() => ({}))) as { available?: boolean };
    return r.ok && j.available === true;
  } catch {
    return false;
  }
}

/**
 * Preview do projeto ATUAL, montado no navegador a partir do cofre ou do app salvo.
 * Funciona no celular, sem sandbox E2B; o E2B só aparece como opção avançada quando está configurado.
 */
export function VibeInstantPreview({ projectId, refreshKey }: { projectId: string | null | undefined; refreshKey?: string | number }) {
  const [state, setStateRaw] = useState<State>(projectId ? { kind: "loading" } : { kind: "no-project" });
  const [nonce, setNonce] = useState(0);
  const [e2b, setE2b] = useState(false);
  const [mode, setMode] = useState<"instant" | "e2b">("instant");
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const lastStamp = useRef<string>("");
  /** Fase 7: primeira versão vista nesta abertura; o QA visual roda sozinho só nas versões que chegam depois (commit do agente). */
  const firstStamp = useRef<{ project: string | null; stamp: string | null }>({ project: null, stamp: null });
  /** VIBE_PREVIEW_ENV: troca automática para o E2B (uma vez por projeto) quando há rota de servidor; "Voltar" respeita a escolha. */
  const autoE2b = useRef<{ project: string | null; done: boolean }>({ project: null, done: false });
  /** VIBE_PREVIEW_RESET: só a leitura mais nova pinta o Preview (uma leitura lenta do projeto anterior nunca volta por cima). */
  const loadSeq = useRef(0);
  const ctx = useVibeInstantPreview();
  const stagedCount = ctx.stagedCount ?? 0;
  const previewLang = vibeUiLangOrApp(useNavLang(), useSchedulerUiLang()); // VIBE_PREVIEW_STUCK: aviso do app preso no idioma do usuário
  const stagedText = vibePreviewStagedText(previewLang);
  const previewLangRef = useRef(previewLang);
  previewLangRef.current = previewLang;

  const load = useCallback(
    async (force: boolean) => {
      const seq = ++loadSeq.current;
      const stale = () => seq !== loadSeq.current;
      const setState = (next: State) => {
        if (!stale()) setStateRaw(next);
      };
      if (!projectId) {
        setState({ kind: "no-project" });
        return;
      }
      if (force || !lastStamp.current) setState({ kind: "loading" });
      try {
        const snap = await loadProjectSnapshot(projectId);
        if (stale()) return;
        if (!force && snap.stamp === lastStamp.current) return;
        const plan = planPreview(snap.files, snap.generatedCode);
        // VIBE_PREVIEW_ENV: variáveis públicas reais (.env do projeto) + substitutos só no Preview para as que faltam.
        const declared = projectEnvFromFiles(snap.files);
        const fromVault = await loadPublicEnvFromVault(referencedPublicEnv(snap.files).filter((k) => declared[k] === undefined));
        const envPlan: PreviewEnvPlan = planPreviewEnv(snap.files, fromVault);
        const notice = previewEnvNoticeText(envPlan) || undefined;
        if (plan.kind === "empty") {
          if (stale()) return;
          lastStamp.current = snap.stamp;
          setState({ kind: "empty", title: snap.title });
          return;
        }
        if (plan.kind === "html") {
          if (stale()) return;
          lastStamp.current = snap.stamp;
          setState({ kind: "ready", html: plan.source === "vault" ? injectPreviewNotice(plan.html, envPlan, { banner: false, lang: previewLangRef.current }) : plan.html, title: snap.title, source: plan.source, stamp: snap.stamp, notice: plan.source === "vault" ? notice : undefined, serverRoutes: envPlan.serverRoutes });
          return;
        }
        setState({ kind: "loading", note: "Montando o app React no navegador…" });
        try {
          const { bundleProject } = await import("@/lib/vibePreview/bundle");
          const out = await bundleProject([...snap.files, ...(plan.extraFiles ?? [])], plan.moduleEntries, undefined, { env: envPlan.env });
          if (stale()) return;
          lastStamp.current = snap.stamp;
          setState({ kind: "ready", html: injectPreviewNotice(applyBundle(plan, out), envPlan, { banner: false, lang: previewLangRef.current }), title: snap.title, source: "vault", stamp: snap.stamp, notice, serverRoutes: envPlan.serverRoutes });
        } catch (e) {
          if (stale()) return;
          lastStamp.current = snap.stamp;
          setState({
            kind: "error",
            title: snap.title,
            message: `Não consegui montar este app React no navegador. ${e instanceof Error ? e.message : ""}`.trim(),
            files: snap.files.map((f) => f.path),
          });
        }
      } catch (e) {
        setState({ kind: "error", title: "Projeto", message: `Não consegui ler os arquivos do projeto. ${e instanceof Error ? e.message : ""}`.trim(), files: [] });
      }
    },
    [projectId],
  );

  // Troca de projeto → recarrega do zero.
  useEffect(() => {
    lastStamp.current = "";
    void load(true);
  }, [load, nonce]);

  // Nova mensagem do agente (commit) → recarrega só se algum arquivo mudou.
  useEffect(() => {
    if (refreshKey === undefined) return;
    const t = setTimeout(() => void load(false), 1500);
    return () => clearTimeout(t);
  }, [refreshKey, load]);

  useEffect(() => {
    let alive = true;
    void e2bAvailable().then((ok) => alive && setE2b(ok));
    return () => {
      alive = false;
    };
  }, []);

  // Erros do app (postMessage do iframe) → fila "Corrigir erros um a um".
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!iframeRef.current || e.source !== iframeRef.current.contentWindow) return;
      const text = normalizePreviewMessage(e.data);
      if (text && !isPreviewEnvError(text)) previewErrorStore.add(text, "preview"); // VIBE_PREVIEW_ENV: configuração ausente no Preview não é bug do app
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // VIBE_PREVIEW_ENV: projeto com rota de servidor + sandbox completo configurado → abre o E2B sozinho (uma vez por projeto).
  useEffect(() => {
    if (autoE2b.current.project !== (projectId ?? null)) autoE2b.current = { project: projectId ?? null, done: false };
    if (!e2b || autoE2b.current.done || state.kind !== "ready" || !state.serverRoutes?.length) return;
    autoE2b.current.done = true;
    setMode("e2b");
  }, [e2b, state, projectId]);

  if (mode === "e2b") {
    return (
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-border/30 px-3 py-2">
          <span className="text-[11px] text-muted-foreground">Sandbox completo (E2B)</span>
          <Button size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => setMode("instant")}>
            Voltar ao preview
          </Button>
        </div>
        <div className="min-h-0 flex-1">
          <VibeInstantPreviewContext.Provider value={VIBE_INSTANT_PREVIEW_OFF}>
            <VibeLivePreview />
          </VibeInstantPreviewContext.Provider>
        </div>
      </div>
    );
  }

  const title = state.kind === "ready" || state.kind === "empty" || state.kind === "error" ? state.title : "";
  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#050505]" data-testid="vibe-instant-preview">
      <div className="flex items-center justify-between gap-2 border-b border-border/30 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2 text-[11px] font-semibold text-foreground/80">
          <MonitorPlay className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="truncate">{title || "Preview"}</span>
          {state.kind === "ready" && (
            <span className="shrink-0 rounded-full border border-border/40 px-1.5 py-0.5 text-[9px] font-normal text-muted-foreground">
              {state.source === "vault" ? "arquivos do projeto" : "app salvo"}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {e2b && (
            <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-[10px]" onClick={() => setMode("e2b")} title="Sandbox completo (E2B, cobrado por minuto)">
              <Server className="h-3 w-3" /> Avançado
            </Button>
          )}
          <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-[10px]" onClick={() => setNonce((n) => n + 1)} aria-label="Recarregar preview">
            <RefreshCw className="h-3 w-3" /> Recarregar
          </Button>
        </div>
      </div>

      {state.kind === "ready" && state.notice && (
        <div className="border-b border-amber-500/20 bg-amber-500/5 px-3 py-1.5 text-[10px] leading-snug text-amber-200/80" data-testid="vibe-preview-env-notice">
          {state.notice}
          {e2b && state.serverRoutes?.length ? " Use Avançado para rodar com servidor." : ""}
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        {ctx.pending && (
          <Centered>
            <Loader2 className="h-5 w-5 animate-spin opacity-60" />
          </Centered>
        )}
        {!ctx.pending && (state.kind === "no-project" || state.kind === "empty") && stagedCount > 0 && (
          <Centered>
            <p className="text-xs" data-testid="vibe-preview-apply-hint">{stagedText}</p>
          </Centered>
        )}
        {!ctx.pending && state.kind === "no-project" && stagedCount === 0 && (
          <Centered>
            <p className="text-xs">Abra um projeto ou uma conversa para ver o app aqui.</p>
          </Centered>
        )}
        {!ctx.pending && state.kind === "loading" && (
          <Centered>
            <Loader2 className="h-5 w-5 animate-spin opacity-60" />
            <p className="text-xs">{state.note ?? "Carregando o app…"}</p>
          </Centered>
        )}
        {!ctx.pending && state.kind === "empty" && stagedCount === 0 && (
          <Centered>
            <p className="text-xs">Este projeto ainda não tem arquivos. Peça ao agente para criar o app e ele aparece aqui.</p>
          </Centered>
        )}
        {!ctx.pending && state.kind === "error" && (
          <Centered>
            <AlertTriangle className="h-5 w-5 text-amber-400" />
            <p className="max-w-sm text-xs text-foreground/80">{state.message}</p>
            {state.files.length > 0 && (
              <p className="max-w-sm text-[10px] text-muted-foreground/70">
                O código está salvo ({state.files.length} arquivo(s)). Abra pela caixinha de código no chat
                {e2b ? " ou use o sandbox completo em Avançado." : "."}
              </p>
            )}
          </Centered>
        )}
        {!ctx.pending && state.kind === "ready" && (
          <iframe
            key={state.stamp}
            ref={iframeRef}
            srcDoc={state.html}
            title="Preview do app"
            className="h-full w-full border-0 bg-white"
            sandbox={INSTANT_PREVIEW_SANDBOX}
            allow="clipboard-write; fullscreen"
          />
        )}
        {!ctx.pending && state.kind === "ready" && isKitGameHtml(state.html) && <GameSelfTest html={state.html} stamp={state.stamp} />}
        {!ctx.pending && state.kind === "ready" && !isKitGameHtml(state.html) && appQaClientOn() && (
          <AppVisualQa html={state.html} stamp={state.stamp} auto={autoQa(firstStamp.current, projectId ?? null, state.stamp)} />
        )}
      </div>
    </div>
  );
}

/** Fase 7: true quando a versão do app mudou depois que o Preview abriu (o agente acabou de mexer). */
function autoQa(ref: { project: string | null; stamp: string | null }, project: string | null, stamp: string): boolean {
  if (ref.project !== project || ref.stamp === null) { ref.project = project; ref.stamp = stamp; return false; }
  return ref.stamp !== stamp;
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-muted-foreground/70">{children}</div>;
}

export default VibeInstantPreview;
