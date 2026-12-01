import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Download, Pause, Power, PowerOff, Smartphone, Wifi } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import {
  activationTarget,
  DEFAULT_VERTAL_NODE_ANDROID_URL,
  detectNodePlatform,
  VERTAL_NODE_CONSENT_VERSION,
  type NodePlatform,
} from "@/lib/vertalNode";
import { getEmbeddedNodeBridge, type EmbeddedNodeBridge, type EmbeddedNodeState } from "@/lib/vertalNodeEmbedded";
import { installGuideEnabled } from "@/lib/vertalNodeInstallGuide";
import VertalNodeInstallGuide from "@/components/shortlinks/VertalNodeInstallGuide";

/** Resposta de `vertal-node-heartbeat?action=summary`. */
export interface NodeSummary {
  daily_credits: number;
  total_credits: number;
  active_days: number;
  credited_today: boolean;
  devices: {
    device_id: string;
    platform: string;
    provider?: string;
    opted_in: boolean;
    running: boolean;
    last_seen_at: string;
  }[];
  /** Último aceite/revogação feito pelo botão "Accept & activate" (null = nunca). */
  consent?: { accepted: boolean; consent_version: string; at: string } | null;
}

type Step = "idle" | "consent" | "saving" | "done";

/**
 * Fase do card com o SDK embutido. Uma mensagem transitória (ex.: "Accepted. Sharing starts in a
 * moment.") vale só para a fase em que foi escrita e some na próxima mudança de fase.
 */
export type NodePhase = "web" | "unknown" | "off" | "paused" | "starting" | "on";
export function nodePhase(hasBridge: boolean, s: EmbeddedNodeState | null): NodePhase {
  if (!hasBridge) return "web";
  if (!s) return "unknown";
  if (s.optedIn !== true) return "off";
  if (s.paused === true) return "paused";
  return s.running === true ? "on" : "starting";
}

/** Releituras de status() depois de ATIVAR / Pausar / Desativar (o serviço sobe/para com atraso). */
export const STATUS_REFRESH_MS = [1500, 5000] as const;

function envUrl(v: unknown): string | null {
  return typeof v === "string" && /^https:\/\//.test(v.trim()) ? v.trim() : null;
}

/** Nome do parceiro no rodapé (VITE_VERTAL_NODE_PARTNER). Vazio = rodapé escondido. */
function envText(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, 60) : null;
}

/**
 * "Ganhe compartilhando internet": marca Vertal Node, independente do SDK de banda usado no app.
 * O nome do fornecedor do SDK aparece só na tela de consentimento do próprio SDK, dentro do app
 * (exigência dos termos de cada parceiro). Links de download vêm do env e somem quando não configurados.
 * O rodapé discreto "Parceiro: …" só aparece quando VITE_VERTAL_NODE_PARTNER está definido.
 */
