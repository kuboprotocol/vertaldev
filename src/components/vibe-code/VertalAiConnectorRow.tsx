import { useEffect, useState } from "react";
import { Sparkles, CheckCircle2, Circle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { surfaceCard, surfaceCardConnected } from "@/components/vibe-code/surface";
import { vertalAiConnectorApi, vertalAiConnectorUiEnabled } from "@/lib/vertalAiConnector";

/**
 * VERTAL_AI_PANEL (07/12/2026): o painel CONNECTORS do Vibe Code não listava a Vertal AI. Esta linha aparece só com
 * VITE_VERTAL_AI_CONNECTOR ligado E a conta liberada no servidor (status.allowed, flag + allowlist do conector).
 * Mostra se a IA do projeto está ativa e ativa com um clique (mesma chamada idempotente do cartão "Ativar Vertal AI").
 */
export function VertalAiConnectorRow({ projectId }: { projectId?: string }) {
  const [state, setState] = useState<{ allowed: boolean; active: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!vertalAiConnectorUiEnabled()) return;
    let alive = true;
    vertalAiConnectorApi
      .status(projectId ?? null)
      .then((s) => {
        if (alive) setState({ allowed: s.allowed !== false, active: !!s.active });
      })
      .catch(() => {
        if (alive) setState(null);
      });
    return () => {
      alive = false;
    };
  }, [projectId]);

  if (!state?.allowed) return null;

  const activate = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await vertalAiConnectorApi.activate(projectId ?? null);
      setState({ allowed: true, active: !!r.active });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não consegui ativar agora.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`flex items-start gap-3 p-3 ${surfaceCard} ${state.active ? surfaceCardConnected : ""}`} data-testid="vertal-ai-connector-row">
      <Sparkles className="h-4 w-4 mt-0.5 text-primary shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">Vertal AI</span>
          {state.active ? <CheckCircle2 className="h-3.5 w-3.5 text-primary" /> : <Circle className="h-3.5 w-3.5 text-muted-foreground" />}
        </div>
        <p className="text-xs text-muted-foreground leading-snug">
          {state.active ? "AI for this app is on. The key stays in the Vault, never in the code." : "AI for your app with one click. Usage comes from your Vertal credits."}
        </p>
        {error && <p className="text-xs text-destructive mt-1">{error}</p>}
      </div>
      {!state.active && (
        <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={busy} onClick={() => void activate()}>
          {busy ? "…" : "Turn on"}
        </Button>
      )}
    </div>
  );
}

export default VertalAiConnectorRow;
