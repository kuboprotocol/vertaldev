/**
 * Input Universal (UNIVERSAL_INPUT; ver docs/VERTAL-INPUT-UNIVERSAL.md).
 *
 * Um único campo multimodal (texto, imagens, arquivos, áudio, vídeo, voz). O cliente pede; a Vertal interpreta,
 * mostra o plano dos agentes com a estimativa de créditos, executa com os conectores e entrega tudo aqui.
 * A tela nunca mostra modelo, provedor, API ou função: só capacidades, progresso e resultados.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Check, Copy, Download, ExternalLink, Loader2, Mic, MicOff, Paperclip, RotateCcw, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import {
  agentName,
  buildPlan,
  CONNECTORS,
  createExecutors,
  getConnector,
  interpret,
  loadSettings,
  readLocalHistory,
  runPlan,
  runProbes,
  saveLocalRun,
  saveRemoteRun,
  summarizeRun,
  type Attachment,
  kindOf,
  type ExecutionPlan,
  type InvokeFn,
  type ProbeResults,
  type RunRecord,
  type StepResult,
  type TableClient,
  type ToolTarget,
  type UniversalSettings,
  EMPTY_SETTINGS,
} from '@/lib/universalInput';
import type { ConnectorErrorCode } from '@/lib/universalInput/orchestrator';
import { COPY, uiLang } from './copy';

export interface OpenToolRequest {
  target: ToolTarget | 'builder' | 'builder_app';
  prompt: string;
  attachments: Attachment[];
}

interface Props {
  /** Abre uma ferramenta existente do Painel Criativo (camada de compatibilidade). */
  onOpenTool: (req: OpenToolRequest) => void;
  /** Créditos do cliente, quando a página já sabe. */
  creditsAvailable?: number;
  /** Injetáveis para testes. */
  invoke?: InvokeFn;
  table?: TableClient;
}

const ACCEPT = 'image/*,audio/*,video/*,.pdf,.doc,.docx,.odt,.rtf,.txt,.md,.csv,.xlsx,.xls,.ods,.pptx,.odp,.json';

/** Reconhecimento de voz do navegador (Web Speech API), sem servidor. */
interface SpeechResultList {
  length: number;
  [i: number]: { 0?: { transcript?: string } };
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: SpeechResultList }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type SpeechCtor = new () => SpeechRecognitionLike;

const defaultInvoke: InvokeFn = (fn, options) => supabase.functions.invoke(fn, options as never) as never;

