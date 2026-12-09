// VIBE_GAME_KIT v2 (2026-12-09): self-test do jogo no Preview instantâneo.
// Para jogos do Vertal Game Kit 3D, abre uma segunda cópia invisível do jogo (frame "vgk-selftest") que joga a história
// inteira sozinha e mostra o resultado num selo: "Self-test: 12/12 capítulos ✓" ou onde parou. O que der errado vai para
// "Corrigir erros um a um" (mesma fila do Preview), então o agente conserta com um clique.
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Gamepad2, Loader2, TriangleAlert } from "lucide-react";
import { normalizePreviewMessage, previewErrorStore } from "@/lib/vibeReview/previewErrors";
/** Mesmo sandbox do Preview (sem allow-same-origin). */
const SANDBOX = "allow-scripts allow-forms allow-popups allow-modals allow-downloads";

export interface SelfTestResult { type: "vgk-selftest"; ok: boolean; finished: boolean; chapters: number; reached: number; seconds: number; errors: string[] }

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
  useEffect(() => { setResult(null); setRunning(true); const t = setTimeout(() => setRunning(false), 180_000); return () => clearTimeout(t); }, [stamp]);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!ref.current || e.source !== ref.current.contentWindow) return;
      const d = e.data as SelfTestResult | null;
      if (d && d.type === "vgk-selftest") { setResult(d); setRunning(false); return; }
      const text = normalizePreviewMessage(e.data);
      if (text && /\[(selftest|playtest|game data)\]/.test(text)) previewErrorStore.add(text, "preview");
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  const label = selfTestLabel(result, running);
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
    </>
  );
}
