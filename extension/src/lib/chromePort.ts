// Implementação real das portas do agente com as APIs do navegador (scripting, tabs, tabGroups).
import type { AgentAction, PageSnapshot } from "../../../supabase/functions/_shared/vertalChatExtension/safety";
import type { BrowserPort, PerformResult } from "./agentRunner";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function inject(tabId: number): Promise<void> {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content/agent.js"] });
}

async function send<T>(tabId: number, msg: Record<string, unknown>): Promise<T> {
  await inject(tabId);
  return (await chrome.tabs.sendMessage(tabId, msg)) as T;
}

export async function waitForLoad(tabId: number, timeoutMs = 15_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t) return;
    if (t.status === "complete") return;
    await sleep(250);
  }
}

/** Grupo de abas "Vertal" (Chrome/Edge/Brave). No Firefox não existe: segue sem grupo. */
export async function addToVertalGroup(tabId: number, title = "Vertal"): Promise<void> {
  const tg = (chrome as unknown as { tabGroups?: typeof chrome.tabGroups }).tabGroups;
  if (!tg || !chrome.tabs.group) return;
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.groupId !== undefined && tab.groupId !== -1) {
      const g = await tg.get(tab.groupId).catch(() => null);
      if (g?.title === title) return;
    }
    const groups = await tg.query({ title, windowId: tab.windowId });
    const groupId = await chrome.tabs.group(groups[0] ? { tabIds: [tabId], groupId: groups[0].id } : { tabIds: [tabId] });
    if (!groups[0]) await tg.update(groupId, { title, color: "purple" });
  } catch {
    // agrupar é só organização
  }
}

export const chromePort: BrowserPort = {
  snapshot: async (tabId) => {
    await waitForLoad(tabId);
    return send<PageSnapshot>(tabId, { type: "vertal.snapshot" });
  },
  perform: (tabId, action: AgentAction) => send<PerformResult>(tabId, { type: "vertal.perform", action }),
  navigate: async (tabId, url) => {
    await chrome.tabs.update(tabId, { url });
    await sleep(400);
    await waitForLoad(tabId);
  },
  newTab: async (openerTabId, url) => {
    const t = await chrome.tabs.create({ url, openerTabId, active: true });
    await addToVertalGroup(t.id!);
    await waitForLoad(t.id!);
    return t.id!;
  },
  back: async (tabId) => {
    await chrome.tabs.goBack(tabId).catch(() => undefined);
    await sleep(400);
    await waitForLoad(tabId);
  },
  overlay: async (tabId, on) => { await send(tabId, { type: "vertal.overlay", on }).catch(() => undefined); },
  sleep,
};

export async function activeTab(): Promise<chrome.tabs.Tab | null> {
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return t ?? null;
}