export function UniversalInput({ onOpenTool, creditsAvailable, invoke = defaultInvoke, table = supabase as unknown as TableClient }: Props) {
  const lang = useMemo(uiLang, []);
  const t = COPY[lang];
  const [request, setRequest] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [plan, setPlan] = useState<ExecutionPlan | null>(null);
  const [results, setResults] = useState<StepResult[]>([]);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [probes, setProbes] = useState<ProbeResults>({});
  const [settings, setSettings] = useState<UniversalSettings>(EMPTY_SETTINGS);
  const [history, setHistory] = useState<RunRecord[]>(() => readLocalHistory());
  const [listening, setListening] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    let alive = true;
    runProbes(invoke).then((p) => alive && setProbes(p)).catch(() => alive && setProbes({ audio: false, video_ai: false, avatar: false }));
    loadSettings(table).then((s) => alive && setSettings(s));
    return () => {
      alive = false;
    };
  }, [invoke, table]);

  const speechSupported = typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

  const toggleMic = () => {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = lang === 'pt' ? 'pt-BR' : lang === 'es' ? 'es-ES' : 'en-US';
    rec.interimResults = false;
    rec.onresult = (e) => {
      const said = Array.from({ length: e.results.length }, (_, i) => e.results[i]?.[0]?.transcript ?? '').join(' ').trim();
      if (said) setRequest((prev) => (prev ? `${prev} ${said}` : said));
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const next: Attachment[] = Array.from(files).slice(0, 10).map((f, i) => ({
      id: `${Date.now()}-${i}`,
      name: f.name,
      kind: kindOf(f),
      file: f,
      previewUrl: f.type.startsWith('image/') ? URL.createObjectURL(f) : undefined,
    }));
    setAttachments((prev) => [...prev, ...next].slice(0, 10));
  };

  const makePlan = useCallback(() => {
    const text = request.trim();
    if (!text && attachments.length === 0) return;
    const interp = interpret(text || attachments.map((a) => a.name).join(', '), attachments);
    setPlan(buildPlan(interp, { probes, overrides: settings.connectors, disabledAgents: settings.disabledAgents }));
    setResults([]);
    setFinished(false);
  }, [request, attachments, probes, settings]);

  const reset = () => {
    setPlan(null);
    setResults([]);
    setFinished(false);
  };

  const openStep = async (target: OpenToolRequest['target']) => {
    const prompt = plan?.interpretation.request ?? request;
    try {
      await navigator.clipboard?.writeText(prompt);
      toast.success(t.copied);
    } catch {
      // Sem permissão de área de transferência: a ferramenta abre mesmo assim.
    }
    onOpenTool({ target, prompt, attachments });
  };

  const execute = async () => {
    if (!plan || running) return;
    setRunning(true);
    const startedAt = new Date().toISOString();
    const base: RunRecord = {
      id: plan.id,
      request: plan.interpretation.request,
      lang: plan.interpretation.lang,
      createdAt: startedAt,
      plan: { ...plan, interpretation: { ...plan.interpretation } },
      results: [],
      status: 'running',
      creditsCharged: 0,
    };
    const remote = await saveRemoteRun(table, base);
    const executors = createExecutors({ invoke });
    const final = await runPlan(plan, { executors, attachments, onUpdate: setResults });
    const summary = summarizeRun(final);
    const record: RunRecord = { ...base, results: final, status: summary.status, creditsCharged: summary.creditsCharged, finishedAt: new Date().toISOString() };
    setHistory(saveLocalRun(record));
    if (remote.ok) await saveRemoteRun(table, record, remote.id);
    setRunning(false);
    setFinished(true);
  };

  const resultOf = (id: string) => results.find((r) => r.stepId === id);
  const autoSteps = plan?.steps.filter((s) => s.mode === 'auto') ?? [];
  const openSteps = plan?.steps.filter((s) => s.mode === 'open') ?? [];
  const missingImage = openSteps.some((s) => getConnector(s.connectorIds[0])?.requiresAttachment === 'image') && !attachments.some((a) => a.kind === 'image');
  const notEnough = typeof creditsAvailable === 'number' && plan ? plan.estimatedCredits > creditsAvailable : false;

  return (
    <section aria-labelledby="universal-input-title" className="rounded-3xl border border-white/[0.08] bg-gradient-to-br from-primary/[0.08] via-card/60 to-card/40 p-4 sm:p-6">
      <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-primary/80">{t.eyebrow}</p>
      <h2 id="universal-input-title" className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{t.title}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t.subtitle}</p>

      {!plan && (
        <div className="mt-5">
          <div className="rounded-2xl border border-white/[0.1] bg-background/60 p-3 focus-within:border-primary/50">
            <label htmlFor="universal-input-text" className="sr-only">{t.title}</label>
            <textarea
              id="universal-input-text"
              value={request}
              onChange={(e) => setRequest(e.target.value.slice(0, 4000))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) makePlan();
              }}
              rows={3}
              placeholder={t.placeholder}
              className="w-full resize-none bg-transparent text-[15px] leading-relaxed outline-none placeholder:text-muted-foreground/70"
            />
            {attachments.length > 0 && (
              <ul className="mb-2 flex flex-wrap gap-2" aria-label={t.attach}>
                {attachments.map((a) => (
                  <li key={a.id} className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-card/60 py-1 pl-1 pr-2 text-xs">
                    {a.previewUrl ? <img src={a.previewUrl} alt="" className="h-7 w-7 rounded object-cover" /> : <Paperclip className="ml-1 h-3.5 w-3.5" aria-hidden />}
                    <span className="max-w-[140px] truncate">{a.name}</span>
                    <button type="button" aria-label={`${t.edit}: ${a.name}`} onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== a.id))}>
                      <X className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-center gap-2">
              <input ref={fileRef} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} data-testid="universal-file" />
              <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center gap-1.5 rounded-full border border-white/[0.1] px-3 py-1.5 text-xs text-foreground/80 hover:bg-white/[0.04]">
                <Paperclip className="h-3.5 w-3.5" aria-hidden /> {t.attach}
              </button>
              {speechSupported && (
                <button type="button" onClick={toggleMic} aria-pressed={listening} className="flex items-center gap-1.5 rounded-full border border-white/[0.1] px-3 py-1.5 text-xs text-foreground/80 hover:bg-white/[0.04]">
                  {listening ? <MicOff className="h-3.5 w-3.5" aria-hidden /> : <Mic className="h-3.5 w-3.5" aria-hidden />} {listening ? t.micStop : t.mic}
                </button>
              )}
              <button
                type="button"
                onClick={makePlan}
                disabled={!request.trim() && attachments.length === 0}
                className="ml-auto flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition disabled:opacity-40"
              >
                {t.send} <ArrowUp className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {t.examples.map((ex) => (
              <button key={ex} type="button" onClick={() => setRequest(ex)} className="rounded-full border border-white/[0.08] bg-card/40 px-3 py-1 text-xs text-muted-foreground hover:text-foreground">
                {ex}
              </button>
            ))}
          </div>
          {history.length > 0 && (
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer text-muted-foreground">{t.history}</summary>
              <ul className="mt-2 space-y-1">
                {history.slice(0, 5).map((h) => (
                  <li key={h.id}>
                    <button type="button" className="w-full truncate text-left text-foreground/80 hover:text-foreground" onClick={() => setRequest(h.request)}>
                      {h.request}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {plan && (
        <div className="mt-5 space-y-4" data-testid="universal-plan">
          <div className="rounded-2xl border border-white/[0.08] bg-background/50 p-4">
            <p className="text-sm text-muted-foreground">“{plan.interpretation.request}”</p>
            <h3 className="mt-3 text-base font-semibold">{finished || running ? t.results : t.planTitle}</h3>
            {!running && !finished && <p className="text-xs text-muted-foreground">{t.planHint}</p>}
            <ol className="mt-3 space-y-2">
              {autoSteps.map((s) => {
                const c = getConnector(s.connectorIds[0]);
                const r = resultOf(s.id);
                const state = r?.state ?? 'waiting';
                return (
                  <li key={s.id} className="rounded-xl border border-white/[0.06] bg-card/40 p-3" data-testid="universal-step">
                    <div className="flex items-center gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                        {state === 'running' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : state === 'done' ? <Check className="h-4 w-4" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">
                          {c?.name[lang]}
                          {s.total > 1 ? ` · ${s.index}/${s.total}` : ''}
                        </p>
                        <p className="text-xs text-muted-foreground">{agentName(s.agent, lang)}{s.estimatedCredits ? ` · ${t.estimate(s.estimatedCredits).replace(/^.*?: /, '')}` : ''}</p>
                      </div>
                      {(running || finished) && <span className="text-xs text-muted-foreground">{t.state[state]}</span>}
                    </div>
                    {r?.state === 'failed' && <p className="mt-2 text-xs text-destructive">{t.errors[(r.message as ConnectorErrorCode) ?? 'failed'] ?? t.errors.failed}</p>}
                    {r?.output && <StepOutputView output={r.output} copyLabel={t.copy} downloadLabel={t.download} />}
                  </li>
                );
              })}
              {openSteps.map((s) => {
                const c = getConnector(s.connectorIds[0]);
                const target = c?.id === 'site_builder' ? (/\b(app|aplicativo|aplicacion)\b/i.test(plan.interpretation.request) ? 'builder_app' : 'builder') : c?.tool;
                return (
                  <li key={s.id} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-card/40 p-3" data-testid="universal-open-step">
                    <ExternalLink className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{c?.name[lang]}</p>
                      <p className="text-xs text-muted-foreground">{c?.requiresAttachment === 'image' && missingImage ? t.attachmentNeeded : t.openHint}</p>
                    </div>
                    {target && (
                      <button type="button" onClick={() => openStep(target)} className="rounded-full border border-primary/40 px-3 py-1 text-xs font-medium text-primary hover:bg-primary/10">
                        {t.open}
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
            {plan.pending.length > 0 && (
              <div className="mt-3 rounded-xl border border-dashed border-white/[0.12] p-3" data-testid="universal-pending">
                <p className="text-sm font-medium">{t.pendingTitle}</p>
                <ul className="mt-1 text-xs text-muted-foreground">
                  {plan.pending.map((p) => {
                    const c = CONNECTORS.find((x) => x.capability === p.capability);
                    return <li key={p.capability}>{c ? `${c.name[lang]} · ${c.description[lang]}` : p.capability}</li>;
                  })}
                </ul>
                <p className="mt-1 text-xs text-muted-foreground">{t.pendingHint}</p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!running && !finished && autoSteps.length > 0 && (
              <button type="button" onClick={execute} disabled={notEnough} className="flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-40">
                <Sparkles className="h-4 w-4" aria-hidden /> {t.run}
              </button>
            )}
            {!running && (
              <button type="button" onClick={reset} className="flex items-center gap-2 rounded-full border border-white/[0.12] px-4 py-2 text-sm">
                <RotateCcw className="h-4 w-4" aria-hidden /> {finished ? t.newRequest : t.edit}
              </button>
            )}
            {!finished && autoSteps.length > 0 && <span className="text-xs text-muted-foreground">{t.estimate(plan.estimatedCredits)}</span>}
            {notEnough && !running && !finished && <span className="text-xs text-destructive">{t.errors.insufficient_credits}</span>}
          </div>
        </div>
      )}
    </section>
  );
}

function StepOutputView({ output, copyLabel, downloadLabel }: { output: NonNullable<StepResult['output']>; copyLabel: string; downloadLabel: string }) {
  return (
    <div className="mt-3 space-y-3">
      {output.title && <p className="text-sm font-semibold">{output.title}</p>}
      {output.images && output.images.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {output.images.map((src) => (
            <a key={src} href={src} target="_blank" rel="noreferrer noopener" download className="group relative block overflow-hidden rounded-lg border border-white/[0.06]">
              <img src={src} alt="" loading="lazy" className="aspect-square w-full object-cover" />
              <span className="absolute bottom-1 right-1 flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white opacity-0 group-hover:opacity-100">
                <Download className="h-3 w-3" aria-hidden /> {downloadLabel}
              </span>
            </a>
          ))}
        </div>
      )}
      {output.audio?.map((a) => (
        <figure key={a.url} className="space-y-1">
          {a.title && <figcaption className="text-xs text-muted-foreground">{a.title}</figcaption>}
          <audio controls src={a.url} className="w-full" preload="none" />
        </figure>
      ))}
      {output.text && (
        <div className="relative rounded-lg bg-background/60 p-3">
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{output.text}</p>
          <button type="button" onClick={() => navigator.clipboard?.writeText(output.text ?? '')} className="mt-2 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <Copy className="h-3 w-3" aria-hidden /> {copyLabel}
          </button>
        </div>
      )}
      {output.links?.map((l) => (
        <a key={l.url} href={l.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-sm text-primary underline-offset-2 hover:underline">
          <Download className="h-4 w-4" aria-hidden /> {l.label}
        </a>
      ))}
    </div>
  );
}

export default UniversalInput;
