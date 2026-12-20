// Laço do agente: foto da página → servidor escolhe UM passo → regras locais decidem (rodar / pedir aprovação /
// bloquear) → executa → repete. Tudo injetável para teste. Parar funciona entre quaisquer dois passos.
import {
  type AgentAction,
  type AgentStep,
  classifyAction,
  type PageElement,
  type PageSnapshot,
  type RiskVerdict,
  scanForInjection,
} from "../../../supabase/functions/_shared/vertalChatExtension/safety";

export interface PerformResult { ok: boolean; result: string }

export interface BrowserPort {
  snapshot(tabId: number): Promise<PageSnapshot>;
  perform(tabId: number, action: AgentAction): Promise<PerformResult>;
  navigate(tabId: number, url: string): Promise<void>;
  newTab(openerTabId: number, url: string): Promise<number>;
  back(tabId: number): Promise<void>;
  overlay(tabId: number, on: boolean): Promise<void>;
  sleep(ms: number): Promise<void>;
}

export interface LogEntry {
  n: number;
  thought: string;
  action: AgentAction;
  label: string;
  verdict: RiskVerdict;
  status: "done" | "blocked" | "declined" | "failed" | "waiting";
  result?: string;
}

export interface RunnerHooks {
  /** Pergunta de permissão do site (só desta vez / sempre / nunca). false = não pode. */
  ensureAccess(url: string): Promise<boolean>;
  /** Cartão de aprovação. true = a pessoa aprovou ESTA ação. */
  approve(entry: LogEntry, element: PageElement | null): Promise<boolean>;
  onLog(entry: LogEntry): void;
  onSuspicious(matches: string[]): void;
}

export interface StepApiResult { ok: boolean; status: number; data: Record<string, unknown>; error?: string }

export type RunOutcome =
  | { kind: "answer"; text: string }
  | { kind: "ask"; question: string }
  | { kind: "stopped" }
  | { kind: "max_steps" }
  | { kind: "error"; code: string }
  | { kind: "no_access" };

export interface HistoryItem { action: string; result: string }

const ORDER: Record<RiskVerdict["level"], number> = { safe: 0, confirm: 1, block: 2 };
export function stricter(a: RiskVerdict, b: RiskVerdict | null | undefined): RiskVerdict {
  if (!b || !(b.level in ORDER)) return a;
  return ORDER[b.level] > ORDER[a.level] ? b : a;
}

const VERBS = {
  en: { click: "click", type: "type into", select: "select", in: "in", check: "check", uncheck: "uncheck", enter: "press Enter in", scrollUp: "scroll up", scrollDown: "scroll down", open: "open", newTab: "new tab", back: "go back", wait: "wait", read: "read the page", answer: "answer", ask: "ask you" },
  pt: { click: "clicar em", type: "digitar em", select: "escolher", in: "em", check: "marcar", uncheck: "desmarcar", enter: "apertar Enter em", scrollUp: "rolar para cima", scrollDown: "rolar para baixo", open: "abrir", newTab: "nova aba", back: "voltar", wait: "esperar", read: "ler a página", answer: "responder", ask: "perguntar a você" },
  es: { click: "hacer clic en", type: "escribir en", select: "elegir", in: "en", check: "marcar", uncheck: "desmarcar", enter: "pulsar Enter en", scrollUp: "subir", scrollDown: "bajar", open: "abrir", newTab: "nueva pestaña", back: "volver", wait: "esperar", read: "leer la página", answer: "responder", ask: "preguntarte" },
} as const;

export function describe(action: AgentAction, el: PageElement | null, lang: "pt" | "en" | "es" = "en"): string {
  const v = VERBS[lang];
  const name = el ? (el.label || el.text || el.href || el.tag || "").slice(0, 60) : "";
  switch (action.type) {
    case "click": return `${v.click} "${name}"`;
    case "type": return `${v.type} "${name}"`;
    case "select": return `${v.select} "${action.value}" ${v.in} "${name}"`;
    case "check": return `${action.checked ? v.check : v.uncheck} "${name}"`;
    case "press_enter": return `${v.enter} "${name}"`;
    case "scroll": return action.direction === "up" ? v.scrollUp : v.scrollDown;
    case "navigate": return `${v.open} ${action.url}`;
    case "new_tab": return `${v.newTab} ${action.url}`;
    case "back": return v.back;
    case "wait": return `${v.wait} ${action.ms} ms`;
    case "read": return v.read;
    case "answer": return v.answer;
    case "ask": return v.ask;
  }
}

export interface RunInput {
  goal: string;
  tabId: number;
  lang: "pt" | "en" | "es";
  maxSteps: number;
  history?: HistoryItem[];
}

