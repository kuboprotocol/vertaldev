import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { takeChainHandoff } from "@/lib/chainStudio/handoff"; // CHAIN_STUDIO
import { notifyChainRefresh } from "@/lib/chainStudio/project"; // CHAIN_STUDIO: fim de cada execução → a aba da rede relê o projeto
import {
  Brain,
  FileCode2,
  FileEdit,
  GitCommit,
  Loader2,
  Plug,
  AlertCircle,
  CheckCircle2,
  Send,
  Square,
  Undo2,
  Eye,
  MessageSquare,
  ChevronRight,
  Bot,
  Rocket,
  Zap,
  BookmarkCheck,
  Gauge,
  Database,
  HelpCircle,
  ShieldCheck,
  MessagesSquare,
  Palette,
  ChevronDown,
  KeyRound,
  Sparkles,
  Bug,
  Terminal,
  ListChecks,
  FileDiff,
  Globe,
} from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Link } from "react-router-dom";
import { activitySteps, collectCodeFiles, replyOf, type CodeFile } from "@/lib/vibeCodeFiles";
import { VibeCodeBox } from "./VibeCodeBox";
import { VibeConnectorPanel } from "./VibeConnectorPanel";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { GlowPromptFrame } from "@/components/vibe-code/GlowPromptFrame";
import { surfaceCard } from "@/components/vibe-code/surface";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { VibeChatMessage, VibePlanRequest, VibePlanState, VibeStep, VibeStepKind } from "@/lib/vibeCodeAgentTypes";
import type { VibeConversationsApi } from "@/hooks/useVibeConversations";
import { VibeConversationList } from "./VibeConversationList";
import { VibeRequirementsCard } from "./VibeRequirementsCard";
import { VibeAuthKitButton } from "./VibeAuthKitButton";
import { authKitRequestFromPrefs, loadAuthKitPrefs, saveAuthKitPrefs, type AuthKitPrefs } from "@/lib/vertalAuthKit";
import { DomainBuyStepCard } from "@/components/domain-buy/DomainBuySlots"; // DOMAIN_BUY: cartão "compro o domínio pra você"
import { domainBuyAttachTimeZone } from "@/lib/domainBuy/timeZone"; // DOMAIN_BUY: fuso do navegador → moeda do país na oferta (o idioma não decide a moeda)
import { AgentPayStepCard } from "@/components/agent-pay/AgentPaySlots"; // AGENT_PAY: cartão do pedido do Vertal Agent Pay
import { VertalAiOfferCard } from "@/components/vertal-ai/VertalAiOfferCard";
import { VibeFixQueueCard } from "./VibeFixQueueCard";
import { VibePlanPanel } from "./VibePlanPanel";
import { VibeStagedChanges } from "./VibeStagedChanges";
import { hashText, SEVERITY_LABEL, type DevContext, type ReviewCommand, type ReviewFinding, type ReviewPayload } from "@/lib/vibeReview/engine";
import {
  currentFixItem,
  emptyFixQueue,
  fixQueueReducer,
  isQueueActive,
  prepareApply,
} from "@/lib/vibeReview/fixQueue";
import { matchSlashHints, parseSlashCommand, SLASH_COMMANDS } from "@/lib/vibeReview/slashCommands";
import { errorsFromMessages, previewErrorStore, usePreviewErrors } from "@/lib/vibeReview/previewErrors";
import { matchPlanSlashHints, parsePlanSlash, type ParsedPlanSlash } from "@/lib/vibePlan/planSlashCommands";
import { runAllDecision } from "@/lib/vibePlan/runAll";
import { createWriterLock, WriterBusyError } from "@/lib/vibePlan/writerLock";
import type { WriterKind } from "@/lib/vibePlan/engine";
import { askVertalChatFromVibe, delegateCardFromStep, delegateToGithub, GITHUB_COMMAND_HELP, GITHUB_CONNECTOR_ROUTE, insertDelegateAnswer, parseVibeGithubCommand, parseVibeNavigatorCommand, recordVibeExchange, type ChatDelegateResult } from "@/lib/chatAgent/vibeBridge";
import { VibeNavigatorCard } from "@/components/vibe-code/VibeNavigatorCard";
import { finishNavigatorCard, navigatorCardFromStep, navigatorReplyText, navigatorResultForAgent, navigatorStep, withNavigatorCard, type NavigatorCardData } from "@/lib/navigator/vibeCard";
import { currentTaskEvents, getNavigatorState, runNavigatorTask } from "@/lib/navigator/store";
import { useKycChatLangSync } from "@/lib/kyc/useKycChatLang"; // KYC no celular: idioma da conversa (flag)
import { useNavLang } from "@/lib/navigator/navLang"; // VIBE_UI_LANG: rótulos no idioma da conversa (flag; null = de sempre)
import { vibeActivityToggleLabel, vibeLangSourceMessages } from "@/lib/vibeConversationLang"; // VIBE_UI_LANG
import { vibeUiStrings } from "@/lib/vibeUiText"; // VIBE_UI_I18N: cabeçalho do agente no idioma do usuário
import { vibeApplyBarText, vibeUiLangOrApp } from "@/lib/vibeConversationLang"; // VIBE_APPLY_BAR: barra "Aplicar alterações" no idioma do usuário
import { useSchedulerUiLang } from "@/lib/chatScheduler/client"; // VIBE_APPLY_BAR: idioma do app (Ajustes → perfil → navegador)
import { NavigatorApprovalDialog } from "@/components/vertal-chat/NavigatorApprovalDialog";
import { GithubConfirmDialog } from "@/components/vibe-code/GithubConfirmDialog";
import { confirmGithubAction } from "@/lib/github/confirm";
import { isVibePostCommand, parseVibePostCommand, VIBE_POST_HELP } from "@/lib/socialPosts/vibeCommand"; // SOCIAL_POSTS: /postar
import { browserLoginTask, runSocial } from "@/lib/socialPosts/runSocial"; // SOCIAL_POSTS
import { useVibeFilesAccess, vibeFilesAttachToPayload, vibeFilesWait } from "@/lib/vibeFiles/store"; // VIBE_FILES: "+" do Vibe Code (anexos; só a allowlist)
import { VibeFilesBar } from "@/components/vibe-files/VibeFilesBar"; // VIBE_FILES

const AGENT_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/vibe-code-agent`;
/** Ponte Vibe → Chat: o mesmo creative-router (agent_chat) do Vertal Chat, com origin 'vibe_code'. */
const CHAT_ROUTER_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/creative-router`;

/** Passos que "Executar todas" dá antes de parar para o Dev conferir. */
const RUN_ALL_MAX_STEPS = 20;

/** Quem grava em cada ação do plano (a trava do navegador espelha a do servidor). */
const PLAN_WRITER: Partial<Record<VibePlanRequest["action"], WriterKind>> = {
  apply: "manual",
  reject: "manual",
  stage_edit: "fix_queue",
  debug: "debug",
  rewind: "rewind",
};

/** Hash da versão que a correção usou como base ("" = arquivo novo), igual ao do servidor. */
const baseHashOf = (content: string | undefined) => (content ? hashText(content) : "");

/** Lê as linhas "data: {...}" de um corpo SSE já completo. */
function parseSseEvents(text: string): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (!line.startsWith("data: ")) continue;
    try {
      out.push(JSON.parse(line.slice(6)));
    } catch {
      /* quadro parcial */
    }
  }
  return out;
}

const STEP_ICON: Record<VibeStepKind, typeof Brain> = {
  thinking: Brain,
  plan: MessageSquare,
  estimate: Gauge,
  read_file: FileCode2,
  edit_file: FileEdit,
  diff: Eye,
  commit: GitCommit,
  checkpoint: BookmarkCheck,
  credits: Zap,
  connector: Plug,
  message: MessageSquare,
  memory: Database,
  conversation: MessageSquare,
  requirements: Plug,
  question: HelpCircle,
  review: ShieldCheck,
  review_findings: ShieldCheck,
  plan_state: ListChecks,
  staged: FileDiff,
  design: Palette,
  delegate: MessagesSquare,
  navigator: Globe,
  auth_kit: ShieldCheck,
  vertal_ai: Sparkles, // Vertal AI
  handoff: MessagesSquare,
  reply: MessageSquare,
  error: AlertCircle,
  done: CheckCircle2,
};

