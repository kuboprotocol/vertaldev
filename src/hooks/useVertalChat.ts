// Vertal Chat: conversa com um agente que usa as ferramentas do Painel Criativo.
//
// Cada mensagem do usuário abre um turno: o agente responde com texto e ações,
// o navegador executa as ações (pelas funções de cada painel) e, quando o agente
// precisa ler o resultado (ex.: resposta de uma API), há uma nova rodada.
//
// Orquestrador v2: leituras independentes (busca, página, clima…) rodam em
// paralelo; ferramenta que falha ganha uma rodada para o agente corrigir;
// tarefas do plano sem dependência entre si rodam juntas; e o usuário pode
// parar o turno a qualquer momento (o que já saiu fica salvo).
import { useCallback, useEffect, useRef, useState } from 'react';
import { beginPageBusy } from '@/lib/pageBusy';
import { kycHandoffClientAllowed } from '@/lib/kyc/flags'; // KYC no celular
import { useKycChatLangSync } from '@/lib/kyc/useKycChatLang'; // KYC no celular: idioma da conversa (flag)
import { isKycStopText, kycChatStopReply, kycStopReasonOf, type KycStopReason } from '../../supabase/functions/_shared/kycHandoff'; // KYC no celular
import { kycChatLang, kycSessionLang } from '@/lib/kyc/chatLang'; // KYC no celular: resposta de parada no idioma da conversa
import { kycLangOfText } from '@/lib/kyc/chatLangDetect';
import { getNavigatorState } from '@/lib/navigator/store';
import { activeConversationKey, readActiveConversation, writeActiveConversation } from '@/lib/vertalChat/activeConversation';
import { supabase } from '@/integrations/supabase/client';
import { notebookSkillsContext, syncArtifactToNotebook } from '@/lib/notebook/chatSync'; // NOTEBOOK_SKILLS: chat grava no Notebook e usa as skills
import { useAuth } from '@/hooks/useAuth';
import { useSubscription } from '@/hooks/useSubscription';
import { conversationService } from '@/services/conversationService';
import { functionErrorCode } from '@/lib/functionError';
import type { ConversationListItem } from '@/types/conversation';
import type { AgentAction, PanelKey, ToolResult } from '@/lib/chatAgent/contract';
import { rememberRequestLang } from '@/lib/voiceClone/i18n';
import {
  EMPTY_EXTRAS,
  decodeMessage,
  encodeMessage,
  historyContent,
  nextArtifactId,
  type Artifact,
  type MessageExtras,
} from '@/lib/chatAgent/artifacts';
import {
  actionLabel, runAction, type ActionOutcome, type ApiApprovalRequest, type FormApprovalDecision, type FormApprovalRequest,
} from '@/lib/chatAgent/runAction';
import { loadConnections } from '@/lib/chatAgent/connections';
import {
  PLAN_LIMITS,
  completePlanTask,
  initPlanState,
  readyPlanTasks,
  startPlanTask,
  type ChatPlanAction,
  type ChatPlanState,
} from '@/lib/chatAgent/brain';
import {
  ORCHESTRATOR_LIMITS,
  budgetToolResults,
  groupActionsForExecution,
  isRetryableFailure,
} from '@/lib/chatAgent/orchestrator';
// Vertal Chat · Arquivos (flag VERTAL_CHAT_FILES_*): anexos nas mensagens, nota para o agente e o que o chat cria guardado.
import { chatFilesHistoryNote, decodeUserFiles, encodeUserFiles, type ChatFileRef } from '../../supabase/functions/_shared/chatFiles/prompt';
import { bindAttachments, hasAttachments, takeAttachments, waitAttachments } from '@/lib/chatFiles/composerStore';
import { autosaveChatArtifacts } from '@/lib/chatFiles/autosave';
import { setChatFilesConversation } from '@/components/vertal-chat/files/events';
import { callWithOneRetry, deniedAgain, isDenialResult, personaV3ClientAllowed } from '@/lib/chatAgent/personaV3Client'; // PERSONA_V3
// LONG_RUN (2026-12-20): tarefa longa até 2000 passos, detecção de laço, parada por créditos e checkpoint no aparelho.
import {
  LONG_RUN_LIMITS, creditsStopLine, loopNudgeSummary, loopStopSummary, newLoopState, parseAgentBudget, recordStep,
  type AgentBudget, type LongRunLang,
} from '../../supabase/functions/_shared/agentLongRun';
import { appendStep, updateStep } from '@/lib/longRun/steps';
import { clearLongRunCheckpoint, longRunLangOf, longRunResumeText, readLongRunCheckpoint, saveLongRunCheckpoint } from '@/lib/longRun/checkpoint';
// BG_TASKS (2026-12-27): saiu da tela no meio do pedido → o servidor continua; ao voltar, a tela mostra o andamento.
import { bgResume, bgStartChat, bgStop, handoffLine, type BgRun } from '@/lib/bgTasks/client';
import { useBgRun } from '@/lib/bgTasks/useBgRun';

export interface ChatStep {
  label: string;
  state: 'running' | 'done' | 'error';
}

export interface VertalMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  extras: MessageExtras;
  /** Só na mensagem em andamento: o que o agente está fazendo agora. */
  steps?: ChatStep[];
  /** LONG_RUN: passos antigos que saíram da tela (a lista mostra só os últimos ~30). */
  stepsHidden?: number;
  pending?: boolean;
  /** O chat guardou ou esqueceu algo da memória neste turno (aviso discreto, não vai para o histórico). */
  memory?: { saved: number; forgotten: number };
  /** Arquivos anexados pelo usuário (Vertal Chat · Arquivos). */
  files?: ChatFileRef[];
  /** Flag do KYC: quando este turno começou (o cartão ao vivo do Navigator só mostra tarefa deste turno). */
  turnStartedAt?: number;
}

export interface PendingApproval extends ApiApprovalRequest {
  resolve: (approved: boolean) => void;
}

/** Cartão de revisão de formulário aberto: só um clique do usuário em Enviar libera o envio. */
export interface PendingFormApproval extends FormApprovalRequest {
  resolve: (decision: FormApprovalDecision) => void;
}

/** Rodadas de ferramentas seguidas (ex.: buscar → ler → responder) antes de o agente ter de responder. */
const MAX_TOOL_ROUNDS = PLAN_LIMITS.maxToolRounds;
/** Teto de chamadas ao agente num turno (plano + ferramentas + síntese). */
const MAX_AGENT_CALLS = PLAN_LIMITS.maxAgentCallsPerTurn;
/** Rodadas extras para o agente corrigir uma ferramenta que falhou. */
const MAX_REPAIR_ROUNDS = ORCHESTRATOR_LIMITS.maxRepairRounds;
/** Resultados de ferramentas que voltam ao agente (os mais recentes). */
const MAX_TOOL_RESULTS = ORCHESTRATOR_LIMITS.maxToolResults;
/** Teto por resumo enviado (o servidor ainda distribui o orçamento entre eles). */
const MAX_RESULT_SUMMARY_CHARS = 6_000;

/** O usuário apertou "Parar": interrompe o turno sem tratar como erro. */
class TurnStopped extends Error {
  constructor() {
    super('stopped');
    this.name = 'TurnStopped';
  }
}