export default function VertalNodeCard({
  desktopUrl = envUrl(import.meta.env.VITE_VERTAL_NODE_DESKTOP_URL),
  androidUrl = envUrl(import.meta.env.VITE_VERTAL_NODE_ANDROID_URL) ?? DEFAULT_VERTAL_NODE_ANDROID_URL,
  partner = envText(import.meta.env.VITE_VERTAL_NODE_PARTNER),
  platform,
  openUrl = (url: string) => window.location.assign(url),
  embedded,
  installGuide = installGuideEnabled(),
}: {
  desktopUrl?: string | null;
  androidUrl?: string | null;
  partner?: string | null;
  /** Plataforma do aparelho (testes); padrão = detectada pelo user agent. */
  platform?: NodePlatform;
  /** Navegação para o app/download (testes). */
  openUrl?: (url: string) => void;
  /**
   * SDK embutido no app nativo (Capacitor Android / Electron). Padrão: detectado, e só com
   * VITE_VERTAL_NODE_EMBEDDED_SDK=true. null = sempre o fluxo do app separado.
   */
  embedded?: EmbeddedNodeBridge | null;
  /** Guia "Como instalar no Android" abaixo do download. Padrão: VITE_VERTAL_NODE_INSTALL_GUIDE=true. */
  installGuide?: boolean;
}) {
  const [summary, setSummary] = useState<NodeSummary | null>(null);
  const [step, setStep] = useState<Step>("idle");
  const device = useMemo(() => platform ?? detectNodePlatform(), [platform]);
  const bridge = useMemo(() => (embedded === undefined ? getEmbeddedNodeBridge() : embedded), [embedded]);
  const [local, setLocalState] = useState<EmbeddedNodeState | null>(null);
  // Último estado pedido (antes do render), para carimbar a fase de cada mensagem no momento em que é escrita.
  const localRef = useRef<EmbeddedNodeState | null>(null);
  const setLocal = useCallback((s: EmbeddedNodeState | null) => {
    localRef.current = s;
    setLocalState(s);
  }, []);
  const [noticeState, setNoticeState] = useState<{ text: string; phase: NodePhase } | null>(null);
  const setNotice = useCallback(
    (text: string | null) =>
      setNoticeState(text ? { text, phase: nodePhase(!!bridge, localRef.current) } : null),
    [bridge],
  );
  const phase = nodePhase(!!bridge, local);
  const notice = noticeState && noticeState.phase === phase ? noticeState.text : null;
  useEffect(() => {
    // Mudou a fase (ex.: "starting" -> "on"): a mensagem antiga não volta se a fase oscilar.
    setNoticeState((prev) => (prev && prev.phase !== phase ? null : prev));
  }, [phase]);
  const [busy, setBusy] = useState(false);

  // O estado devolvido por activate()/pause()/optOut() pode chegar antes do serviço do SDK subir ou
  // parar (visto no emulador: optOut() -> running:true; activate() -> running:false). Por isso o card
  // relê status() logo depois de cada ação (1,5 s e 5 s) e quando o app volta para a frente.
  const alive = useRef(true);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const readStatus = useCallback(() => {
    if (!bridge) return;
    bridge
      .status()
      .then((s) => {
        if (alive.current) setLocal(s);
      })
      .catch(() => {});
  }, [bridge, setLocal]);
  const scheduleRefresh = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = STATUS_REFRESH_MS.map((ms) => setTimeout(readStatus, ms));
  }, [readStatus]);

  useEffect(() => {
    alive.current = true;
    if (!bridge) return;
    readStatus();
    const onVisible = () => {
      if (document.visibilityState === "visible") readStatus();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive.current = false;
      timers.current.forEach(clearTimeout);
      timers.current = [];
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [bridge, readStatus]);

  /** Ligado de verdade: aceito, serviço rodando e não pausado. */
  const isOn = local?.optedIn === true && local.running === true && local.paused !== true;

  const refresh = useCallback(async () => {
    try {
      const { data, error } = await supabase.functions.invoke(
        "vertal-node-heartbeat?action=summary",
        { method: "GET" },
      );
      if (!error && data) setSummary(data as NodeSummary);
    } catch {
      /* card continua útil sem o resumo */
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const activeDevices = summary?.devices.filter((d) => d.opted_in && d.running).length ?? 0;
  const accepted = summary?.consent?.accepted === true;

  /** Abre o app (Android), baixa o agente (computador) ou avisa que ainda não há app. */
  const launch = useCallback((): string | null => {
    const target = activationTarget(device, { androidUrl: androidUrl ?? DEFAULT_VERTAL_NODE_ANDROID_URL, desktopUrl });
    switch (target.kind) {
      case "android":
        openUrl(target.url);
        return "Opening Vertal Node… If it isn't installed, the download starts. Then accept the consent screen in the app to start sharing.";
      case "desktop":
        openUrl(target.url);
        return "Downloading Vertal Node for your computer. Open it and sign in to start sharing.";
      case "desktop_unavailable":
        return "The computer app isn't available for download yet. Use the Android app for now.";
      default:
        return "Vertal Node isn't available for iPhone, iPad or this device yet.";
    }
  }, [androidUrl, desktopUrl, device, openUrl]);

  /** App nativo com o SDK embutido: consentimento do parceiro e serviço com notificação/bandeja. */
  const runEmbedded = useCallback(async (): Promise<string> => {
    if (!bridge) return "";
    setBusy(true);
    try {
      const r = await bridge.activate();
      setLocal(r);
      scheduleRefresh();
      if (r.diagnostic?.startsWith("auth_rejected")) {
        return `Sharing couldn't start: the partner rejected this app's key (${r.diagnostic.slice("auth_rejected:".length) || "unknown"}). It's a setup issue on our side, not your device.`;
      }
      if (!r.available) {
        return r.reason === "api_key_missing"
          ? "Sharing isn't available in this build of the app yet."
          : "Sharing couldn't start on this device.";
      }
      if (!r.accepted) return "You didn't accept the partner's terms, so nothing was turned on.";
      return r.running && !r.paused
        ? `Vertal Node is on. ${bridge.kind === "electron" ? "A tray icon" : "A notification"} shows while it's sharing; pause or turn it off here any time.`
        : "Accepted. Sharing starts in a moment.";
    } catch {
      return "Sharing couldn't start on this device.";
    } finally {
      setBusy(false);
    }
  }, [bridge, scheduleRefresh, setLocal]);

  const pauseEmbedded = useCallback(async () => {
    if (!bridge) return;
    setBusy(true);
    try {
      setLocal(await bridge.pause());
      setNotice("Paused. Nothing is shared until you activate again.");
    } catch {
      /* status segue o anterior */
    } finally {
      setBusy(false);
      scheduleRefresh();
    }
  }, [bridge, scheduleRefresh, setLocal, setNotice]);

  /** Desativar: opt-out no SDK e revogação gravada em vertal_node_consents (LGPD). */
  const optOutEmbedded = useCallback(async () => {
    if (!bridge) return;
    setBusy(true);
    try {
      setLocal(await bridge.optOut());
      const { data } = await supabase.functions.invoke("vertal-node-heartbeat?action=consent", {
        method: "POST",
        body: { action: "consent", accept: false, consent_version: VERTAL_NODE_CONSENT_VERSION, platform: device },
      });
      const consent = (data as { consent?: NodeSummary["consent"] } | null)?.consent;
      if (consent) setSummary((prev) => (prev ? { ...prev, consent } : prev));
      setNotice("Turned off. Your consent was withdrawn on this device.");
    } catch {
      setNotice("Turned off on this device.");
    } finally {
      setBusy(false);
      scheduleRefresh();
    }
  }, [bridge, device, scheduleRefresh, setLocal, setNotice]);

  const confirm = useCallback(async () => {
    setStep("saving");
    setNotice(null);
    let saved = false;
    try {
      const { data, error } = await supabase.functions.invoke("vertal-node-heartbeat?action=consent", {
        method: "POST",
        body: { action: "consent", accept: true, consent_version: VERTAL_NODE_CONSENT_VERSION, platform: device },
      });
      if (error) {
        const status = (error as { context?: Response }).context?.status;
        if (status === 401) {
          setStep("consent");
          setNotice("Sign in to activate Vertal Node.");
          return;
        }
      } else if (data && (data as { ok?: boolean }).ok) {
        saved = true;
        const consent = (data as { consent?: NodeSummary["consent"] }).consent ?? null;
        setSummary((prev) => (prev ? { ...prev, consent } : prev));
      }
    } catch {
      /* segue: o app ainda pede o consentimento do parceiro antes de ligar */
    }
    const msg = bridge ? await runEmbedded() : launch();
    setStep("done");
    setNotice(saved ? msg : `${msg ?? ""} (We couldn't save your choice right now; the app will ask again.)`.trim());
  }, [bridge, device, launch, runEmbedded, setNotice]);

  return (
    <Card className="rounded-2xl border-white/[0.06] bg-card/50" data-testid="vertal-node-card">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Wifi className="h-5 w-5 text-primary" />
          Earn by sharing your internet
        </CardTitle>
        <CardDescription>
          Install <span className="font-medium text-foreground">Vertal Node</span> on your computer
          or Android phone and earn {summary?.daily_credits ?? 2} credits for each active day.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-muted-foreground" data-testid="vertal-node-disclosure">
          With your permission, Vertal Node shares part of your unused internet connection through a
          network partner: your device becomes an exit node. Nothing turns on until you accept the
          partner's consent screen in the app, which shows its terms and privacy policy. You can turn
          it off at any time in the app.
        </p>

        <div className="grid grid-cols-2 gap-3" data-testid="vertal-node-stats">
          <div className="rounded-xl border border-border/60 bg-background/40 p-3">
            <p className="text-xs text-muted-foreground">Credits earned</p>
            <p className="text-lg font-semibold">{summary?.total_credits ?? 0}</p>
          </div>
          <div className="rounded-xl border border-border/60 bg-background/40 p-3">
            <p className="text-xs text-muted-foreground">Active days</p>
            <p className="text-lg font-semibold">{summary?.active_days ?? 0}</p>
          </div>
        </div>
        {summary && summary.devices.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {activeDevices > 0
              ? `${activeDevices} active device(s)${summary.credited_today ? " · today's credit received" : ""}`
              : "No device is sharing right now."}
          </p>
        )}

        {!bridge && (step === "consent" || step === "saving") ? (
          <div
            className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-3"
            role="region"
            aria-label="Vertal Node consent"
            data-testid="vertal-node-consent"
          >
            <p className="font-medium text-foreground">Before you activate</p>
            <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
              <li>
                Your device becomes an <span className="text-foreground">exit node</span>: verified business traffic
                from the network partner is routed through part of your unused internet connection.
              </li>
              <li>Vertal Node never reads your files, messages or browsing, and it only uses idle bandwidth.</li>
              <li>You can turn it off at any time in the app, and withdraw this consent whenever you want.</li>
              <li>
                We record your acceptance (date, version and device type) as proof of consent under Brazil's LGPD. See
                our{" "}
                <a href="/privacy" className="underline" target="_blank" rel="noopener noreferrer">
                  privacy policy
                </a>
                .
              </li>
            </ul>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                className="flex-1"
                onClick={confirm}
                disabled={step === "saving"}
                data-testid="vertal-node-confirm"
              >
                <CheckCircle2 className="mr-2 h-4 w-4" />
                {step === "saving" ? "Activating…" : "I agree, activate"}
              </Button>
              <Button
                variant="ghost"
                className="flex-1"
                onClick={() => {
                  setStep("idle");
                  setNotice(null);
                }}
                disabled={step === "saving"}
                data-testid="vertal-node-cancel"
              >
                Not now
              </Button>
            </div>
          </div>
        ) : (
          <Button
            className={
              bridge
                ? "h-14 w-full bg-gradient-to-r from-violet-600 to-fuchsia-500 text-lg font-bold tracking-wide text-white shadow-lg shadow-primary/30 hover:from-violet-500 hover:to-fuchsia-400"
                : "w-full"
            }
            disabled={busy || step === "saving" || (!!bridge && isOn)}
            onClick={async () => {
              if (bridge) {
                // App com o SDK embutido: um toque. Grava o aceite (LGPD) e abre a tela de
                // consentimento DO PARCEIRO por cima do app; nada liga sem o "Aceitar" dela.
                setNotice(null);
                if (accepted) setNotice(await runEmbedded());
                else await confirm();
              } else if (accepted) {
                setNotice(launch());
              } else {
                setNotice(null);
                setStep("consent");
              }
            }}
            data-testid="vertal-node-accept"
          >
            <Power className="mr-2 h-4 w-4" />
            {bridge
              ? isOn
                ? "ACTIVE ✓"
                : busy || step === "saving"
                  ? "Activating…"
                  : "ACTIVATE"
              : accepted
                ? "Open Vertal Node"
                : "Accept & activate"}
          </Button>
        )}
        {bridge && isOn && (
          <p className="text-center text-xs text-muted-foreground" data-testid="vertal-node-active-hint">
            Sharing on this device
          </p>
        )}
        {bridge && !isOn && (
          <p className="text-xs text-muted-foreground" data-testid="vertal-node-embedded-hint">
            Tap Activate, then tick the box and tap Accept on the partner screen that opens. Nothing turns on before that.
          </p>
        )}
        {bridge && local?.optedIn && step !== "consent" && (
          <div className="flex flex-col gap-2 sm:flex-row" data-testid="vertal-node-embedded-controls">
            <Button variant="outline" className="flex-1" onClick={pauseEmbedded} disabled={busy || !isOn} data-testid="vertal-node-pause">
              <Pause className="mr-2 h-4 w-4" />
              Pause
            </Button>
            <Button variant="ghost" className="flex-1" onClick={optOutEmbedded} disabled={busy} data-testid="vertal-node-optout">
              <PowerOff className="mr-2 h-4 w-4" />
              Turn off
            </Button>
          </div>
        )}
        {accepted && step !== "consent" && (
          <p className="text-xs text-muted-foreground" data-testid="vertal-node-accepted">
            You accepted sharing on this account. Turn it off any time {bridge ? "here" : "in the app"}.
          </p>
        )}
        {notice && (
          <p className="text-xs text-muted-foreground" role="status" data-testid="vertal-node-notice">
            {notice}
          </p>
        )}

        {bridge && (
          <p className="text-center text-xs text-muted-foreground" data-testid="vertal-node-standalone">
            Prefer a separate app?{" "}
            <a
              href={bridge.kind === "electron" ? (desktopUrl ?? androidUrl ?? DEFAULT_VERTAL_NODE_ANDROID_URL) : (androidUrl ?? DEFAULT_VERTAL_NODE_ANDROID_URL)}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              Download Vertal Node
            </a>
          </p>
        )}

        {!bridge && (desktopUrl || androidUrl) && (
          <div className="flex flex-col gap-2 sm:flex-row">
            {desktopUrl && (
              <Button asChild variant="outline" className="flex-1">
                <a href={desktopUrl} target="_blank" rel="noopener noreferrer" data-testid="vertal-node-desktop">
                  <Download className="mr-2 h-4 w-4" />
                  Download for computer
                </a>
              </Button>
            )}
            {androidUrl && (
              <Button asChild variant="outline" className="flex-1">
                <a href={androidUrl} target="_blank" rel="noopener noreferrer" data-testid="vertal-node-android">
                  <Smartphone className="mr-2 h-4 w-4" />
                  Download for Android
                </a>
              </Button>
            )}
          </div>
        )}

        {!bridge && androidUrl && installGuide && device !== "ios" && <VertalNodeInstallGuide partner={partner} />}

        {partner ? (
          <p
            className="pt-1 text-center text-[10px] leading-tight text-muted-foreground/60"
            data-testid="vertal-node-partner"
          >
            Partner: {partner}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
