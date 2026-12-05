import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, MonitorPlay, RefreshCw, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { normalizePreviewMessage, previewErrorStore } from "@/lib/vibeReview/previewErrors";
import { applyBundle, planPreview } from "@/lib/vibePreview/buildPreview";
import { loadProjectSnapshot } from "@/lib/vibePreview/loadProject";
import { VibeLivePreview } from "@/components/vibe-code/VibeLivePreview";
import { VIBE_INSTANT_PREVIEW_OFF, VibeInstantPreviewContext } from "@/lib/vibePreview/context";

type State =
  | { kind: "no-project" }
  | { kind: "loading"; note?: string }
  | { kind: "empty"; title: string }
  | { kind: "ready"; html: string; title: string; source: "vault" | "generated_code"; stamp: string }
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
  const [state, setState] = useState<State>(projectId ? { kind: "loading" } : { kind: "no-project" });
  const [nonce, setNonce] = useState(0);
  const [e2b, setE2b] = useState(false);
  const [mode, setMode] = useState<"instant" | "e2b">("instant");
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const lastStamp = useRef<string>("");

  const load = useCallback(
    async (force: boolean) => {
      if (!projectId) {
        setState({ kind: "no-project" });
        return;
      }
      if (force || !lastStamp.current) setState({ kind: "loading" });
      try {
        const snap = await loadProjectSnapshot(projectId);
        if (!force && snap.stamp === lastStamp.current) return;
        const plan = planPreview(snap.files, snap.generatedCode);
        if (plan.kind === "empty") {
          lastStamp.current = snap.stamp;
          setState({ kind: "empty", title: snap.title });
          return;
        }
        if (plan.kind === "html") {
          lastStamp.current = snap.stamp;
          setState({ kind: "ready", html: plan.html, title: snap.title, source: plan.source, stamp: snap.stamp });
          return;
        }
        setState({ kind: "loading", note: "Montando o app React no navegador…" });
        try {
          const { bundleProject } = await import("@/lib/vibePreview/bundle");
          const out = await bundleProject(snap.files, plan.moduleEntries);
          lastStamp.current = snap.stamp;
          setState({ kind: "ready", html: applyBundle(plan, out), title: snap.title, source: "vault", stamp: snap.stamp });
        } catch (e) {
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
      if (text) previewErrorStore.add(text, "preview");
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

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

      <div className="relative min-h-0 flex-1">
        {state.kind === "no-project" && (
          <Centered>
            <p className="text-xs">Abra um projeto ou uma conversa para ver o app aqui.</p>
          </Centered>
        )}
        {state.kind === "loading" && (
          <Centered>
            <Loader2 className="h-5 w-5 animate-spin opacity-60" />
            <p className="text-xs">{state.note ?? "Carregando o app…"}</p>
          </Centered>
        )}
        {state.kind === "empty" && (
          <Centered>
            <p className="text-xs">Este projeto ainda não tem arquivos. Peça ao agente para criar o app e ele aparece aqui.</p>
          </Centered>
        )}
        {state.kind === "error" && (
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
        {state.kind === "ready" && (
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
      </div>
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-muted-foreground/70">{children}</div>;
}

export default VibeInstantPreview;