const AGENT_ERRORS: Record<string, string> = {
  deduction_failed: 'Seus créditos acabaram. Recarregue para continuar conversando.',
  insufficient_credits: 'Seus créditos acabaram. Recarregue para continuar conversando.',
  ai_unavailable: 'A IA está indisponível agora. Tente de novo em instantes.',
  invalid_model_output: 'A IA não conseguiu responder desta vez. Tente reformular.',
  invalid_messages: 'Escreva uma mensagem para enviar.',
  Unauthorized: 'Sua sessão expirou. Entre novamente.',
};

interface AgentResponse {
  reply: string;
  actions: AgentAction[];
  memory?: { saved: number; forgotten: number };
  /** Conector Vertal AI (flag no servidor): app com IA sem conector → cartão "Ativar Vertal AI" no chat. */
  vertal_ai_offer?: { video?: boolean };
  /** Auto-continue (flag no servidor): no fim de um ciclo o agente devolve as próximas ações e o chat segue sozinho, até "max" ciclos extras. */
  auto_continue?: { max?: number };
  /** LONG_RUN (flag no servidor): orçamento de passos do pedido (até 2000). */
  agent_budget?: AgentBudget;
}

/** LONG_RUN: créditos acabaram no meio da tarefa (o chat para e avisa, sem erro vermelho). */
class CreditsOut extends Error {
  constructor() {
    super('credits_out');
    this.name = 'CreditsOut';
  }
}
/** LONG_RUN: limite de mensagens por minuto (o chat espera e segue sozinho). */
class RateLimited extends Error {
  constructor() {
    super('rate_limited');
    this.name = 'RateLimited';
  }
}

interface AgentCallOptions {
  conversationId?: string | null;
  /** Última rodada: o servidor manda responder sem novas ações. */
  final?: boolean;
  /** Plano em execução (tarefa atual ou fase final). */
  plan?: ChatPlanState;
  /** Cancela a chamada quando o usuário para o turno. */
  signal?: AbortSignal;
  /** Contexto extra de um preset do chat (ex.: Dona Maria Pix: persona e conector escolhido). Nunca leva chaves. */
  extraContext?: Record<string, unknown>;
  /** LONG_RUN: tarefa longa em andamento (créditos/limite viram parada/espera, não erro). */
  longRun?: boolean;
}

async function callAgent(
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  toolResults: ToolResult[],
  options: AgentCallOptions = {},
): Promise<AgentResponse> {
  const results = budgetToolResults(toolResults, { max: MAX_TOOL_RESULTS, perResultMax: MAX_RESULT_SUMMARY_CHARS });
  const { data, error } = await supabase.functions.invoke<AgentResponse>('creative-router', {
    ...(options.signal ? { signal: options.signal } : {}),
    body: {
      tool: 'agent_chat',
      messages: history,
      agent: {
        ...(results.length ? { tool_results: results } : {}),
        ...(options.final ? { final: true } : {}),
        // Este cliente sabe continuar sozinho; o servidor só usa isso com a flag ligada para a conta.
        auto_continue: true,
        long_run: true, // LONG_RUN: o servidor devolve agent_budget quando a flag vale para a conta
        ...(options.plan ? { plan: options.plan } : {}),
        context: {
          ...(options.extraContext ?? {}),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          connections: loadConnections(),
          ...notebookSkillsContext(history), // NOTEBOOK_SKILLS: skills do próprio Notebook que combinam com o pedido (DADOS)
          ...(options.conversationId ? { conversation_id: options.conversationId } : {}),
        },
      },
    },
  });
  if (options.signal?.aborted) throw new TurnStopped();
  if (error) {
    const code = await functionErrorCode(error);
    if (options.longRun && (code === 'deduction_failed' || code === 'insufficient_credits')) throw new CreditsOut(); // LONG_RUN
    if (options.longRun && code?.startsWith('rate_limit_exceeded')) throw new RateLimited(); // LONG_RUN
    if (code?.startsWith('rate_limit_exceeded')) throw new Error('Muitas mensagens em pouco tempo. Aguarde um minuto.');
    throw new Error((code && AGENT_ERRORS[code]) || 'Não foi possível responder agora. Tente de novo.');
  }
  if (!data || typeof data.reply !== 'string' || !Array.isArray(data.actions)) throw new Error('Resposta inesperada do chat.');
  return data;
}

const titleOf = (text: string) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 48 ? `${clean.slice(0, 47)}…` : clean || 'Nova conversa';
};

