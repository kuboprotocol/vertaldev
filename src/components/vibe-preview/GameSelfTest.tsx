// VIBE_GAME_KIT v2 (2026-12-09): self-test do jogo no Preview instantâneo.
// Para jogos do Vertal Game Kit 3D, abre uma segunda cópia invisível do jogo (frame "vgk-selftest") que joga a história
// inteira sozinha e mostra o resultado num selo: "Self-test: 12/12 capítulos ✓" ou onde parou. O que der errado vai para
// "Corrigir erros um a um" (mesma fila do Preview), então o agente conserta com um clique.
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Gamepad2, Loader2, TriangleAlert } from "lucide-react";
import { normalizePreviewMessage, previewErrorStore } from "@/lib/vibeReview/previewErrors";
import { supabase } from "@/integrations/supabase/client";
/** Mesmo sandbox do Preview (sem allow-same-origin). */
const SANDBOX = "allow-scripts allow-forms allow-popups allow-modals allow-downloads";

/** v3.6 AI Director / Auto-QA: problems the engine saw in the frames (and up to one small JPEG per chapter). */
export interface SelfTestQa { version: number; issues: Array<{ kind: string; chapter: string; who?: string; text: string; severity?: string }>; shots: Array<{ chapter: string; label: string; image: string; context?: Record<string, unknown> }>; notes?: Array<{ kind: string; chapter: string; who?: string; text: string }>; skipped?: number }
export interface SelfTestResult { type: "vgk-selftest"; ok: boolean; finished: boolean; chapters: number; reached: number; seconds: number; errors: string[]; qa?: SelfTestQa }
export interface VisionState { running: boolean; problems: number; checked: number; error?: string; notes?: number; model?: string }
/** v3.6.1: one vision finding; auto=false (unsure or minor) is listed but never sent to "Corrigir erros" by itself. */
export interface VisionProblem { text: string; auto?: boolean; confidence?: number }

/** v3.6: sends the self-test frames to the Vertal Visão check (creative-router "game_qa"); free, daily quota per user. */
export async function runVisionQa(shots: SelfTestQa["shots"]): Promise<{ ok: true; checked: number; problems: VisionProblem[]; model?: string } | { ok: false; error: string }> {
  const { data, error } = await supabase.functions.invoke("creative-router", { body: { tool: "game_qa", game: { shots: shots.slice(0, 12) } } });
  const d = (data ?? {}) as { ok?: boolean; checked?: number; problems?: VisionProblem[]; error?: string; models?: { names?: string[] } };
  if (error || d.ok !== true) return { ok: false, error: d.error ?? "unavailable" };
  return { ok: true, checked: Number(d.checked ?? 0), problems: Array.isArray(d.problems) ? d.problems : [], model: d.models?.names?.join(", ") || undefined };
}
/** v3.6.1: only confident, clearly-broken vision findings go to "Corrigir erros" (older servers without "auto" = all). */
export function autoVisionProblems(list: VisionProblem[]): VisionProblem[] { return list.filter((p) => p?.text && p.auto !== false); }

/** Auto-QA label: what the director (and the vision check) found. */
export function autoQaLabel(r: SelfTestResult | null, v: VisionState | null): string {
  if (!r?.qa) return "";
  const n = r.qa.issues.length + (v?.problems ?? 0);
  if (v?.running) return `Auto-QA: olhando ${r.qa.shots.length} cena(s)…`;
  return n ? `Auto-QA: ${n} problema(s) de cena → Corrigir erros` : `Auto-QA: cenas ok${v && v.checked ? ` (${v.checked} vistas)` : ""}`;
}

/** HTML de um jogo do kit (o motor registra o self-test)? */
export function isKitGameHtml(html: string): boolean { return html.includes("vgk-selftest") && /vgk-(canvas|hud)/.test(html); }

export function selfTestLabel(r: SelfTestResult | null, running: boolean): string {
  if (running) return "Self-test: jogando sozinho…";
  if (!r) return "";
  if (r.ok) return `Self-test: ${r.reached}/${r.chapters} capítulos ✓ (${Math.round(r.seconds)} s)`;
  if (r.finished) return `Self-test: terminou com ${r.errors.length} erro(s) → Corrigir erros`;
  return `Self-test: parou no capítulo ${r.reached} de ${r.chapters} → Corrigir erros`;
}

export function GameSelfTest({ html, stamp }: { html: string; stamp: string }) {
  const ref = useRef<HTMLIFrameElement | null>(null);
  const [result, setResult] = useState<SelfTestResult | null>(null);
  const [running, setRunning] = useState(true);
  const [vision, setVision] = useState<VisionState | null>(null);
  useEffect(() => { setResult(null); setRunning(true); setVision(null); const t = setTimeout(() => setRunning(false), 180_000); return () => clearTimeout(t); }, [stamp]);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!ref.current || e.source !== ref.current.contentWindow) return;
      const d = e.data as SelfTestResult | null;
      if (d && d.type === "vgk-selftest") {
        setResult(d); setRunning(false);
        // v3.6 Auto-QA: scene problems go to "Corrigir erros" (the agent fixes them in src/game/*), then the vision check
        for (const i of d.qa?.issues ?? []) if (i?.text && i.severity !== "low") previewErrorStore.add(i.text, "preview");
        const shots = d.qa?.shots ?? [];
        if (shots.length) {
          setVision({ running: true, problems: 0, checked: 0 });
          void runVisionQa(shots).then((v) => {
            if (!v.ok) { setVision({ running: false, problems: 0, checked: 0, error: v.error }); return; }
            const auto = autoVisionProblems(v.problems);
            for (const p of auto) previewErrorStore.add(p.text, "preview");
            setVision({ running: false, problems: auto.length, checked: v.checked, notes: v.problems.length - auto.length, model: v.model });
          });
        }
        return;
      }
      const text = normalizePreviewMessage(e.data);
      if (text && /\[(selftest|playtest|game data)\]/.test(text)) previewErrorStore.add(text, "preview");
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  const label = selfTestLabel(result, running);
  const qaLabel = autoQaLabel(result, vision);
  const qaBad = !!result?.qa && (result.qa.issues.length > 0 || (vision?.problems ?? 0) > 0);
  const Icon = running ? Loader2 : result?.ok ? CheckCircle2 : result ? TriangleAlert : Gamepad2;
  return (
    <>
      {running && (
        <iframe key={stamp} ref={ref} name="vgk-selftest" srcDoc={html.replace(/[?&]q=\w+/, "")} title="Self-test do jogo" aria-hidden tabIndex={-1}
          sandbox={SANDBOX} style={{ position: "absolute", left: -10000, top: 0, width: 320, height: 180, opacity: 0, pointerEvents: "none" }} />
      )}
      {label && (
        <div className={`pointer-events-none absolute bottom-2 left-2 z-10 flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] backdrop-blur ${result && !result.ok ? "border-amber-400/40 bg-amber-950/60 text-amber-200" : "border-emerald-400/30 bg-black/60 text-emerald-200"}`}>
          <Icon className={`h-3 w-3 ${running ? "animate-spin" : ""}`} /> {label}
        </div>
      )}
      {qaLabel && (
        <div className={`pointer-events-none absolute bottom-9 left-2 z-10 flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] backdrop-blur ${qaBad ? "border-amber-400/40 bg-amber-950/60 text-amber-200" : "border-sky-400/30 bg-black/60 text-sky-200"}`} data-testid="vgk-autoqa">
          {vision?.running ? <Loader2 className="h-3 w-3 animate-spin" /> : qaBad ? <TriangleAlert className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />} {qaLabel}
        </div>
      )}
    </>
  );
}