export async function runAgent(
  input: RunInput,
  deps: { browser: BrowserPort; hooks: RunnerHooks; step: (payload: Record<string, unknown>, signal: AbortSignal) => Promise<StepApiResult>; signal: AbortSignal },
): Promise<{ outcome: RunOutcome; history: HistoryItem[]; tabId: number }> {
  const { browser, hooks, signal } = deps;
  const history: HistoryItem[] = [...(input.history ?? [])];
  let tabId = input.tabId;
  let suspicious = false;
  let blockedInARow = 0;
  let declined = 0;
  let n = history.length;
  const done = (outcome: RunOutcome) => ({ outcome, history, tabId });

  await browser.overlay(tabId, true).catch(() => undefined);
  try {
    while (n < input.maxSteps) {
      if (signal.aborted) return done({ kind: "stopped" });
      let page: PageSnapshot;
      try {
        page = await browser.snapshot(tabId);
      } catch {
        return done({ kind: "error", code: "snapshot_failed" });
      }
      if (!(await hooks.ensureAccess(page.url))) return done({ kind: "no_access" });
      const scan = scanForInjection(`${page.title}\n${page.text}\n${page.elements.map((e) => `${e.label ?? ""} ${e.text ?? ""}`).join("\n")}`);
      if (scan.suspicious && !suspicious) { suspicious = true; hooks.onSuspicious(scan.matches); }

      const r = await deps.step({ goal: input.goal, page, history, step: n, lang: input.lang, suspicious }, signal);
      if (signal.aborted) return done({ kind: "stopped" });
      if (!r.ok) return done({ kind: "error", code: r.error ?? `http_${r.status}` });
      if (r.data.suspicious === true && !suspicious) { suspicious = true; hooks.onSuspicious((r.data.injection as string[]) ?? []); }
      const step = r.data.step as AgentStep | undefined;
      if (!step?.action) return done({ kind: "error", code: "invalid_step" });
      const action = step.action;
      const el = "ref" in action ? page.elements.find((e) => e.ref === (action as { ref: string }).ref) ?? null : null;
      // Regras locais SEMPRE valem; do servidor só aceitamos o que for mais rígido.
      const local = classifyAction(action, { pageUrl: page.url, element: el, suspicious, modelAsked: step.needsApproval === true });
      const verdict = stricter(local, r.data.verdict as RiskVerdict | undefined);
      n += 1;
      const entry: LogEntry = { n, thought: step.thought, action, label: describe(action, el, input.lang), verdict, status: "done" };
      const forModel = describe(action, el, "en");

      if (action.type === "answer") { hooks.onLog(entry); history.push({ action: forModel, result: "answered" }); return done({ kind: "answer", text: action.text }); }
      if (action.type === "ask") { entry.status = "waiting"; hooks.onLog(entry); history.push({ action: forModel, result: `asked: ${action.question}` }); return done({ kind: "ask", question: action.question }); }

      if (verdict.level === "block") {
        entry.status = "blocked";
        entry.result = verdict.reason;
        hooks.onLog(entry);
        history.push({ action: forModel, result: `blocked_by_safety: ${verdict.reason}` });
        if (++blockedInARow >= 3) return done({ kind: "error", code: "blocked_repeatedly" });
        continue;
      }
      blockedInARow = 0;
      if (verdict.level === "confirm") {
        entry.status = "waiting";
        hooks.onLog(entry);
        const yes = await hooks.approve(entry, el);
        if (signal.aborted) return done({ kind: "stopped" });
        if (!yes) {
          entry.status = "declined";
          hooks.onLog(entry);
          history.push({ action: forModel, result: "user_declined" });
          if (++declined >= 2) return done({ kind: "ask", question: "" });
          continue;
        }
        entry.status = "done";
      }

      let res: PerformResult;
      try {
        if (action.type === "navigate") {
          if (!(await hooks.ensureAccess(action.url))) return done({ kind: "no_access" });
          await browser.navigate(tabId, action.url);
          res = { ok: true, result: "opened" };
        } else if (action.type === "new_tab") {
          if (!(await hooks.ensureAccess(action.url))) return done({ kind: "no_access" });
          tabId = await browser.newTab(tabId, action.url);
          await browser.overlay(tabId, true).catch(() => undefined);
          res = { ok: true, result: "opened in new tab" };
        } else if (action.type === "back") {
          await browser.back(tabId);
          res = { ok: true, result: "went back" };
        } else if (action.type === "wait") {
          await browser.sleep(action.ms);
          res = { ok: true, result: "waited" };
        } else if (action.type === "read") {
          res = { ok: true, result: "read" };
        } else {
          res = await browser.perform(tabId, action);
          if (action.type === "click" || action.type === "press_enter") await browser.sleep(900);
        }
      } catch (e) {
        res = { ok: false, result: e instanceof Error ? e.message.slice(0, 80) : "failed" };
      }
      entry.status = res.ok ? "done" : "failed";
      entry.result = res.result;
      hooks.onLog(entry);
      history.push({ action: forModel, result: res.result });
    }
    return done({ kind: "max_steps" });
  } finally {
    await browser.overlay(tabId, false).catch(() => undefined);
  }
}