export function useVertalChat(options: {
  /** `extra` leva o que o painel precisa abrir (o design do figCraft). */
  onOpenPanel: (panel: PanelKey, extra?: { designId?: string }) => void;
  onArtifact: (artifact: Artifact) => void;
  onChatOnly: (chatOnly: boolean) => void;
  /** Preset do chat (ex.: Dona Maria Pix): contexto extra enviado ao agente em cada rodada. */
  agentContext?: () => Record<string, unknown> | undefined;
  /** Preset do chat: roda antes de cada ação do agente (ex.: salvar o catálogo da loja). Falhas não derrubam a ação. */
  beforeAction?: (action: AgentAction) => Promise<void> | void;
  /** Escopo da conversa lembrada na aba. Padrão: o caminho da tela (cada chat lembra a sua). */
  persistScope?: string;
}) {
  const { user } = useAuth();
  const { subscription, canEdit, editsRemaining, incrementEdit, refetch: refetchCredits } = useSubscription();
  const [messages, setMessages] = useState<VertalMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ConversationListItem[]>([]);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [approval, setApproval] = useState<PendingApproval | null>(null);
  const [formApproval, setFormApproval] = useState<PendingFormApproval | null>(null);
  /** Prévia ao vivo do app em construção. */
  const [livePreview, setLivePreview] = useState<string | null>(null);
  /** Cartão "Ativar Vertal AI" pendente (some ao mandar a próxima mensagem). */
  const [vertalAiOffer, setVertalAiOffer] = useState<{ video: boolean } | null>(null);
  /** LONG_RUN: tarefa longa cortada nesta conversa (aba fechou, rede caiu): oferece retomar. */
  const [longRunResume, setLongRunResume] = useState<{ steps: number; maxSteps: number } | null>(null);

  // Refs: o turno do agente é longo e não pode ler estado velho de um render anterior.
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const conversationRef = useRef(conversationId);
  conversationRef.current = conversationId;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const allowedHostsRef = useRef(new Set<string>());
  const planRef = useRef({ subscription, canEdit, incrementEdit });
  planRef.current = { subscription, canEdit, incrementEdit };
  /** Turno em andamento (para o botão Parar). */
  const abortRef = useRef<AbortController | null>(null);
  /** Aprovação aberta agora (Parar responde "não" por ela). */
  const approvalRef = useRef<PendingApproval | null>(null);
  const formApprovalRef = useRef<PendingFormApproval | null>(null);
  /** Fila de aprovações: com ações em paralelo, uma pergunta por vez na tela. */
  const approvalQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  /** BG_TASKS: entrega o pedido em andamento ao servidor (tela escondida, outra conversa, outra página). */
  const handoffRef = useRef<(() => void) | null>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const [bgContinuing, setBgContinuing] = useState(false);

  useKycChatLangSync(messages); // KYC no celular: o cartão e a página do celular falam o idioma da conversa (só com a flag)

  // Arquivos novos entram na conversa aberta.
  useEffect(() => {
    setChatFilesConversation(conversationId);
  }, [conversationId]);

  const refreshConversations = useCallback(async () => {
    if (!user?.id) return;
    try {
      setConversations(await conversationService.listConversations(user.id, { archived: false, limit: 40, offset: 0 }));
    } catch {
      // A lista é secundária: a conversa atual continua funcionando.
    }
  }, [user?.id]);

  useEffect(() => {
    void refreshConversations();
  }, [refreshConversations]);

  // A conversa aberta fica lembrada na aba: recarregar/voltar reabre a mesma conversa, nunca um chat vazio.
  // Escopo = tela do chat (/creative/chat, Dona Maria Pix…): cada chat lembra a sua conversa.
  const persistScope = options.persistScope ?? (typeof window !== 'undefined' ? window.location.pathname : 'vertal');
  const activeKey = user?.id ? activeConversationKey(user.id, persistScope) : null;
  const activeKeyRef = useRef(activeKey);
  activeKeyRef.current = activeKey;
  useEffect(() => {
    if (activeKey && conversationId) writeActiveConversation(activeKey, conversationId);
  }, [activeKey, conversationId]);

  // Enquanto o chat trabalha, a página não recarrega (versão nova do site espera o pedido terminar).
  useEffect(() => {
    if (!busy) return;
    return beginPageBusy();
  }, [busy]);

  const newConversation = useCallback(() => {
    handoffRef.current?.(); // BG_TASKS: o pedido em andamento segue no servidor (sem a flag: nada)
    if (activeKeyRef.current) writeActiveConversation(activeKeyRef.current, null);
    setConversationId(null);
    setMessages([]);
    setError(null);
    setLivePreview(null);
    setVertalAiOffer(null);
    allowedHostsRef.current = new Set();
  }, []);

  const openConversation = useCallback(async (id: string, opts: { restoring?: boolean } = {}) => {
    if (id !== conversationRef.current) handoffRef.current?.(); // BG_TASKS: trocar de conversa não para o pedido
    setLoadingConversation(true);
    setError(null);
    setVertalAiOffer(null);
    try {
      const rows = await conversationService.loadConversation(id);
      setConversationId(id);
      allowedHostsRef.current = new Set();
      setMessages(
        rows.map((row) => {
          const { text: raw, extras } = decodeMessage(row.content);
          const { text, files } = row.role === 'user' ? decodeUserFiles(raw) : { text: raw, files: [] as ChatFileRef[] };
          return { id: row.id, role: row.role, text, extras, ...(files.length ? { files } : {}) };
        }),
      );
    } catch {
      // Reabrir sozinho (depois de recarregar) não mostra erro: a conversa pode ter sido apagada.
      if (opts.restoring) {
        if (activeKeyRef.current) writeActiveConversation(activeKeyRef.current, null);
      } else setError('Não foi possível abrir esta conversa.');
    } finally {
      setLoadingConversation(false);
    }
  }, []);

  // Ao montar (página recarregada, erro com "Tentar de novo", volta de outra tela): reabre a conversa da aba.
  const restoredForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeKey || restoredForRef.current === activeKey) return;
    restoredForRef.current = activeKey;
    if (conversationRef.current || messagesRef.current.length) return;
    const id = readActiveConversation(activeKey);
    if (id) void openConversation(id, { restoring: true });
  }, [activeKey, openConversation]);

  // BG_TASKS: tarefa desta conversa no servidor. Terminou → recarrega a conversa (a resposta já está gravada).
  const bg = useBgRun(conversationId, 'chat', {
    onFinished: (run: BgRun) => {
      if (!busyRef.current && conversationRef.current === run.conversation_id) void openConversation(run.conversation_id);
    },
  });
  const bgOnRef = useRef(bg.enabled);
  bgOnRef.current = bg.enabled;
  const bgRefreshRef = useRef(bg.refresh);
  bgRefreshRef.current = bg.refresh;

  // BG_TASKS: a tela foi para o fundo, a página fechou ou o chat saiu da tela → entrega ao servidor.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => { if (document.visibilityState === 'hidden') handoffRef.current?.(); };
    const onPageHide = () => handoffRef.current?.();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      handoffRef.current?.();
    };
  }, []);

  const removeConversation = useCallback(async (id: string) => {
    // CHAT_LIST_REFRESH (07/12): a linha some na hora (antes ficava ~3 s até a lista recarregar); erro → recarrega.
    setConversations((prev) => prev.filter((c) => c.id !== id));
    try {
      await conversationService.deleteConversation(id);
      if (conversationRef.current === id) newConversation();
      await refreshConversations();
    } catch {
      setError('Não foi possível excluir a conversa.');
      void refreshConversations();
    }
  }, [newConversation, refreshConversations]);

  const renameConversation = useCallback(async (id: string, title: string) => {
    try {
      await conversationService.updateConversation(id, { title: title.trim() || 'Sem título' });
      await refreshConversations();
    } catch {
      setError('Não foi possível renomear a conversa.');
    }
  }, [refreshConversations]);

  const pinConversation = useCallback(async (id: string, pinned: boolean) => {
    try {
      await conversationService.pinConversation(id, pinned);
      await refreshConversations();
    } catch {
      setError('Não foi possível fixar a conversa.');
    }
  }, [refreshConversations]);

  /** Pergunta ao usuário antes de cada chamada de API (um domínio aprovado vale para a conversa). */
  const approveApi = useCallback((request: ApiApprovalRequest) => {
    const ask = (): Promise<boolean> => {
      if (abortRef.current?.signal.aborted) return Promise.resolve(false);
      // Rechecado na vez dele: uma aprovação anterior da fila pode ter liberado o domínio.
      if (allowedHostsRef.current.has(request.host) && request.secrets.length === 0 && request.method === 'GET') {
        return Promise.resolve(true);
      }
      return new Promise<boolean>((resolve) => {
        const pending: PendingApproval = {
          ...request,
          resolve: (approved) => {
            if (approvalRef.current !== pending) return;
            if (approved) allowedHostsRef.current.add(request.host);
            approvalRef.current = null;
            setApproval(null);
            resolve(approved);
          },
        };
        approvalRef.current = pending;
        setApproval(pending);
      });
    };
    const run = approvalQueueRef.current.then(ask, ask);
    approvalQueueRef.current = run.catch(() => undefined);
    return run;
  }, []);

  /** Revisão de formulário: nunca é automática (nem para domínio já aprovado). Mesma fila das aprovações de API. */
  const approveForm = useCallback((request: FormApprovalRequest) => {
    const ask = (): Promise<FormApprovalDecision> => {
      if (abortRef.current?.signal.aborted) return Promise.resolve({ action: 'cancel' });
      return new Promise<FormApprovalDecision>((resolve) => {
        const pending: PendingFormApproval = {
          ...request,
          resolve: (decision) => {
            if (formApprovalRef.current !== pending) return;
            formApprovalRef.current = null;
            setFormApproval(null);
            resolve(decision);
          },
        };
        formApprovalRef.current = pending;
        setFormApproval(pending);
      });
    };
    const run = approvalQueueRef.current.then(ask, ask);
    approvalQueueRef.current = run.catch(() => undefined);
    return run;
  }, []);

  /** Para o turno em andamento. O que já saiu (texto e criações) fica na conversa. */
  const stop = useCallback(() => {
    const controller = abortRef.current;
    if (!controller || controller.signal.aborted) return;
    controller.abort();
    approvalRef.current?.resolve(false);
    formApprovalRef.current?.resolve({ action: 'cancel' });
  }, []);

  const sendRef = useRef<((raw: string) => Promise<void>) | null>(null); // LONG_RUN: retomar usa o send atual
  const send = useCallback(async (raw: string) => {
    const text = raw.trim();
    if (!text || busy || !user?.id) return;
    rememberRequestLang(text); // idioma do pedido: painéis sem i18n próprio (Clonador de voz) seguem a língua da conversa
    setBusy(true);
    setError(null);
    setVertalAiOffer(null);
    // PERSONA_V3 (flag + allowlist no cliente): recusa no cartão vale para o pedido inteiro, progresso real, 1 nova tentativa sozinha.
    const v3 = personaV3ClientAllowed(user.id);
    // KYC no celular (flag + allowlist no cliente): turno guardado assim que o navegador começa; sem repetir sozinho após o fim da verificação.
    const kycOn = kycHandoffClientAllowed(user.id);
    let kycStoppedThisTurn = false;
    /** KYC no celular: por que a verificação terminou neste pedido (o chat encerra o pedido aqui e espera o usuário). */
    let kycStopReason: KycStopReason | null = null;
    const kycStopReply = () => kycChatStopReply(kycStopReason, kycLangOfText(text) ?? kycSessionLang(getNavigatorState().sessionId) ?? kycChatLang());
    /** Linha já gravada deste turno (o fim troca o conteúdo em vez de inserir outra). */
    let savedRowId: string | null = null;
    /** BG_TASKS: pedido entregue ao servidor (a pessoa saiu da tela); resolve com o id da tarefa ou null. */
    let handoff: Promise<string | null> | null = null;
    let myHandoff: (() => void) | null = null;
    let liveNav: Artifact | null = null;
    let checkpointing: Promise<void> = Promise.resolve();
    const deniedThisTurn = new Set<string>();

    // Parar: cancela a chamada ao agente em voo e larga a ação em andamento (ela termina sozinha).
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;
    const stopped = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(new TurnStopped()), { once: true });
    });
    stopped.catch(() => undefined);
    const guard = <T,>(work: Promise<T>): Promise<T> =>
      signal.aborted ? Promise.reject(new TurnStopped()) : Promise.race([work, stopped]);
    const checkStop = () => {
      if (signal.aborted) throw new TurnStopped();
    };

    // Anexos do compositor: espera terminarem de ser lidos (o botão mostra que o chat está trabalhando).
    let files: ChatFileRef[] = [];
    if (hasAttachments()) {
      await waitAttachments();
      files = takeAttachments();
    }
    const userMessage: VertalMessage = { id: crypto.randomUUID(), role: 'user', text, extras: EMPTY_EXTRAS, ...(files.length ? { files } : {}) };
    const draftId = crypto.randomUUID();
    const draft: VertalMessage = { id: draftId, role: 'assistant', text: '', extras: { artifacts: [], panels: [], errors: [] }, steps: [], pending: true, ...(kycOn ? { turnStartedAt: Date.now() } : {}) };
    const before = messagesRef.current;
    setMessages([...before, userMessage, draft]);

    const patchDraft = (fn: (m: VertalMessage) => VertalMessage) =>
      setMessages((list) => list.map((m) => (m.id === draftId ? fn(m) : m)));

    // Estado do turno fora do try: se o usuário parar, o que já saiu é salvo.
    const known: Artifact[] = before.flatMap((m) => m.extras.artifacts);
    const made: Artifact[] = [];
    const panels: PanelKey[] = [];
    const errors: string[] = [];
    const memory = { saved: 0, forgotten: 0 };
    /** Texto já mostrado ao usuário e resultados das etapas do plano (para salvar se parar). */
    let shownText = '';
    const planNotes: string[] = [];

    let convId = conversationRef.current;
    const finish = async (finalText: string) => {
      const extras: MessageExtras = { artifacts: [...made], panels: [...panels], errors: [...errors] };
      patchDraft((m) => ({
        ...m, text: finalText, extras, steps: undefined, stepsHidden: undefined, pending: false,
        ...(memory.saved || memory.forgotten ? { memory: { ...memory } } : {}),
      }));
      await checkpointing.catch(() => undefined);
      if (convId && savedRowId) {
        // KYC no celular: o turno já estava guardado (tarefa em andamento); agora vira o turno final.
        await conversationService.updateMessageContent(savedRowId, encodeMessage(finalText, extras))
          .catch(() => conversationService.addMessage(convId!, 'assistant', encodeMessage(finalText, extras)));
      } else if (convId) await conversationService.addMessage(convId, 'assistant', encodeMessage(finalText, extras));
      // O que o chat criou fica guardado e pesquisável (só com Arquivos liberado; falha não afeta a conversa).
      if (convId && made.length) void autosaveChatArtifacts(user.id, convId, [...made]);
      void refreshConversations();
      void refetchCredits();
    };

    /** KYC no celular: grava (ou atualiza) o turno em andamento com o que já saiu + o cartão da tarefa do navegador. */
    const checkpoint = (live: { task: string; sessionId: string; runId: string | null; startedAt: number }) => {
      if (!kycOn || !convId) return;
      const id = liveNav?.id ?? `nav-live-${live.startedAt.toString(36)}`;
      liveNav = { id, kind: 'navigator', title: live.task.slice(0, 80), task: live.task, ok: false, answer: '', steps: [], live: { sessionId: live.sessionId, runId: live.runId, startedAt: live.startedAt } } as Artifact;
      const content = encodeMessage(shownText || 'Trabalhando no navegador…', { artifacts: [...made, liveNav], panels: [...panels], errors: [...errors] });
      const conv = convId;
      checkpointing = checkpointing.then(async () => {
        if (savedRowId) await conversationService.updateMessageContent(savedRowId, content);
        else savedRowId = (await conversationService.addMessage(conv, 'assistant', content)).id;
      }).catch(() => undefined);
    };

    try {
      if (!convId) {
        const conv = await conversationService.createConversation(user.id, { title: titleOf(text), model_used: 'vertal-agent' });
        convId = conv.id;
        setConversationId(conv.id);
        conversationRef.current = conv.id;
      }
      await conversationService.addMessage(convId, 'user', encodeUserFiles(text, files));
      if (files.length) void bindAttachments(files, convId);
      checkStop();

      const history = [...before, userMessage].map((m) => ({
        role: m.role,
        content: m.files?.length
          ? `${historyContent(m.text, m.extras)}\n${chatFilesHistoryNote(m.files, { withExcerpt: m === userMessage })}`
          : historyContent(m.text, m.extras),
      }));
      let calls = 0;
      const conversationForAgent = convId;
      // BG_TASKS: o que já saiu deste pedido (para entregar ao servidor se a pessoa sair da tela no meio).
      const bgSnap = { replies: [] as string[], toolResults: [] as ToolResult[], round: 0, inFlight: new Map<number, string>(), inPlan: false };

      // Ids reservados: ações em paralelo não podem pegar o mesmo a1, a2…
      const reservedIds: Array<{ id: string }> = [];
      const newId = () => {
        const id = nextArtifactId([...known, ...made, ...reservedIds]);
        reservedIds.push({ id });
        return id;
      };

      // LONG_RUN: a lista na tela guarda só os últimos ~30 passos (stepsHidden conta os que saíram); índices continuam absolutos.
      const viewOf = (m: VertalMessage) => ({ steps: m.steps ?? [], stepsHidden: m.stepsHidden ?? 0 });
      const addStep = (label: string) => patchDraft((m) => ({ ...m, ...appendStep<ChatStep>(viewOf(m), { label, state: 'running' }) }));
      const finishStep = (index: number, state: ChatStep['state']) =>
        patchDraft((m) => ({ ...m, ...updateStep<ChatStep>(viewOf(m), index, (s) => ({ ...s, state })) }));
      const relabelStep = (index: number, label: string) => // PERSONA_V3: progresso do Vibe Code no próprio passo
        patchDraft((m) => ({ ...m, ...updateStep<ChatStep>(viewOf(m), index, (s) => (s.state === 'running' ? { ...s, label } : s)) }));
      let stepCount = 0;
      const pushStep = (label: string) => {
        addStep(label);
        return stepCount++;
      };

      /** Executa uma ação e já reflete o resultado na tela (passo, artefato, painel). */
      const runOne = async (action: AgentAction): Promise<ActionOutcome> => {
        checkStop();
        if (v3 && deniedAgain(action, deniedThisTurn)) {
          // PERSONA_V3: o usuário já disse "Não permitir" para esta ferramenta neste pedido; o cartão não volta.
          return { result: { tool: action.tool, ok: false, summary: 'O usuário já recusou esta ação neste pedido. Não peça de novo; diga em uma frase que nada foi feito.' } };
        }
        if (kycOn && kycStoppedThisTurn && action.tool === 'navigator' && action.op === 'run') {
          // KYC no celular: a verificação acabou de terminar (cancelada, vencida…) neste pedido; não abre outro cartão sozinho.
          return { result: { tool: action.tool, ok: false, summary: 'A verificação no celular já terminou neste pedido. Não reabro sozinho: diga ao usuário em uma frase e espere ele pedir de novo.' } };
        }
        const step = pushStep(actionLabel(action));
        bgSnap.inFlight.set(step, actionLabel(action)); // BG_TASKS
        try {
          await optionsRef.current.beforeAction?.(action);
        } catch {
          // Gancho do preset é secundário: a ação segue.
        }
        const outcome = await guard(runAction(action, {
          userId: user.id,
          artifacts: [...known, ...made],
          newId,
          approveApi,
          approveForm,
          onAppPreview: setLivePreview,
          appBlockedReason: () => {
            const plan = planRef.current;
            if (!plan.subscription?.is_active && !plan.canEdit) return 'Construir aplicativos precisa de um plano ativo. Veja os planos em Preços.';
            if (!plan.canEdit) return 'Suas edições do plano acabaram. Recarregue para continuar construindo.';
            return null;
          },
          chargeAppEdit: () => planRef.current.incrementEdit(),
          setChatOnly: (value) => optionsRef.current.onChatOnly(value),
          chatConversationId: conversationForAgent,
          ...(v3 ? { onProgress: (label: string) => relabelStep(step, label) } : {}), // PERSONA_V3
          ...(kycOn ? { onNavigatorLive: checkpoint } : {}), // KYC no celular: turno guardado durante a tarefa
        }).catch((e: unknown): ActionOutcome => {
          // runAction não lança, mas um painel novo poderia: vira falha da ação, não do turno.
          const message = e instanceof Error && e.message ? e.message : 'Algo deu errado ao executar esta ferramenta.';
          return { error: message, result: { tool: action.tool, ok: false, summary: message } };
        }));
        bgSnap.inFlight.delete(step); // BG_TASKS
        if (action.tool === 'app') setLivePreview(null);
        if (v3 && isDenialResult(outcome.result)) deniedThisTurn.add(action.tool); // PERSONA_V3
        if (kycOn && action.tool === 'navigator' && (outcome.kycStop || (outcome.artifact?.kind === 'navigator' && isKycStopText(outcome.artifact.answer)))) {
          kycStoppedThisTurn = true;
          kycStopReason = outcome.kycStop ?? (outcome.artifact?.kind === 'navigator' ? kycStopReasonOf(outcome.artifact.answer) : null) ?? 'other';
        }
        if (outcome.error) errors.push(outcome.error);
        if (outcome.panel && !panels.includes(outcome.panel)) panels.push(outcome.panel);
        if (outcome.artifact) {
          // Uma edição devolve o mesmo id: substitui a versão anterior desta mensagem.
          const at = made.findIndex((a) => a.id === outcome.artifact!.id);
          if (at >= 0) made[at] = outcome.artifact;
          else made.push(outcome.artifact);
          optionsRef.current.onArtifact(outcome.artifact);
          void syncArtifactToNotebook(outcome.artifact, conversationRef.current); // NOTEBOOK_SKILLS: grava no Notebook sem perguntar
        }
        finishStep(step, outcome.error || !outcome.result.ok ? 'error' : 'done');
        patchDraft((m) => ({ ...m, extras: { artifacts: [...made], panels: [...panels], errors: [...errors] } }));
        if (outcome.panel) optionsRef.current.onOpenPanel(outcome.panel, outcome.figcraft);
        return outcome;
      };

      /**
       * Laço do agente: pergunta → ações → resultados → nova rodada, até o agente
       * responder sem ações ou acabar o limite de rodadas (aí ele responde com o que tem).
       */
      /** LONG_RUN: estado da tarefa longa deste pedido (orçamento vem do servidor na 1ª resposta). */
      const longRun: { budget: AgentBudget | null; loop: ReturnType<typeof newLoopState>; lang: LongRunLang; progress: string[]; creditsOut: boolean; rateWaits: number } = {
        budget: null, loop: newLoopState(), lang: longRunLangOf(text), progress: [], creditsOut: false, rateWaits: 0,
      };
      // BG_TASKS: com a flag, sair da tela (ou trocar de conversa/página) entrega o pedido ao servidor, que continua.
      if (bgOnRef.current) {
        myHandoff = () => {
          if (handoff || signal.aborted || bgSnap.inPlan) return; // modo plano segue no aparelho como antes
          handoff = bgStartChat({
            conversationId: conversationForAgent,
            request: text,
            lang: longRun.lang,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            history,
            replies: bgSnap.replies,
            toolResults: bgSnap.toolResults,
            round: bgSnap.round,
            steps: longRun.loop.steps,
            ...(longRun.budget ? { maxSteps: longRun.budget.max_steps } : {}),
            inFlight: [...bgSnap.inFlight.values()],
            connections: loadConnections(),
          });
          controller.abort(); // o aparelho para aqui; o servidor segue do mesmo ponto
          approvalRef.current?.resolve(false);
          formApprovalRef.current?.resolve({ action: 'cancel' });
        };
        handoffRef.current = myHandoff;
      }
      const runLoop = async (opts: { plan?: ChatPlanState; show: boolean }) => {
        const replies: string[] = [];
        let toolResults: ToolResult[] = [];
        let planAction: ChatPlanAction | undefined;
        let repairs = 0;
        // Auto-continue: cada ciclo extra ganha um novo orçamento de rodadas/chamadas (o teto vem do servidor).
        let segment = 0;
        let callsCap: number = MAX_AGENT_CALLS;
        // LONG_RUN: com orçamento do servidor, o laço segue até o agente terminar, o teto de passos, o detector de laço
        // ou o saldo. Sem orçamento (flag desligada), tudo fica exatamente como antes.
        let roundsCap: number = MAX_TOOL_ROUNDS;
        let forceFinal = false;
        for (let round = 0; round <= roundsCap && calls < callsCap; round++) {
          checkStop();
          if (opts.show && !opts.plan) bgSnap.round = round; // BG_TASKS
          const budgetOn = !!longRun.budget && !opts.plan;
          const last = budgetOn
            ? forceFinal || longRun.loop.steps >= longRun.budget!.max_steps || calls >= callsCap - 1
            : round === MAX_TOOL_ROUNDS || calls >= callsCap - 1;
          calls++;
          const sentReplies = budgetOn ? replies.slice(-LONG_RUN_LIMITS.repliesKept) : replies; // LONG_RUN: contexto não cresce sem fim
          const ask = () => callAgent(
            round === 0 ? history : [...history, { role: 'assistant' as const, content: sentReplies.join('\n\n') || '(executando ferramentas)' }],
            round === 0 ? [] : toolResults,
            { conversationId: conversationForAgent, final: round > 0 && last, plan: opts.plan, signal, extraContext: optionsRef.current.agentContext?.(), longRun: !!longRun.budget },
          );
          let turn: AgentResponse;
          try {
            turn = await guard(v3 ? callWithOneRetry(ask, { isStop: (e) => e instanceof TurnStopped || signal.aborted || e instanceof CreditsOut || e instanceof RateLimited }) : ask()); // PERSONA_V3: 1 nova tentativa sozinha
          } catch (e) {
            if (e instanceof CreditsOut) {
              // LONG_RUN: saldo acabou → para aqui, guarda o que saiu e avisa (sem erro vermelho).
              replies.push(creditsStopLine(longRun.loop.steps, longRun.lang));
              longRun.creditsOut = true;
              if (opts.show) { shownText = replies.join('\n\n'); patchDraft((m) => ({ ...m, text: shownText })); }
              break;
            }
            if (e instanceof RateLimited && longRun.rateWaits < 5) {
              // LONG_RUN: limite por minuto → espera e tenta a mesma rodada de novo.
              longRun.rateWaits++;
              const waitStep = pushStep(longRun.lang === 'en' ? 'Waiting a minute (message limit)' : longRun.lang === 'es' ? 'Esperando un minuto (límite de mensajes)' : 'Esperando um minuto (limite de mensagens)');
              await guard(new Promise((r) => setTimeout(r, 30_000)));
              finishStep(waitStep, 'done');
              calls--;
              round--;
              continue;
            }
            throw e;
          }
          if (!longRun.budget && turn.agent_budget) {
            longRun.budget = parseAgentBudget(turn.agent_budget);
            if (longRun.budget) {
              roundsCap = longRun.budget.max_calls;
              callsCap = Math.max(callsCap, longRun.budget.max_calls);
            }
          }
          if (turn.memory) {
            memory.saved += turn.memory.saved;
            memory.forgotten += turn.memory.forgotten;
          }
          if (turn.reply) replies.push(turn.reply);
          if (opts.show && !opts.plan) bgSnap.replies = [...replies]; // BG_TASKS
          if (turn.vertal_ai_offer) setVertalAiOffer({ video: !!turn.vertal_ai_offer.video });
          if (opts.show) {
            shownText = replies.join('\n\n');
            patchDraft((m) => ({ ...m, text: shownText }));
          }
          const plan = !opts.plan && round === 0 ? turn.actions.find((a): a is ChatPlanAction => a.tool === 'plan') : undefined;
          if (plan) {
            planAction = plan;
            break;
          }
          const actions = turn.actions.filter((a) => a.tool !== 'plan');
          if (actions.length === 0) break;
          if (last && longRun.budget && !opts.plan) break; // LONG_RUN: rodada final (teto/laço/saldo) não executa mais nada
          if (last) {
            // Ciclo no limite com trabalho pendente: segue sozinho (nunca pede "continue"), até o teto do servidor.
            const max = Math.min(Math.max(Number(turn.auto_continue?.max ?? 0), 0), 5);
            if (opts.plan || round === 0 || segment >= max) break;
            segment++;
            callsCap = calls + MAX_AGENT_CALLS;
            round = 0;
            finishStep(pushStep(`Continuando sozinho (${segment}/${max})`), 'done');
          }

          // Leituras independentes rodam juntas; o resto, uma por vez e na ordem pedida.
          const outcomes: ActionOutcome[] = [];
          for (const group of groupActionsForExecution(actions)) {
            checkStop();
            outcomes.push(...(group.length > 1 ? await Promise.all(group.map(runOne)) : [await runOne(group[0])]));
          }
          if (kycOn && kycStoppedThisTurn) {
            // KYC no celular (06/12): a verificação terminou (cancelada, vencida…) neste pedido. O chat NÃO pede
            // outra rodada ao modelo (era assim que ele "tentava de novo uma vez"): responde curto e espera.
            replies.push(kycStopReply());
            if (opts.show) {
              shownText = replies.join('\n\n');
              patchDraft((m) => ({ ...m, text: shownText }));
            }
            break;
          }
          // Resultados acumulam entre rodadas (ex.: a busca continua visível quando o agente lê uma página).
          toolResults = [...toolResults, ...outcomes.map((o) => o.result)].slice(-MAX_TOOL_RESULTS);
          let followUp = outcomes.some((o) => o.needsFollowUp);
          if (longRun.budget && !opts.plan) {
            // LONG_RUN: conta os passos e vigia laço (mesma ação falhando de novo e de novo).
            for (let i = 0; i < outcomes.length; i++) {
              const ok = !outcomes[i].error && outcomes[i].result.ok !== false;
              const rec = recordStep(longRun.loop, (actions[i] ?? { tool: outcomes[i].result.tool }) as unknown as Record<string, unknown>, ok);
              longRun.loop = rec.state;
              if (rec.verdict === 'nudge') toolResults = [...toolResults, { tool: 'vertal_loop_guard', ok: false, summary: loopNudgeSummary(String(outcomes[i].result.tool), rec.repeats, longRun.lang) }].slice(-MAX_TOOL_RESULTS);
              if (rec.verdict === 'stop' && !forceFinal) {
                forceFinal = true;
                toolResults = [...toolResults, { tool: 'vertal_loop_guard', ok: false, summary: loopStopSummary(rec.state.stopReason, rec.state.steps, longRun.lang) }].slice(-MAX_TOOL_RESULTS);
              }
            }
            if (longRun.loop.steps >= longRun.budget.max_steps && !forceFinal) {
              forceFinal = true;
              toolResults = [...toolResults, { tool: 'vertal_loop_guard', ok: false, summary: loopStopSummary('budget', longRun.loop.steps, longRun.lang) }].slice(-MAX_TOOL_RESULTS);
            }
            longRun.progress.push(...outcomes.filter((o) => !o.error && o.result.ok !== false).map((o) => String(o.result.summary ?? o.result.tool).split('\n')[0].slice(0, 140)));
            longRun.progress = longRun.progress.slice(-12);
            saveLongRunCheckpoint({ conversationId: conversationForAgent, request: text, steps: longRun.loop.steps, maxSteps: longRun.budget.max_steps, progress: longRun.progress });
            // Falha que o agente pode corrigir: segue (o detector de laço é quem para), em vez de 1 só correção.
            if (!followUp && outcomes.some((o) => isRetryableFailure(o.result))) followUp = true;
            if (forceFinal) followUp = true; // uma rodada final para dizer o que foi feito e o que falta
          }
          // Autocorreção: uma ferramenta falhou por algo que o agente pode ajustar → ele ganha uma rodada.
          if (!followUp && repairs < MAX_REPAIR_ROUNDS && outcomes.some((o) => isRetryableFailure(o.result))) {
            repairs++;
            followUp = true;
          }
          if (opts.show && !opts.plan) bgSnap.toolResults = [...toolResults]; // BG_TASKS
          if (!followUp) break;
        }
        return { replies, planAction };
      };

      const first = await runLoop({ show: true });
      let replies = first.replies;

      // Modo plano (motor do Vibe Code): tarefas independentes rodam juntas, depois a síntese revisada.
      if (first.planAction) {
        bgSnap.inPlan = true; // BG_TASKS: o modo plano não passa para o servidor (segue no aparelho)
        let state = initPlanState(first.planAction);
        const intro = first.replies.join('\n\n');
        const total = state.tasks.length;
        let position = 0;
        while (state.phase === 'execute') {
          checkStop();
          if (kycOn && kycStoppedThisTurn) break; // KYC no celular: a verificação terminou neste pedido; o plano para aqui
          // Sempre sobra uma chamada para a síntese final.
          const budget = MAX_AGENT_CALLS - 1 - calls;
          const batch = readyPlanTasks(state, Math.min(PLAN_LIMITS.maxParallelTasks, budget));
          if (batch.length === 0) break;
          const snapshot = state;
          const runs = await Promise.all(batch.map(async (task) => {
            const step = pushStep(`Etapa ${++position}/${total}: ${task.title}`);
            try {
              const run = await runLoop({ plan: startPlanTask(snapshot, task.id), show: false });
              const result = run.replies.join(' ').trim();
              finishStep(step, result ? 'done' : 'error');
              return { task, ok: result.length > 0, result };
            } catch (e) {
              if (e instanceof TurnStopped) throw e;
              // Uma etapa que falha não derruba o plano: fica bloqueada e o resto segue.
              finishStep(step, 'error');
              return { task, ok: false, result: e instanceof Error ? e.message : 'Falhou.' };
            }
          }));
          for (const r of runs) {
            state = completePlanTask(state, r.task.id, r.ok, r.result || 'Sem resultado.');
            if (r.ok) planNotes.push(`**${r.task.title}:** ${r.result}`);
          }
        }
        if (state.phase !== 'final') state = { ...state, current: undefined, phase: 'final' };
        if (kycOn && kycStoppedThisTurn) {
          // KYC no celular: sem síntese (seria outra rodada do modelo); só o que já saiu + a resposta curta.
          await finish([intro, kycStopReply()].filter(Boolean).join('\n\n'));
          return;
        }
        const finalStep = pushStep('Revisando e escrevendo a resposta final');
        let synthesis: string[] = [];
        if (calls < MAX_AGENT_CALLS) {
          try {
            synthesis = (await runLoop({ plan: state, show: false })).replies;
          } catch (e) {
            if (e instanceof TurnStopped) throw e;
            // Síntese falhou: entrega o que as etapas produziram em vez de perder tudo.
          }
        }
        finishStep(finalStep, synthesis.length ? 'done' : 'error');
        const doneTitles = state.tasks.filter((t) => t.status === 'done').map((t) => t.title);
        const trail = doneTitles.length ? `\n\n_Feito em ${doneTitles.length} etapa(s): ${doneTitles.join(' → ')}._` : '';
        replies = synthesis.length
          ? [`${synthesis.join('\n\n')}${trail}`]
          : planNotes.length
            ? [intro, planNotes.join('\n\n'), '_Não consegui escrever a síntese final; acima está o resultado de cada etapa._'].filter(Boolean)
            : [intro, 'Não consegui concluir todas as etapas do plano.'].filter(Boolean);
      }

      const finalText = replies.join('\n\n') || (made.length ? 'Pronto.' : errors.length ? 'Não consegui concluir.' : '…');
      await finish(finalText);
      if (!longRun.creditsOut) clearLongRunCheckpoint(conversationForAgent); // LONG_RUN: terminou (sem saldo, fica para retomar)
    } catch (e) {
      if ((e instanceof TurnStopped || signal.aborted) && handoff) {
        // BG_TASKS: não foi "Parar": a pessoa saiu da tela e o pedido passou para o servidor.
        const runId = await (handoff as Promise<string | null>).catch(() => null);
        const partial = [shownText, ...planNotes].filter(Boolean).join('\n\n');
        if (runId) {
          clearLongRunCheckpoint(convId);
          await finish([partial, handoffLine(longRunLangOf(text))].filter(Boolean).join('\n\n')).catch(() => undefined);
          void bgRefreshRef.current?.();
        } else {
          // O servidor não aceitou (sem rede, tarefa já ativa): guarda o que saiu, como um "Parar".
          await finish(`${partial || 'Pronto até aqui.'}\n\n_Parei quando você saiu da tela. Peça para continuar quando quiser._`).catch(() => undefined);
        }
      } else if (e instanceof TurnStopped || signal.aborted) {
        clearLongRunCheckpoint(convId); // LONG_RUN: parado pelo usuário não vira "retomar"
        // Parado pelo usuário: guarda o que já tinha saído; sem nada, tira o rascunho.
        const partial = [shownText, ...planNotes].filter(Boolean).join('\n\n');
        if (partial || made.length > 0) {
          await finish(`${partial || 'Pronto até aqui.'}\n\n_Interrompido por você._`).catch(() => undefined);
        } else if (savedRowId) {
          await finish('_Interrompido por você._').catch(() => undefined);
        } else {
          setMessages((list) => list.filter((m) => m.id !== draftId));
        }
      } else {
        const message = e instanceof Error ? e.message : 'Não foi possível responder agora.';
        setError(message);
        // KYC no celular: o turno já estava guardado; fecha com o que saiu (o cartão "em andamento" não fica para sempre).
        if (savedRowId) await finish([shownText, 'Não consegui concluir.'].filter(Boolean).join('\n\n')).catch(() => undefined);
        // Sem resposta: tira o rascunho; a mensagem do usuário fica para ele tentar de novo.
        setMessages((list) => list.filter((m) => m.id !== draftId || m.text || m.extras.artifacts.length > 0).map((m) => (m.id === draftId ? { ...m, steps: undefined, stepsHidden: undefined, pending: false } : m)));
      }
    } finally {
      if (myHandoff && handoffRef.current === myHandoff) handoffRef.current = null; // BG_TASKS
      if (abortRef.current === controller) abortRef.current = null;
      setLivePreview(null);
      setBusy(false);
    }
  }, [approveApi, approveForm, busy, refetchCredits, refreshConversations, user?.id]);
  sendRef.current = send;

  /** Troca um artefato já entregue (ex.: imagem com URL renovada). */
  const replaceArtifact = useCallback((artifact: Artifact) => {
    setMessages((list) =>
      list.map((m) =>
        m.extras.artifacts.some((a) => a.id === artifact.id)
          ? { ...m, extras: { ...m.extras, artifacts: m.extras.artifacts.map((a) => (a.id === artifact.id ? artifact : a)) } }
          : m,
      ),
    );
  }, []);

  /** Executa uma ação diretamente (sem passar por conversação com agente). */
  const execute = useCallback(async (action: AgentAction) => {
    const outcome = await runAction(action, {
      userId: user?.id ?? '',
      artifacts: messagesRef.current.flatMap((m) => m.extras.artifacts),
      newId: () => nextArtifactId(messagesRef.current.flatMap((m) => m.extras.artifacts)),
      approveApi,
      approveForm,
      onAppPreview: setLivePreview,
      appBlockedReason: () => {
        const plan = planRef.current;
        if (!plan.subscription?.is_active && !plan.canEdit) return 'Construir aplicativos precisa de um plano ativo. Veja os planos em Preços.';
        if (!plan.canEdit) return 'Suas edições do plano acabaram. Recarregue para continuar construindo.';
        return null;
      },
      chargeAppEdit: () => planRef.current.incrementEdit(),
      setChatOnly: (value) => optionsRef.current.onChatOnly(value),
      chatConversationId: conversationRef.current,
    });
    if (outcome.panel) optionsRef.current.onOpenPanel(outcome.panel, outcome.figcraft);
    if (outcome.artifact) optionsRef.current.onArtifact(outcome.artifact);
    if (outcome.artifact) void syncArtifactToNotebook(outcome.artifact, conversationRef.current); // NOTEBOOK_SKILLS
  }, [approveApi, approveForm, user?.id]);

  // BG_TASKS: a tarefa no servidor espera o aparelho (painel, aprovação, sessão vencida) → faz aqui e devolve.
  const continueBgRun = useCallback(async (run: BgRun) => {
    if (!user?.id || bgContinuing) return;
    setBgContinuing(true);
    try {
      const results: Array<{ tool: string; ok: boolean; summary: string }> = [];
      const madeHere: Artifact[] = [];
      const panelsHere: PanelKey[] = [];
      for (const action of (run.pending ?? []) as unknown as AgentAction[]) {
        const known = [...messagesRef.current.flatMap((m) => m.extras.artifacts), ...madeHere];
        const outcome = await runAction(action, {
          userId: user.id,
          artifacts: known,
          newId: () => nextArtifactId([...messagesRef.current.flatMap((m) => m.extras.artifacts), ...madeHere]),
          approveApi,
          approveForm,
          onAppPreview: setLivePreview,
          appBlockedReason: () => {
            const plan = planRef.current;
            if (!plan.subscription?.is_active && !plan.canEdit) return 'Construir aplicativos precisa de um plano ativo. Veja os planos em Preços.';
            if (!plan.canEdit) return 'Suas edições do plano acabaram. Recarregue para continuar construindo.';
            return null;
          },
          chargeAppEdit: () => planRef.current.incrementEdit(),
          setChatOnly: (value) => optionsRef.current.onChatOnly(value),
          chatConversationId: run.conversation_id,
        }).catch((e: unknown): ActionOutcome => ({ result: { tool: action.tool, ok: false, summary: e instanceof Error ? e.message : 'Falhou.' } }));
        results.push({ tool: String(outcome.result.tool), ok: outcome.result.ok !== false, summary: String(outcome.result.summary ?? '') });
        if (outcome.panel) { panelsHere.push(outcome.panel); optionsRef.current.onOpenPanel(outcome.panel, outcome.figcraft); }
        if (outcome.artifact) { madeHere.push(outcome.artifact); optionsRef.current.onArtifact(outcome.artifact); }
      }
      setLivePreview(null);
      // O que foi criado aqui fica na conversa (o servidor só grava texto).
      if (madeHere.length || panelsHere.length) {
        await conversationService.addMessage(run.conversation_id, 'assistant', encodeMessage('Feito aqui no aparelho.', { artifacts: madeHere, panels: panelsHere, errors: [] })).catch(() => undefined);
      }
      await bgResume(run.id, results, document.visibilityState === 'visible');
      if (conversationRef.current === run.conversation_id) await openConversation(run.conversation_id);
      await bg.refresh();
    } finally {
      setBgContinuing(false);
    }
  }, [approveApi, approveForm, bg, bgContinuing, openConversation, user?.id]);

  /** BG_TASKS: "Parar" da tarefa no servidor (a resposta até aqui fica na conversa). */
  const stopBgRun = useCallback(async (run: BgRun) => {
    await bgStop(run.id);
    bg.setRun(null);
    if (conversationRef.current === run.conversation_id) await openConversation(run.conversation_id);
  }, [bg, openConversation]);

  // LONG_RUN: ao abrir a conversa (sem turno em andamento), vê se ficou tarefa longa pela metade.
  useEffect(() => {
    if (busy) return;
    const c = readLongRunCheckpoint(conversationId);
    setLongRunResume(c ? { steps: c.steps, maxSteps: c.maxSteps } : null);
  }, [conversationId, busy]);
  const resumeLongRun = useCallback(() => {
    const c = readLongRunCheckpoint(conversationRef.current);
    setLongRunResume(null);
    if (!c) return;
    clearLongRunCheckpoint(c.conversationId);
    void sendRef.current?.(longRunResumeText(c));
  }, []);
  const dismissLongRunResume = useCallback(() => {
    clearLongRunCheckpoint(conversationRef.current);
    setLongRunResume(null);
  }, []);

  return {
    messages, busy, error, clearError: () => setError(null),
    longRunResume, resumeLongRun, dismissLongRunResume, // LONG_RUN
    bgRun: bg.run, bgContinuing, continueBgRun, stopBgRun, // BG_TASKS
    conversationId, conversations, loadingConversation,
    newConversation, openConversation, removeConversation, renameConversation, pinConversation,
    send, stop, approval, formApproval, livePreview, replaceArtifact, execute,
    vertalAiOffer, dismissVertalAiOffer: () => setVertalAiOffer(null),
    credits: editsRemaining,
  };
}