/** Links https viram clicáveis; a pontuação final da frase fica fora do link. */
function Linkified({ text }: { text: string }) {
  const pieces = text.split(/(https:\/\/[^\s<>"'`]+)/g);
  return (
    <>
      {pieces.map((p, i) => {
        if (!p.startsWith("https://")) return <span key={i}>{p}</span>;
        const trail = p.match(/[.,;:!?)]+$/)?.[0] ?? "";
        const href = trail ? p.slice(0, -trail.length) : p;
        return (
          <span key={i}>
            <a href={href} target="_blank" rel="noreferrer noopener" className="break-all text-primary underline-offset-2 hover:underline">
              {href}
            </a>
            {trail}
          </span>
        );
      })}
    </>
  );
}

/** Texto da resposta com `código` destacado, links clicáveis e quebras de linha preservadas. */
function ReplyText({ text }: { text: string }) {
  const parts = text.split(/(`[^`\n]+`)/g);
  return (
    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">
      {parts.map((p, i) =>
        p.startsWith("`") && p.endsWith("`") && p.length > 2 ? (
          <code key={i} className="rounded bg-white/10 px-1 py-0.5 font-mono text-[12px] text-primary">
            {p.slice(1, -1)}
          </code>
        ) : (
          <Linkified key={i} text={p} />
        ),
      )}
    </p>
  );
}

/** Resposta do Vertal Chat com o botão "Usar no pedido" (ponte Vibe → Chat). */
function ChatAnswerCard({
  result,
  onUse,
  onClose,
  disabled,
}: {
  result: ChatDelegateResult;
  onUse: (answer: string) => void;
  onClose?: () => void;
  disabled?: boolean;
}) {
  return (
    <div className={`${surfaceCard} space-y-2 px-3 py-2.5`} data-testid="vibe-chat-answer">
      <p className="flex items-center gap-1.5 text-[11px] font-medium text-primary">
        <MessagesSquare className="h-3.5 w-3.5" />{" "}
        {result.tools.some((t) => t.tool === "github") ? "GitHub respondeu" : result.tools.some((t) => t.tool === "navigator") ? "Vertal Navigator respondeu" : "Vertal Chat respondeu"}
        {result.tools.length > 0 && (
          <span className="font-normal text-muted-foreground/70">· {result.tools.map((t) => t.tool).join(", ")}</span>
        )}
      </p>
      {result.question && <p className="text-[11px] text-muted-foreground">Pergunta: {result.question}</p>}
      <ReplyText text={result.answer} />
      {result.images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {result.images.map((src) => (
            <img key={src} src={src} alt="Imagem gerada pelo Vertal Chat" className="h-20 w-20 rounded-md object-cover" />
          ))}
        </div>
      )}
      <div className="flex gap-1.5">
        <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-[11px]" onClick={() => onUse(result.answer)} disabled={disabled}>
          Usar no pedido
        </Button>
        {onClose && (
          <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px] text-muted-foreground" onClick={onClose}>
            Fechar
          </Button>
        )}
      </div>
    </div>
  );
}

export function VibeCodeAgentChat({
  projectId,
  conversations,
  onOpenFile,
  openedPath,
}: {
  projectId?: string;
  conversations: VibeConversationsApi;
  /** Leva o usuário ao local do código quando ele toca numa caixinha. */
  onOpenFile?: (file: CodeFile) => void;
  openedPath?: string | null;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [connectorsOpen, setConnectorsOpen] = useState(false);
  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const { messages, setMessages, setActiveId, refresh, open, startNew } = conversations;
  const langSource = useMemo(() => vibeLangSourceMessages(messages as never), [messages]); // VIBE_UI_LANG: a especificação escrita pelo Vertal Chat não decide o idioma
  useKycChatLangSync(langSource); // KYC no celular (só com a flag)
  const vibeUiLang = useNavLang(); // VIBE_UI_LANG
  const vibeApplyBarAppLang = useSchedulerUiLang(); // VIBE_APPLY_BAR
  const activeIdRef = useRef<string | null>(conversations.activeId);
  activeIdRef.current = conversations.activeId;
  const activeTitle = conversations.conversations.find((c) => c.id === conversations.activeId)?.title;
  const [pickerOpen, setPickerOpen] = useState(false);

  const openConversation = useCallback(
    async (id: string) => {
      setPickerOpen(false);
      try {
        await open(id);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Não foi possível abrir a conversa.");
      }
    },
    [open],
  );

  const newConversation = useCallback(() => {
    setPickerOpen(false);
    startNew();
  }, [startNew]);
  const [input, setInput] = useState("");
  const [running, setRunning] = useState(false);
  // Fase 4: navegador na nuvem rodando dentro do chat (cartão ao vivo).
  const [navRunning, setNavRunning] = useState(false);
  // Ponte Vibe → Chat: pergunta avulsa ao Vertal Chat e as respostas desta sessão.
  const [chatAskOpen, setChatAskOpen] = useState(false);
  const [chatQuestion, setChatQuestion] = useState("");
  const [chatAsking, setChatAsking] = useState(false);
  const vibeFilesOn = useVibeFilesAccess(); // VIBE_FILES: conta fora da lista → false e nada muda na tela
  const [chatAnswers, setChatAnswers] = useState<Array<ChatDelegateResult & { id: string }>>([]);
  const [autoApply, setAutoApply] = useState(false);
  // Login com Google gerenciado pelo Vertal: escolha do Dev por projeto.
  const authKitKey = projectId ?? "default";
  const [authKit, setAuthKitState] = useState<AuthKitPrefs>(() => loadAuthKitPrefs(authKitKey));
  const [authKitOpen, setAuthKitOpen] = useState(false);
  useEffect(() => setAuthKitState(loadAuthKitPrefs(authKitKey)), [authKitKey]);
  const setAuthKit = useCallback((next: AuthKitPrefs) => {
    setAuthKitState(next);
    saveAuthKitPrefs(authKitKey, next);
  }, [authKitKey]);
  const abortRef = useRef<AbortController | null>(null);

  // Vibe Reviewer (PR-Agent): fila de correções "um a um, conversando com o Dev".
  const [queue, dispatchQueue] = useReducer(fixQueueReducer, emptyFixQueue);
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const previewErrors = usePreviewErrors();
  const slashHints = useMemo(
    () => [
      ...matchPlanSlashHints(input).map((c) => ({ name: c.name, argHint: c.argHint, description: c.description })),
      ...matchSlashHints(input),
    ],
    [input],
  );
  /** Recebe os resultados "review_findings" do stream. */
  const reviewEventRef = useRef<(payload: ReviewPayload) => void>(() => {});

  /** Alvo da fila atual: correções da revisão do diff staged vão para o staged, não para o projeto. */
  const queueTargetRef = useRef<"project" | "staged">("project");
  const startQueue = useCallback((payload: ReviewPayload) => {
    queueTargetRef.current = payload.target === "staged" ? "staged" : "project";
    dispatchQueue({ type: "start", payload });
  }, []);

  // Plano/executor: grafo de tarefas + mudanças staged desta conversa.
  const [planState, setPlanStateRaw] = useState<VibePlanState | null>(null);
  const planStateRef = useRef<VibePlanState | null>(null);
  const setPlanState = useCallback((s: VibePlanState | null) => {
    planStateRef.current = s;
    setPlanStateRaw(s);
  }, []);
  const [planOpen, setPlanOpen] = useState(false);
  const [runningAll, setRunningAll] = useState(false);
  const runAllCancelRef = useRef(false);
  /** "Executar todas" parou esperando o Dev aplicar as mudanças staged; segue depois do Aplicar. */
  const runAllResumeRef = useRef(false);
  /** Um escritor por vez nesta conversa (executor, fila de correções, aplicar manual). */
  const writerLock = useMemo(() => createWriterLock(), []);

  /** Roda `fn` como único escritor; ocupado = aviso em pt-BR e nada é enviado. */
  const withWriter = useCallback(
    async <T,>(kind: WriterKind, fn: () => Promise<T>, opts?: { wait?: boolean }): Promise<T | undefined> => {
      try {
        return await writerLock.run(kind, fn, opts?.wait ? { wait: true, timeoutMs: 120_000 } : undefined);
      } catch (e) {
        if (e instanceof WriterBusyError) {
          toast.error(e.message);
          return undefined;
        }
        throw e;
      }
    },
    [writerLock],
  );

  /** Conversa aberta pelo próprio stream (ex.: /plano numa conversa nova): o estado chega pelo stream. */
  const streamOpenedRef = useRef<string | null>(null);

  // Trocar de conversa fecha a fila da conversa anterior e recarrega o plano dela.
  useEffect(() => {
    if (conversations.activeId && conversations.activeId === streamOpenedRef.current) return;
    dispatchQueue({ type: "close" });
    runAllCancelRef.current = true;
    runAllResumeRef.current = false;
    setPlanState(null);
    const convId = conversations.activeId;
    if (!convId) return;
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data?.session?.access_token;
        if (!token) return;
        const resp = await fetch(AGENT_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
          },
          body: JSON.stringify({ projectId, conversationId: convId, plan: { action: "state" } satisfies VibePlanRequest }),
        });
        if (!resp.ok) return;
        const events = parseSseEvents(await resp.text());
        const last = [...events].reverse().find((e) => (e.kind === "plan_state" || e.kind === "staged") && e.planState);
        if (!cancelled && last && activeIdRef.current === convId) {
          const loaded = last.planState as VibePlanState;
          setPlanState(loaded);
          if (loaded.graph?.tasks.length) setPlanOpen(true);
        }
      } catch {
        /* sem plano: o painel só aparece com /plano */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [conversations.activeId, projectId, setPlanState]);

  /** Arquivos que o agente tocou nesta conversa: o "PR" que o revisor olha primeiro. */
  const conversationFiles = useMemo(() => {
    const paths = new Set<string>();
    for (const m of messages) for (const f of collectCodeFiles(m.steps)) paths.add(f.path);
    return [...paths];
  }, [messages]);

  const knownErrors = useCallback(
    () => [...previewErrorStore.list().map((e) => e.message), ...errorsFromMessages(messages)],
    [messages],
  );

  /** Contexto do Dev que vai em todo pedido: erros, arquivo aberto e decisões da fila. */
  const buildDevContext = useCallback(
    (): DevContext => ({
      recentErrors: knownErrors().slice(-5),
      openedPath: openedPath ?? null,
      decisions: queueRef.current.decisions,
      conversationFiles,
    }),
    [knownErrors, openedPath, conversationFiles],
  );

  const pendingEdits = useMemo(() => {
    const last = messages[messages.length - 1];
    return (last?.steps ?? []).filter((s) => s.kind === "diff" && s.proposedContent);
  }, [messages]);

  const pushStep = useCallback((messageId: string, step: VibeStep) => {
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId) return m;
        const steps = [...(m.steps ?? [])];
        const idx = steps.findIndex(
          (s) => s.status === "running" && s.kind === step.kind && s.title.split(" ").pop() === step.title.split(" ").pop(),
        );
        if (idx >= 0 && step.status !== "running") steps[idx] = { ...steps[idx], ...step, finishedAt: Date.now() };
        else steps.push(step);
        return { ...m, steps };
      }),
    );
  }, [setMessages]);

  const runStream = useCallback(
    async (payload: Record<string, unknown>, assistantId: string) => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        toast.error("Entre na sua conta para usar o agente.");
        return { ok: false };
      }
      const controller = new AbortController();
      abortRef.current = controller;

      vibeFilesAttachToPayload(payload); // VIBE_FILES: anexos do "+" vão com o pedido novo (sem anexos → nada muda)
      domainBuyAttachTimeZone(payload); // DOMAIN_BUY: fuso IANA do navegador vai com o pedido (moeda da oferta "compro pra você" pelo país)
      const resp = await fetch(AGENT_URL, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
          apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        },
        body: JSON.stringify({ projectId, conversationId: activeIdRef.current ?? undefined, ...payload }),
      });

      if (!resp.ok || !resp.body) {
        const text = await resp.text().catch(() => "");
        pushStep(assistantId, {
          id: crypto.randomUUID(),
          kind: "error",
          status: "failed",
          title: "Agent request failed",
          detail: text || `HTTP ${resp.status}`,
          startedAt: Date.now(),
        });
        return { ok: false };
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let failed = false;
      let continueNext = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, nl).replace(/\r$/, "");
          buffer = buffer.slice(nl + 1);
          if (!line.startsWith("data: ")) continue;
          try {
            const evt = JSON.parse(line.slice(6));
            if (evt.kind === "conversation" && typeof evt.conversationId === "string") {
              activeIdRef.current = evt.conversationId;
              streamOpenedRef.current = evt.conversationId;
              setActiveId(evt.conversationId);
            }
            if (evt.freshProject === true && typeof evt.projectId === "string") conversations.setActiveProjectId?.(evt.projectId); // VIBE_FRESH_PROJECT: app novo abriu projeto novo → preview e próximos pedidos usam ele
            if (evt.kind === "error") failed = true;
            if (evt.kind === "review_findings" && evt.review && typeof evt.review === "object") {
              reviewEventRef.current(evt.review as ReviewPayload);
            }
            if ((evt.kind === "plan_state" || evt.kind === "staged") && evt.planState && typeof evt.planState === "object") {
              setPlanState(evt.planState as VibePlanState);
              if (evt.continueNext === true) continueNext = true;
            }
            pushStep(assistantId, {
              id: crypto.randomUUID(),
              startedAt: Date.now(),
              ...evt,
            } as VibeStep);
          } catch {
            /* ignore partial frame */
          }
        }
      }
      return { ok: !failed, continueNext };
    },
    [projectId, pushStep, setActiveId, setPlanState],
  );

  /** Roda um comando do Vibe Reviewer e mostra o pedido do Dev como mensagem. */
  const runReview = useCallback(
    async (
      command: ReviewCommand,
      label: string,
      extra: { focus?: string; question?: string; errors?: string[]; finding?: ReviewFinding; comment?: string; fileContent?: string } = {},
    ) => {
      const assistantId = crypto.randomUUID();
      setRunning(true);
      setMessages((prev) => [
        ...prev,
        { id: crypto.randomUUID(), role: "user", content: label, createdAt: Date.now() },
        { id: assistantId, role: "assistant", content: "", steps: [], createdAt: Date.now() },
      ]);
      try {
        return await runStream(
          {
            prompt: label,
            review: { command, paths: conversationFiles, ...extra },
            devContext: buildDevContext(),
          },
          assistantId,
        );
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "O revisor falhou");
        return { ok: false };
      } finally {
        setRunning(false);
        abortRef.current = null;
        void refresh();
        notifyChainRefresh(); // CHAIN_STUDIO: a aba da rede relê o projeto sem recarregar a página
      }
    },
    [buildDevContext, conversationFiles, refresh, runStream, setMessages],
  );

  const startReview = useCallback(
    (command: "review" | "improve" | "describe", focus = "") => {
      const name = SLASH_COMMANDS.find((c) => c.command === command)?.name ?? `/${command}`;
      reviewEventRef.current = startQueue;
      return runReview(command, focus ? `${name} ${focus}` : name, { focus: focus || undefined });
    },
    [runReview, startQueue],
  );

  const fixErrors = useCallback(
    (pasted = "") => {
      const errors = [...(pasted ? [pasted] : []), ...knownErrors()].slice(0, 10);
      if (!errors.length) {
        setInput("/fix ");
        toast.info("Não vi erros no preview nem nas últimas respostas. Cole o erro depois de /fix e envie.");
        return;
      }
      if (pasted) previewErrorStore.add(pasted, "manual");
      reviewEventRef.current = startQueue;
      const label = pasted ? `/fix ${pasted}` : `/fix — corrigir ${errors.length} erro(s) um a um`;
      return runReview("fix_errors", label, { errors });
    },
    [knownErrors, runReview, startQueue],
  );

  const askAboutCurrent = useCallback(
    (question: string) => {
      const item = currentFixItem(queueRef.current);
      reviewEventRef.current = () => {};
      return runReview("ask", question, { question, finding: item?.finding });
    },
    [runReview],
  );

  const applyCurrentFix = useCallback(async () => {
    if (running) return;
    const item = currentFixItem(queueRef.current);
    const prepared = prepareApply(queueRef.current);
    if (!item) return;
    if ("reason" in prepared) {
      dispatchQueue({ type: "apply_start" });
      dispatchQueue({ type: "apply_failed", error: `Não consegui aplicar: ${prepared.reason}. Use Ajustar para eu refazer, ou Pular.` });
      return;
    }
    dispatchQueue({ type: "apply_start" });
    setRunning(true);
    const assistantId = crypto.randomUUID();
    const { position, total } = { position: queueRef.current.index + 1, total: queueRef.current.items.length };
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", content: `Aplicar ${position}/${total}: ${item.finding.title} (${item.finding.path})`, createdAt: Date.now() },
      { id: assistantId, role: "assistant", content: "", steps: [], createdAt: Date.now() },
    ]);
    const toStaged = queueTargetRef.current === "staged";
    try {
      // Correção da revisão do diff staged: edita a mudança staged (o projeto fica intacto).
      // Correção no projeto: vai com o hash da versão que o revisor leu (recusa se mudou por baixo).
      const baseHash = baseHashOf(queueRef.current.files[prepared.path]);
      const res = await withWriter("fix_queue", () =>
        runStream(
          toStaged
            ? { prompt: `Correção staged: ${prepared.path}`, plan: { action: "stage_edit", path: prepared.path, content: prepared.content } satisfies VibePlanRequest }
            : { apply: [{ path: prepared.path, content: prepared.content, baseHash }] },
          assistantId,
        ),
      );
      if (!res) dispatchQueue({ type: "apply_failed", error: "Outra ação está gravando nesta conversa. Espere terminar e tente de novo." });
      else if (res.ok) dispatchQueue({ type: "apply_success", content: prepared.content });
      else dispatchQueue({ type: "apply_failed", error: toStaged ? "Não consegui corrigir a mudança staged. Veja acima e tente de novo, ajuste ou pule." : "O commit falhou. Veja o que o agente fez acima e tente de novo, ajuste ou pule." });
    } catch (e) {
      dispatchQueue({ type: "apply_failed", error: e instanceof Error ? e.message : "Falha ao aplicar" });
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  }, [running, runStream, setMessages, withWriter]);

  const adjustCurrentFix = useCallback(
    async (comment: string) => {
      const state = queueRef.current;
      const item = currentFixItem(state);
      if (!item || running) return;
      dispatchQueue({ type: "adjust_start", comment });
      let got = false;
      reviewEventRef.current = (payload) => {
        if (payload.command !== "adjust" || !payload.findings[0]) return;
        got = true;
        dispatchQueue({ type: "adjust_result", finding: payload.findings[0], fileContent: payload.files?.[item.finding.path] });
      };
      await runReview("adjust", `Ajustar ${state.index + 1}/${state.items.length}: ${comment}`, {
        finding: item.finding,
        comment,
        fileContent: state.files[item.finding.path],
      });
      if (!got) dispatchQueue({ type: "adjust_failed", error: "Não consegui refazer a correção. Tente explicar de outro jeito, ou pule este item." });
    },
    [running, runReview],
  );

  /** Uma ação do plano/executor: mostra o pedido do Dev e segue o stream (plan_state, staged, revisão). */
  const runPlan = useCallback(
    async (req: VibePlanRequest, label: string, opts: { wait?: boolean } = {}): Promise<{ ok: boolean; continueNext?: boolean }> => {
      const exec = async () => {
        const assistantId = crypto.randomUUID();
        setRunning(true);
        setMessages((prev) => [
          ...prev,
          { id: crypto.randomUUID(), role: "user", content: label, createdAt: Date.now() },
          { id: assistantId, role: "assistant", content: "", steps: [], createdAt: Date.now() },
        ]);
        // A revisão do diff staged chega como review_findings com alvo "staged".
        reviewEventRef.current = startQueue;
        try {
          return await runStream({ prompt: label, plan: req, devContext: buildDevContext() }, assistantId);
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "O plano falhou");
          return { ok: false };
        } finally {
          setRunning(false);
          abortRef.current = null;
          void refresh();
          notifyChainRefresh(); // CHAIN_STUDIO
        }
      };
      if (req.action === "state") return exec();
      const res = await withWriter(PLAN_WRITER[req.action] ?? "executor", exec, opts);
      return res ?? { ok: false };
    },
    [buildDevContext, refresh, runStream, setMessages, startQueue, withWriter],
  );

  /** "Executar todas (semi-autônomo)": uma tarefa por pedido, parando pela regra de runAll.ts. */
  const runAll = useCallback(async () => {
    if (runningAll) return;
    runAllCancelRef.current = false;
    runAllResumeRef.current = false;
    setRunningAll(true);
    setPlanOpen(true);
    let iterations = 0;
    let lastOk = true;
    try {
      for (;;) {
        const decision = runAllDecision(planStateRef.current, { iterations, maxIterations: RUN_ALL_MAX_STEPS, lastOk, cancelled: runAllCancelRef.current });
        if (decision.stop) {
          if (decision.reason === "awaiting_approval") runAllResumeRef.current = true;
          if (decision.reason === "error" || decision.reason === "blocked") toast.error(decision.message);
          else toast.info(decision.message);
          break;
        }
        const res = await runPlan({ action: "next" }, iterations ? "/proxima (sequência)" : "/executar", { wait: true });
        iterations++;
        lastOk = res.ok;
      }
    } finally {
      setRunningAll(false);
    }
  }, [runPlan, runningAll]);

  // "Parar": aborta a execução em curso; o servidor sai sem cobrar nem commitar.
  const stopRun = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const stopAll = useCallback(() => {
    runAllCancelRef.current = true;
    runAllResumeRef.current = false;
    abortRef.current?.abort();
  }, []);

  const applyStaged = useCallback(
    async (paths?: string[]) => {
      const res = await runPlan({ action: "apply", ...(paths?.length ? { paths } : {}) }, paths?.length ? `/aplicar ${paths.join(" ")}` : "/aplicar");
      // A sequência segue sozinha quando o Dev aprovou tudo que estava staged.
      if (res.ok && runAllResumeRef.current && !planStateRef.current?.staged.length) void runAll();
      return res;
    },
    [runAll, runPlan],
  );

  const rejectStaged = useCallback(
    (paths?: string[]) => {
      runAllResumeRef.current = false;
      return runPlan({ action: "reject", ...(paths?.length ? { paths } : {}) }, paths?.length ? `/rejeitar ${paths.join(" ")}` : "/rejeitar");
    },
    [runPlan],
  );

  const setPlanConfig = useCallback(
    (patch: { autonomy?: VibePlanRequest["autonomy"]; modelPack?: VibePlanRequest["modelPack"] }) => {
      const label = patch.autonomy ? `/autonomia ${patch.autonomy}` : `/pacote ${patch.modelPack}`;
      return runPlan({ action: "config", ...patch }, label);
    },
    [runPlan],
  );

  /** Comandos de barra do plano (/plano /tarefas /proxima /executar /aplicar …). */
  const runPlanSlash = useCallback(
    async (cmd: ParsedPlanSlash, raw: string) => {
      const fileArg = cmd.arg && !cmd.all && !cmd.taskId ? cmd.arg.split(/\s+/).filter(Boolean) : undefined;
      switch (cmd.def.kind) {
        case "plan":
          setPlanOpen(true);
          return runPlan({ action: "create", prompt: cmd.arg }, raw);
        case "tasks":
          setPlanOpen(true);
          if (!planStateRef.current) return runPlan({ action: "state" }, raw);
          return;
        case "next":
          setPlanOpen(true);
          return runPlan({ action: "next", ...(cmd.taskId ? { taskId: cmd.taskId } : {}) }, raw);
        case "run":
          return runAll();
        case "apply":
          return applyStaged(fileArg);
        case "reject":
          return rejectStaged(fileArg);
        case "rewind":
          return runPlan({ action: "rewind" }, raw);
        case "debug": {
          const errors = [...(cmd.arg ? [cmd.arg] : []), ...knownErrors()].slice(0, 8);
          return runPlan({ action: "debug", ...(errors.length ? { errors } : {}) }, raw);
        }
        case "autonomy":
          if (!cmd.autonomy) {
            toast.info("Use /autonomia manual | basico | basico+ | semi | autonomo.");
            return;
          }
          return runPlan({ action: "config", autonomy: cmd.autonomy }, raw);
        case "pack":
          if (!cmd.modelPack) {
            toast.info("Use /pacote economico | equilibrado | forte.");
            return;
          }
          return runPlan({ action: "config", modelPack: cmd.modelPack }, raw);
        case "expand":
          return runPlan({ action: "expand", ...(cmd.taskId ? { taskId: cmd.taskId } : {}) }, raw);
      }
    },
    [applyStaged, knownErrors, rejectStaged, runAll, runPlan],
  );

  const openQueueFile = useCallback(
    (path: string) => {
      onOpenFile?.({
        path,
        content: queueRef.current.files[path] ?? null,
        diff: null,
        reason: null,
        status: "committed",
        commitSha: null,
        repoUrl: null,
        stepId: "vibe-review",
      });
    },
    [onOpenFile],
  );

  /** "Usar no pedido": a resposta do Vertal Chat entra no campo do Vibe Code. */
  const applyChatAnswer = useCallback((answer: string) => {
    setInput((prev) => insertDelegateAnswer(prev, answer));
  }, []);

  /** "Perguntar ao Vertal Chat": agent_chat com origin 'vibe_code' (só leitura/pesquisa/imagem). */
  const askChat = async () => {
    const question = chatQuestion.trim();
    if (question.length < 3 || chatAsking) return;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) {
      toast.error("Entre na sua conta para perguntar ao Vertal Chat.");
      return;
    }
    setChatAsking(true);
    try {
      const result = await askVertalChatFromVibe(question, {
        url: CHAT_ROUTER_URL,
        token: session.access_token,
        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        context: input.trim() ? `Pedido em edição no Vibe Code: ${input.trim()}` : undefined,
      });
      if (!result.ok) {
        toast.error(result.error ?? "O Vertal Chat não respondeu.");
        return;
      }
      setChatAnswers((prev) => [...prev, { ...result, id: crypto.randomUUID() }].slice(-5));
      setChatQuestion("");
      setChatAskOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "O Vertal Chat não respondeu.");
    } finally {
      setChatAsking(false);
    }
  };

  /**
   * Fase 4: grava na conversa uma troca feita no próprio chat (/navegar, /github,
   * navegador do agente). Cria a conversa se ainda não existe, para o cartão
   * sobreviver ao recarregar. Sem modelo e sem créditos.
   */
  const persistLocal = async (prompt: string | undefined, reply: string, steps: VibeStep[]) => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) return;
    const res = await recordVibeExchange(
      { projectId: projectId || null, conversationId: activeIdRef.current, ...(prompt ? { prompt } : {}), reply, steps: steps as unknown as Array<Record<string, unknown>> },
      { url: AGENT_URL, token: session.access_token, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
    );
    if (!res.ok) {
      toast.error(`Não consegui guardar esta troca na conversa: ${res.error ?? "erro desconhecido"}`);
      return;
    }
    if (res.conversationId && activeIdRef.current !== res.conversationId) {
      activeIdRef.current = res.conversationId;
      streamOpenedRef.current = res.conversationId;
      setActiveId(res.conversationId);
    }
    void refresh();
  };

  /** Mensagem do usuário + resposta local do assistente (ajuda de comando, erro…), já guardadas. */
  const addLocalExchange = async (prompt: string, reply: string, steps: VibeStep[] = []) => {
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", content: prompt, createdAt: Date.now() },
      { id: crypto.randomUUID(), role: "assistant", content: reply, steps, createdAt: Date.now() },
    ]);
    await persistLocal(prompt, reply, steps);
  };

  /**
   * Fase 4: roda o Vertal Navigator DENTRO do chat. O cartão aparece na conversa
   * com a tela ao vivo, passos, 2FA e aprovação inline; no fim guarda resposta,
   * captura e passos (só desta tarefa: nada de resposta de outra conversa).
   */
  const runNavigatorInChat = async (task: string, url: string | undefined, opts: { prompt?: string; origin: "command" | "agent" }): Promise<NavigatorCardData | null> => {
    if (navRunning) {
      toast.info("O navegador já está trabalhando numa tarefa neste chat. Espere ela terminar.");
      return null;
    }
    const step = navigatorStep(task, { url, origin: opts.origin });
    let card = navigatorCardFromStep(step)!;
    const assistantId = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      ...(opts.prompt ? [{ id: crypto.randomUUID(), role: "user" as const, content: opts.prompt, createdAt: Date.now() }] : []),
      { id: assistantId, role: "assistant", content: "", steps: [step], createdAt: Date.now() },
    ]);
    const patch = (next: NavigatorCardData, content?: string) =>
      setMessages((prev) =>
        prev.map((m) => (m.id !== assistantId ? m : { ...m, ...(content !== undefined ? { content } : {}), steps: (m.steps ?? []).map((st) => (st.id === step.id ? withNavigatorCard(st, next) : st)) })),
      );
    setNavRunning(true);
    try {
      const out = await runNavigatorTask(task, url, {
        origin: "vibe-code",
        onStart: (t) => {
          card = { ...card, taskId: t.id };
          patch(card);
        },
      });
      const st = getNavigatorState();
      const events = st.currentTask && st.currentTask.id === card.taskId ? currentTaskEvents(st) : [];
      card = finishNavigatorCard(card, out, events);
    } catch (e) {
      card = { ...card, state: "failed", ok: false, answer: e instanceof Error ? e.message : "O Vertal Navigator parou.", finishedAt: Date.now() };
    } finally {
      setNavRunning(false);
    }
    const reply = navigatorReplyText(card);
    patch(card, reply);
    await persistLocal(opts.prompt, reply, [withNavigatorCard(step, card)]);
    return card;
  };

  /** "Continuar com o agente": manda o resultado do navegador ao agente do Vibe Code. */
  const continueWithNavigator = (card: NavigatorCardData) => {
    void send(navigatorResultForAgent(card));
  };

  // Fase 4: o agente pediu o navegador (ação use_browser) → roda aqui, no chat, uma vez.
  const browserArmedRef = useRef<Set<string>>(new Set());
  const browserHandledRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (running || navRunning || browserArmedRef.current.size === 0) return;
    for (const id of [...browserArmedRef.current]) {
      const msg = messages.find((m) => m.id === id);
      browserArmedRef.current.delete(id);
      const req = (msg?.steps ?? []).map(navigatorCardFromStep).find((c) => c && c.state === "requested" && !browserHandledRef.current.has(c.taskId));
      if (!req) continue;
      browserHandledRef.current.add(req.taskId);
      void runNavigatorInChat(req.task, req.url, { origin: "agent" });
      break;
    }
    // runNavigatorInChat muda a cada render; só reage ao fim do agente e às mensagens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, running, navRunning]);

  // CHAIN_STUDIO: vindo da tela /chain-studio ("Criar no Vibe Code") → conversa nova no projeto novo e a ficha vai uma vez.
  const sendRef = useRef<(override?: string) => Promise<void>>();
  useEffect(() => {
    const pending = takeChainHandoff(projectId);
    if (!pending) return;
    startNew();
    setTimeout(() => { void sendRef.current?.(pending); }, 150); // sem cleanup: o pedido já saiu do sessionStorage
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const send = async (override?: string) => {
    const prompt = (override ?? input).trim();
    if (!prompt || running) return;

    // "/navegar <tarefa>": Vertal Navigator DENTRO do chat (fase 4): cartão com a tela ao
    // vivo, passos, 2FA e aprovação de pagamento inline; fica guardado na conversa.
    const navCommand = parseVibeNavigatorCommand(prompt);
    if (navCommand) {
      if (!override) setInput("");
      await runNavigatorInChat(navCommand.task, navCommand.url, { prompt, origin: "command" });
      return;
    }
    if (/^\/navegar(\s|$)/i.test(prompt)) {
      if (!override) setInput("");
      await addLocalExchange(prompt, 'Diga o que o navegador deve fazer, por exemplo: "/navegar abra https://example.com e me diga o título da página".');
      return;
    }

    // "/postar …": posts nas redes do usuário (ferramenta "social" do Vertal Chat; flag no servidor).
    // Pela API ou pelo navegador (sessão do próprio usuário no Vertal Navigator); sempre com cartão de confirmação.
    if (isVibePostCommand(prompt)) {
      if (!override) setInput("");
      const cmd = parseVibePostCommand(prompt);
      if (!cmd || cmd.kind === "help") {
        await addLocalExchange(prompt, VIBE_POST_HELP);
        return;
      }
      const approveApi = async (r: { method: string; url: string; reason: string }) =>
        confirmGithubAction(r.reason, { title: `${r.method === "PUBLICAR" ? "Publicar" : r.method} · ${r.url}`, description: "Posts automáticos do Vertal: confira o texto exato antes de publicar." });
      if (cmd.kind === "login") {
        const out = await runSocial({ tool: "social", op: "browser_login", args: { network: cmd.network } }, { approveApi });
        if (!out.ok || !out.navigatorTask) {
          await addLocalExchange(prompt, out.error ?? out.summary);
          return;
        }
        await runNavigatorInChat(browserLoginTask(cmd.network, out.navigatorTask.url), out.navigatorTask.url, { prompt, origin: "command" });
        return;
      }
      setChatAsking(true);
      let reply: string;
      try {
        if (cmd.kind === "check") {
          const out = await runSocial({ tool: "social", op: "browser_check", args: { network: cmd.network } }, { approveApi });
          reply = out.ok ? (/"signedIn":true/.test(out.summary) ? "Você está logado nessa rede no navegador do Vertal." : `Você não está logado nessa rede no navegador. Use "/postar entrar ${cmd.network}".`) : (out.error ?? out.summary);
        } else {
          let text = cmd.text ?? "";
          if (!text && cmd.topic) {
            const d = await runSocial({ tool: "social", op: "compose", args: { network: cmd.network, topic: cmd.topic } }, { approveApi });
            const m = /"text":"((?:[^"\\]|\\.)*)"/.exec(d.summary);
            text = m ? JSON.parse(`"${m[1]}"`) : "";
            if (!d.ok || !text) throw new Error(d.error ?? "Não consegui escrever o rascunho.");
          }
          const out = await runSocial({ tool: "social", op: "publish", args: { network: cmd.network, text, ...(cmd.via === "browser" ? { via: "browser" } : {}) } }, { approveApi });
          const url = /"url":"(https:[^"]+)"/.exec(out.summary)?.[1];
          reply = out.ok ? `Publicado${cmd.via === "browser" ? " pelo navegador" : ""}.${url ? ` ${url}` : ""}` : `${out.error ?? "Não publiquei."}${/login_required/.test(out.summary) ? ` Use "/postar entrar ${cmd.network}" e tente de novo.` : /browserAlternative/.test(out.summary) ? ` Dá para publicar pelo navegador: "/postar ${cmd.network} navegador …".` : ""}`;
        }
      } catch (e) {
        reply = e instanceof Error ? e.message : "Não deu certo.";
      } finally {
        setChatAsking(false);
      }
      await addLocalExchange(prompt, reply);
      return;
    }

    // "/github …": GitHub pela conexão OAuth. Leitura (listar repositórios) sem confirmação;
    // escrita pede confirmação. Sempre responde no chat (nunca falha em silêncio).
    if (/^\/github(\s|$)/i.test(prompt)) {
      if (!override) setInput("");
      const ghOp = parseVibeGithubCommand(prompt);
      if (!ghOp) {
        await addLocalExchange(prompt, GITHUB_COMMAND_HELP);
        return;
      }
      const assistantId = crypto.randomUUID();
      setMessages((prev) => [
        ...prev,
        { id: crypto.randomUUID(), role: "user", content: prompt, createdAt: Date.now() },
        { id: assistantId, role: "assistant", content: "", steps: [], createdAt: Date.now() },
      ]);
      setChatAsking(true);
      let reply: string;
      let steps: VibeStep[];
      try {
        const result = await delegateToGithub(ghOp, confirmGithubAction);
        const notConnected = result.code === "not_connected";
        reply = result.ok
          ? "Pronto! Veja a resposta do GitHub abaixo."
          : notConnected
            ? "O GitHub ainda não está conectado à sua conta Vertal. Conecte para eu listar e criar repositórios por aqui."
            : result.answer;
        steps = [{
          id: crypto.randomUUID(), kind: "delegate", status: result.ok ? "success" : "failed", title: result.ok ? "GitHub respondeu" : "GitHub",
          detail: result.answer, delegate: { target: "github", ...result }, startedAt: Date.now(),
          ...(notConnected ? { link: { href: GITHUB_CONNECTOR_ROUTE, label: "Conectar o GitHub" } } : {}),
        }];
      } catch (e) {
        reply = e instanceof Error ? e.message : "O GitHub não respondeu.";
        steps = [{ id: crypto.randomUUID(), kind: "error", status: "failed", title: "GitHub", detail: reply, startedAt: Date.now() }];
      } finally {
        setChatAsking(false);
      }
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: reply, steps } : m)));
      await persistLocal(prompt, reply, steps);
      return;
    }

    // Comandos de barra do plano/executor (/plano, /proxima, /aplicar …).
    const planSlash = parsePlanSlash(prompt);
    if (planSlash) {
      if (planSlash.def.argRequired && !planSlash.arg) {
        toast.info(`Escreva ${planSlash.def.argHint ?? "o texto"} depois de ${planSlash.def.name}.`);
        return;
      }
      setInput("");
      await runPlanSlash(planSlash, prompt);
      return;
    }

    // Comandos de barra do Vibe Reviewer (/review, /improve, /fix, /describe, /ask).
    const slash = parseSlashCommand(prompt);
    if (slash) {
      if (slash.def.argRequired && !slash.arg) {
        toast.info(`Escreva ${slash.def.argHint ?? "o texto"} depois de ${slash.def.name}.`);
        return;
      }
      setInput("");
      if (slash.def.command === "fix_errors") await fixErrors(slash.arg);
      else if (slash.def.command === "ask") await askAboutCurrent(slash.arg);
      else await startReview(slash.def.command, slash.arg);
      return;
    }

    // Fila ativa: a mensagem do Dev vira uma pergunta sobre o item da vez.
    if (isQueueActive(queueRef.current)) {
      if (!override) setInput("");
      await askAboutCurrent(prompt);
      return;
    }

    if (vibeFilesOn) await vibeFilesWait(); // VIBE_FILES: espera os anexos terminarem de enviar
    if (!override) setInput("");
    setRunning(true);

    const assistantId = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", content: prompt, createdAt: Date.now() },
      { id: assistantId, role: "assistant", content: "", steps: [], createdAt: Date.now() },
    ]);
    // Se o agente pedir o navegador (use_browser), o cartão roda aqui quando ele terminar.
    browserArmedRef.current.add(assistantId);

    try {
      const call = () => runStream({ prompt, mode: autoApply ? "apply" : "preview", devContext: buildDevContext(), authKit: authKitRequestFromPrefs(authKit) }, assistantId);
      if (autoApply) await withWriter("manual", call);
      else await call();
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") toast("Agente parado.");
      else toast.error(e instanceof Error ? e.message : "Agent failed");
    } finally {
      setRunning(false);
      abortRef.current = null;
      void refresh();
      notifyChainRefresh(); // CHAIN_STUDIO
    }
  };
  sendRef.current = send; // CHAIN_STUDIO


  const applyPending = async () => {
    if (!pendingEdits.length || running) return;
    setRunning(true);
    const assistantId = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      { id: assistantId, role: "assistant", content: "", steps: [], createdAt: Date.now() },
    ]);
    try {
      const res = await withWriter("manual", () =>
        runStream(
          {
            apply: pendingEdits.map((s) => ({ path: s.path!, content: s.proposedContent! })),
          },
          assistantId,
        ),
      );
      if (res?.ok) toast.success("Alterações commitadas.");
    } finally {
      setRunning(false);
    }
  };

  const revertStep = async (step: VibeStep) => {
    if ((!step.commitSha && !step.checkpointId) || running) return;
    setRunning(true);
    const assistantId = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      { id: assistantId, role: "assistant", content: "", steps: [], createdAt: Date.now() },
    ]);
    try {
      const res = await withWriter("rewind", () =>
        runStream(
          step.checkpointId ? { revertCheckpointId: step.checkpointId } : { revertSha: step.commitSha },
          assistantId,
        ),
      );
      if (!res?.ok) return;
      setMessages((prev) =>
        prev.map((m) => ({
          ...m,
          steps: (m.steps ?? []).map((s) => (s.id === step.id ? { ...s, reverted: true } : s)),
        })),
      );
    } finally {
      setRunning(false);
    }
  };

  return (
    <Card className="flex h-full flex-col overflow-hidden border-border/40 bg-[#080808]/80 backdrop-blur-xl transition-all">
      <div className="flex items-center justify-between border-b border-border/40 bg-white/[0.02] px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary shadow-[0_0_10px_rgba(201,148,26,0.2)]">
            <Bot className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-xs font-bold uppercase tracking-widest text-foreground/90">{vibeUiStrings(vibeUiLangOrApp(vibeUiLang, vibeApplyBarAppLang)).agentTitle}</h2>
            <div className="flex items-center gap-1.5">
              <span className="flex h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <p className="text-[10px] font-medium text-muted-foreground/80">{vibeUiStrings(vibeUiLangOrApp(vibeUiLang, vibeApplyBarAppLang)).activeBranch("main")}</p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {planState?.graph && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 border-border/30 px-2 text-[10px]"
              onClick={() => setPlanOpen((v) => !v)}
              aria-pressed={planOpen}
              aria-label="Plano"
            >
              <ListChecks className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Plano</span>
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 border-border/30 px-2 text-[10px]"
            onClick={() => setConnectorsOpen(true)}
            aria-label="Conectores e chaves"
          >
            <Plug className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Conectores</span>
          </Button>
          <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="h-7 max-w-[150px] gap-1.5 border-border/30 px-2 text-[10px]">
                <MessagesSquare className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{activeTitle ?? "Conversas"}</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="h-80 w-72 p-3">
              <VibeConversationList api={conversations} onSelect={(id) => void openConversation(id)} onNew={newConversation} disabled={running} className="h-full" />
            </PopoverContent>
          </Popover>
          <VibeAuthKitButton prefs={authKit} onChange={setAuthKit} open={authKitOpen} onOpenChange={setAuthKitOpen} disabled={running} />
          <div className="flex items-center gap-2 rounded-full bg-black/40 px-3 py-1 border border-border/20">
            <Label htmlFor="auto-apply" className="text-[10px] font-bold uppercase tracking-tighter text-muted-foreground">
              Auto-Commit
            </Label>
            <Switch id="auto-apply" checked={autoApply} onCheckedChange={setAutoApply} className="scale-75" />
          </div>
        </div>
      </div>

      {/* Radix sets the viewport content to display:table, which lets long lines widen the
          whole transcript past the card; force block so the content keeps the viewport width. */}
      <ScrollArea className="min-h-0 flex-1 px-4 py-6 [&_[data-radix-scroll-area-viewport]>div]:!block">
        <div className="relative space-y-6">
          {messages.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Converse com o agente: descreva o que quer construir ou pergunte algo. Ele responde aqui, guarda tudo nesta
              conversa, entrega o código em caixinhas que você toca para abrir o arquivo e avisa de quais conectores e
              chaves de API a aplicação precisa.
            </p>
          )}

          {messages.map((m, index) => {
            if (m.role === "user") {
              return (
                <div key={m.id} className="flex justify-end pb-4">
                  <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl bg-primary/10 border border-primary/20 px-4 py-3 text-sm text-foreground shadow-lg shadow-primary/5">
                    {m.content}
                  </div>
                </div>
              );
            }

            const reply = replyOf(m);
            const files = collectCodeFiles(m.steps);
            const activity = activitySteps(m.steps);
            const requirementsStep = activity.find((s) => s.kind === "requirements" && s.requirements?.length);
            const live = running && index === messages.length - 1;
            const showActivity = live || expanded.has(m.id);

            return (
              <div key={m.id} className="space-y-3" data-testid="vibe-assistant-message">
                <div className="flex items-start gap-2">
                  <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                    <Bot className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm border border-border/40 bg-card/50 px-4 py-3">
                    {reply ? (
                      <ReplyText text={reply} />
                    ) : live ? (
                      <p className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> Trabalhando no seu pedido…
                      </p>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        {files.length ? "Alterações prontas." : "Sem resposta em texto nesta mensagem."}
                      </p>
                    )}
                  </div>
                </div>

                {files.length > 0 && (
                  <div className="space-y-2 pl-8" data-testid="vibe-code-boxes">
                    {files.map((f) => (
                      <VibeCodeBox key={f.path} file={f} active={openedPath === f.path} onOpen={(file) => onOpenFile?.(file)} />
                    ))}
                  </div>
                )}

                {(() => {
                  const cards = (m.steps ?? []).map(delegateCardFromStep).filter((c): c is ChatDelegateResult => c !== null);
                  if (!cards.length) return null;
                  return (
                    <div className="space-y-2 pl-8" data-testid="vibe-delegate-cards">
                      {cards.map((c, i) => (
                        <ChatAnswerCard key={i} result={c} onUse={applyChatAnswer} disabled={running} />
                      ))}
                    </div>
                  );
                })()}

                {(() => {
                  const navCards = (m.steps ?? []).map(navigatorCardFromStep).filter((c): c is NavigatorCardData => c !== null);
                  const links = (m.steps ?? []).filter((st) => st.link && /^\/[a-z0-9/_-]*$/i.test(st.link.href));
                  if (!navCards.length && !links.length) return null;
                  return (
                    <div className="space-y-2 pl-8" data-testid="vibe-navigator-cards">
                      {navCards.map((c) => (
                        <VibeNavigatorCard
                          key={c.taskId}
                          card={c}
                          onUse={applyChatAnswer}
                          onContinue={continueWithNavigator}
                          onRun={(card) => void runNavigatorInChat(card.task, card.url, { origin: "agent" })}
                          disabled={running || navRunning}
                        />
                      ))}
                      {links.map((st) => (
                        <Button key={st.id} asChild size="sm" variant="outline" className="h-7 gap-1.5 px-2 text-[11px]">
                          <Link to={st.link!.href}>
                            <Plug className="h-3.5 w-3.5" /> {st.link!.label}
                          </Link>
                        </Button>
                      ))}
                    </div>
                  );
                })()}

                {(() => {
                  const reviewStep = [...(m.steps ?? [])].reverse().find(
                    (s) => s.kind === "review_findings" && s.review && s.review.command !== "adjust" && s.review.findings.length,
                  );
                  if (!reviewStep?.review) return null;
                  return (
                    <div className="space-y-1 pl-8" data-testid="vibe-review-findings">
                      {reviewStep.review.findings.map((f, i) => (
                        <div key={f.id + i} className={`${surfaceCard} flex items-center gap-2 px-2.5 py-1.5 text-[11px]`}>
                          <span className="font-mono text-muted-foreground/70">{i + 1}.</span>
                          <Badge variant="outline" className="h-4 rounded px-1 text-[9px] uppercase text-muted-foreground">
                            {SEVERITY_LABEL[f.severity]}
                          </Badge>
                          <span className="truncate text-foreground/85">{f.title}</span>
                          <span className="ml-auto truncate font-mono text-[10px] text-muted-foreground/60">
                            {f.path.split("/").pop()}
                            {f.startLine ? `:${f.startLine}` : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                })()}

                {!authKit.enabled && (m.steps ?? []).some((st) => st.kind === "auth_kit" && st.authKit?.offer) && (
                  <div className={`${surfaceCard} ml-8 flex items-center gap-2 px-3 py-2 text-xs`} data-testid="vibe-auth-kit-offer">
                    <span className="flex-1">Este app tem login. Quer a tela pronta com Google gerenciada pelo Vertal?</span>
                    <Button
                      size="sm"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => {
                        setAuthKit({ ...authKit, enabled: true });
                        setAuthKitOpen(true);
                        toast.success("Login Vertal ligado: entra no próximo pedido.");
                      }}
                    >
                      Ligar Login Vertal
                    </Button>
                  </div>
                )}

                {/* Conector Vertal AI: cartão de um clique (só com VITE_VERTAL_AI_CONNECTOR e oferta do servidor). */}
                {(m.steps ?? []).some((st) => st.kind === "vertal_ai" && st.vertalAi?.offer) && <VertalAiOfferCard projectId={projectId ?? null} needsVideo={(m.steps ?? []).some((st) => st.kind === "vertal_ai" && st.vertalAi?.needs?.video === true)} disabled={running} onActivated={(vertalAiFollowUp) => void send(vertalAiFollowUp)} />}
                <DomainBuyStepCard steps={m.steps} autoStart={index === messages.length - 1} onFollowUp={(domainBuyText) => void send(domainBuyText)} /> {/* DOMAIN_BUY: só com o passo domain_buy do servidor (flag) */}
                <AgentPayStepCard steps={m.steps} autoStart={index === messages.length - 1} /> {/* AGENT_PAY: só com o passo agent_pay do servidor (flag) */}

                {requirementsStep?.requirements && (
                  <div className="pl-8">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-amber-400">
                      <KeyRound className="h-3.5 w-3.5" /> {requirementsStep.title}
                    </p>
                    <VibeRequirementsCard requirements={requirementsStep.requirements} />
                  </div>
                )}

                {activity.length > 0 && (
                  <div className="pl-8">
                    <button
                      type="button"
                      onClick={() => toggleExpanded(m.id)}
                      disabled={live}
                      className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground disabled:opacity-80"
                      aria-expanded={showActivity}
                    >
                      <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showActivity ? "" : "-rotate-90"}`} />
                      {vibeActivityToggleLabel(showActivity, activity.length, vibeUiLang)}
                    </button>
                  </div>
                )}

                {showActivity && (
              <div className="space-y-3 pl-8">
                {activity.filter((step) => step.kind !== "requirements").map((step) => {
                  const Icon = STEP_ICON[step.kind] ?? Brain;
                  return (
                    <div
                      key={step.id}
                      className={`${surfaceCard} rounded-xl px-3 py-3`}
                    >
                      <div className="flex items-center gap-2">
                        {step.status === "running" ? (
                          <div className="relative">
                            <Loader2 className="h-4 w-4 animate-spin text-primary" />
                            <div className="absolute inset-0 animate-ping rounded-full bg-primary/20" />
                          </div>
                        ) : (
                          <Icon
                            className={`h-4 w-4 ${
                              step.status === "failed" ? "text-rose-500" : "text-primary"
                            }`}
                          />
                        )}
                        <span className="text-sm font-medium tracking-tight text-foreground/90">
                          {step.title}
                        </span>
                        
                        {step.commitSha && (
                          <Badge variant="outline" className="h-4 rounded-md border-primary/20 bg-primary/5 px-1.5 text-[9px] font-mono text-primary uppercase">
                            {step.commitSha.slice(0, 7)}
                          </Badge>
                        )}

                        {step.tier && (
                          <Badge variant="outline" className="h-4 rounded-md border-border/30 px-1.5 text-[9px] uppercase text-muted-foreground/70">
                            {step.tier}
                          </Badge>
                        )}

                        {typeof step.creditsCharged === "number" && (
                          <Badge variant="outline" className="h-4 rounded-md border-rose-500/20 bg-rose-500/5 px-1.5 text-[9px] font-mono text-rose-400">
                            -{step.creditsCharged} cr.
                            {typeof step.balanceAfter === "number" ? ` · saldo ${step.balanceAfter}` : ""}
                          </Badge>
                        )}

                        {step.reverted && (
                          <Badge variant="secondary" className="h-4 rounded-md bg-rose-500/10 px-1.5 text-[9px] text-rose-500 uppercase">
                            reverted
                          </Badge>
                        )}
                        
                        {(step.commitSha || step.checkpointId) && !step.reverted && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="ml-auto h-6 gap-1.5 px-2 text-[10px] text-muted-foreground hover:text-primary"
                            onClick={() => revertStep(step)}
                            disabled={running}
                          >
                            <Undo2 className="h-3 w-3" /> Revert
                          </Button>
                        )}
                      </div>
                      
                      {step.detail && (
                        <div className="mt-2 flex items-start gap-2 rounded-lg bg-black/40 p-2 font-mono text-[10px] text-muted-foreground/80">
                          <span className="text-primary/60 mt-0.5">$</span>
                          <p className="leading-relaxed">{step.detail}</p>
                        </div>
                      )}
                      
                    </div>
                  );
                })}
              </div>
                )}
              </div>
            );
          })}
        </div>
      </ScrollArea>

      {planState && planOpen && (
        <VibePlanPanel
          state={planState}
          busy={running}
          runningAll={runningAll}
          onRunNext={() => void runPlan({ action: "next" }, "/proxima")}
          onRunAll={() => void runAll()}
          onStopAll={stopAll}
          onConfig={(patch) => void setPlanConfig(patch)}
          onClose={() => setPlanOpen(false)}
        />
      )}

      {planState && planState.staged.length > 0 && (
        <VibeStagedChanges
          staged={planState.staged}
          busy={running}
          onApply={(paths) => void applyStaged(paths)}
          onReject={(paths) => void rejectStaged(paths)}
        />
      )}

      <VibeFixQueueCard
        state={queue}
        busy={running}
        onApply={() => void applyCurrentFix()}
        onSkip={() => dispatchQueue({ type: "skip" })}
        onAdjust={(comment) => void adjustCurrentFix(comment)}
        onAskAbout={() => void askAboutCurrent("Explique melhor este item: o que acontece se eu não corrigir, e a correção proposta é segura?")}
        onOpenFile={openQueueFile}
        onRestart={() => void startReview(queue.command === "improve" ? "improve" : "review")}
        onClose={() => dispatchQueue({ type: "close" })}
      />

      {pendingEdits.length > 0 && (
        <div className="flex animate-in fade-in slide-in-from-bottom-2 items-center justify-between border-t border-border/40 bg-primary/5 px-4 py-3 backdrop-blur-md">
          <div className="flex items-center gap-2">
            <div className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/20 text-primary">
              <Eye className="h-3 w-3" />
            </div>
            <span className="text-xs font-medium text-foreground/80">
              {vibeApplyBarText(pendingEdits.length, vibeUiLangOrApp(vibeUiLang, vibeApplyBarAppLang)).ready /* VIBE_APPLY_BAR */}
            </span>
          </div>
          <Button 
            size="sm" 
            onClick={applyPending} 
            disabled={running}
            className="h-8 gap-2 bg-primary px-4 text-xs font-bold uppercase text-primary-foreground shadow-lg shadow-primary/20 hover:scale-105 transition-transform"
          >
            {vibeApplyBarText(pendingEdits.length, vibeUiLangOrApp(vibeUiLang, vibeApplyBarAppLang)).button /* VIBE_APPLY_BAR */} <Rocket className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      <div className="border-t border-border/40 bg-white/[0.01] p-4">
        {chatAnswers.length > 0 && (
          <div className="mb-2 max-h-64 space-y-2 overflow-y-auto" data-testid="vibe-chat-answers">
            {chatAnswers.map((a) => (
              <ChatAnswerCard
                key={a.id}
                result={a}
                onUse={applyChatAnswer}
                onClose={() => setChatAnswers((prev) => prev.filter((x) => x.id !== a.id))}
                disabled={running}
              />
            ))}
          </div>
        )}
        <div className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5" data-testid="vibe-quick-actions">
          <Popover open={chatAskOpen} onOpenChange={setChatAskOpen}>
            <PopoverTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                className="h-7 shrink-0 gap-1.5 rounded-full border-border/30 bg-black/40 px-2.5 text-[10px] hover:border-primary/40 hover:text-primary"
                disabled={chatAsking}
              >
                {chatAsking ? <Loader2 className="h-3 w-3 animate-spin" /> : <MessagesSquare className="h-3 w-3" />} Perguntar ao Vertal Chat
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 space-y-2">
              <p className="text-xs text-muted-foreground">
                O Vertal Chat pesquisa na web, lê páginas e gera imagens. A resposta aparece aqui e você decide se usa no pedido.
              </p>
              <Textarea
                value={chatQuestion}
                onChange={(e) => setChatQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void askChat();
                  }
                }}
                placeholder="Ex.: qual a versão atual do SDK do Stripe e como criar um checkout?"
                aria-label="Pergunta ao Vertal Chat"
                className="min-h-[70px] text-xs"
                disabled={chatAsking}
              />
              <Button size="sm" className="w-full gap-1.5" onClick={() => void askChat()} disabled={chatAsking || chatQuestion.trim().length < 3}>
                {chatAsking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Perguntar
              </Button>
            </PopoverContent>
          </Popover>
          <Button
            size="sm"
            variant="outline"
            className="h-7 shrink-0 gap-1.5 rounded-full border-border/30 bg-black/40 px-2.5 text-[10px] hover:border-primary/40 hover:text-primary"
            onClick={() => void startReview("review")}
            disabled={running}
          >
            <ShieldCheck className="h-3 w-3" /> Revisar código
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 shrink-0 gap-1.5 rounded-full border-border/30 bg-black/40 px-2.5 text-[10px] hover:border-primary/40 hover:text-primary"
            onClick={() => void startReview("improve")}
            disabled={running}
          >
            <Sparkles className="h-3 w-3" /> Sugerir melhorias
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 shrink-0 gap-1.5 rounded-full border-border/30 bg-black/40 px-2.5 text-[10px] hover:border-primary/40 hover:text-primary"
            onClick={() => void fixErrors()}
            disabled={running}
          >
            <Bug className="h-3 w-3" /> Corrigir erros um a um
            {previewErrors.length > 0 && (
              <span className="ml-0.5 rounded-full bg-rose-500/20 px-1.5 font-mono text-[9px] text-rose-300">{previewErrors.length}</span>
            )}
          </Button>
        </div>
        {vibeFilesOn && <VibeFilesBar value={input} onChange={setInput} disabled={running} />}{/* VIBE_FILES */}
        <GlowPromptFrame active={running}>
        <div className="relative group">
          {slashHints.length > 0 && !running && (
            <div className="absolute bottom-full left-0 right-0 z-20 mb-2 overflow-hidden rounded-xl border border-border/40 bg-[#0b0b0b]/95 shadow-2xl backdrop-blur-xl" role="listbox" aria-label="Comandos">
              {slashHints.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => setInput(`${c.name} `)}
                  className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-white/5"
                >
                  <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                  <span className="min-w-0">
                    <span className="font-mono text-xs text-primary">{c.name}</span>
                    {c.argHint && <span className="ml-1.5 text-[10px] text-muted-foreground/60">{c.argHint}</span>}
                    <span className="block truncate text-[11px] text-muted-foreground">{c.description}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={
              isQueueActive(queue)
                ? "Pergunte sobre o item da vez, ou use os botões da fila…"
                : "Peça para criar, corrigir ou refatorar… ou digite / para comandos"
            }
            className="min-h-[60px] w-full resize-none border-border/20 bg-black/60 pl-3 pr-12 pt-3 text-xs font-medium placeholder:text-muted-foreground/40 focus:border-primary/50 focus:ring-primary/20 rounded-xl transition-all"
            disabled={running}
          />
          {running && (
            <Button
              type="button"
              onClick={stopRun}
              variant="outline"
              size="sm"
              aria-label="Parar o agente"
              className="absolute bottom-2.5 right-12 h-8 gap-1 rounded-lg border-destructive/40 px-2 text-[11px] text-destructive hover:bg-destructive hover:text-destructive-foreground"
            >
              <Square className="h-3 w-3" />
              Parar
            </Button>
          )}
          <Button 
            onClick={() => void send()} 
            disabled={running || !input.trim()} 
            size="icon"
            className="absolute bottom-2.5 right-2.5 h-8 w-8 rounded-lg bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground transition-all shadow-[0_0_15px_rgba(201,148,26,0.1)]"
          >
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
        </GlowPromptFrame>
        <p className="mt-2 text-center text-[9px] font-medium tracking-tight text-muted-foreground/40 uppercase">
          Cada conversa guarda memória e código · /plano /proxima /aplicar · /review /fix · commits reais via GitHub quando conectado
        </p>
      </div>

      <Sheet open={connectorsOpen} onOpenChange={setConnectorsOpen}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>Conectores e chaves</SheetTitle>
            <SheetDescription>
              Conectores ligam o app a serviços. As chaves de API ficam guardadas no Cofre de segredos.
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-4">
            <VibeConnectorPanel projectId={projectId || undefined} />
            <Button asChild variant="outline" className="w-full justify-start gap-2">
              <Link to="/connectors">
                <Plug className="h-4 w-4" /> Todos os conectores
              </Link>
            </Button>
          </div>
        </SheetContent>
      </Sheet>
      {/* Vertal Navigator (/navegar): aprovação de pagamento e código 2FA. */}
      <NavigatorApprovalDialog />
      {/* /github: confirmação antes de criar repositório, issue, branch ou PR. */}
      <GithubConfirmDialog />
    </Card>
  );
}

export default VibeCodeAgentChat;
