// Service worker: abre o painel lateral pelo ícone e conclui o pareamento (código de uso único → sessão própria).
// Não guarda senha, não tem chave, não lê página nenhuma por conta própria.
import { isConnectPage } from "./config";
import { chromeKV, PENDING_NONCE_KEY, SESSION_KEY, verifyPairToken } from "./lib/auth";

const local = chromeKV("local");
const session = chromeKV("session");

// Chrome/Edge/Brave: o ícone abre o painel lateral. (Firefox usa sidebar_action e não tem esta API.)
const sp = (chrome as unknown as { sidePanel?: { setPanelBehavior(o: { openPanelOnActionClick: boolean }): Promise<void> } }).sidePanel;
if (sp?.setPanelBehavior) void sp.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);

const ffSidebar = (globalThis as unknown as { browser?: { sidebarAction?: { open(): Promise<void> } } }).browser?.sidebarAction;
if (!sp && ffSidebar) chrome.action?.onClicked.addListener(() => { void ffSidebar.open().catch(() => undefined); });

chrome.runtime.onMessage.addListener((msg: Record<string, unknown> | null, sender: chrome.runtime.MessageSender, reply: chrome.runtime.Reply) => {
  if (!msg || typeof msg !== "object") return;
  // Só aceitamos o pareamento vindo do nosso próprio script na página oficial.
  const fromConnectPage = sender.id === chrome.runtime.id && isConnectPage(sender.url);
  if (msg.type === "vertal.pairCheck") {
    if (!fromConnectPage) { reply({ ok: false }); return; }
    void session.get(PENDING_NONCE_KEY).then((n) => reply({ ok: typeof n === "string" && n === msg.nonce }));
    return true;
  }
  if (msg.type === "vertal.pair") {
    if (!fromConnectPage) { reply({ ok: false }); return; }
    void (async () => {
      const expected = await session.get(PENDING_NONCE_KEY);
      if (typeof expected !== "string" || expected !== msg.nonce) return reply({ ok: false });
      await session.remove(PENDING_NONCE_KEY); // uso único
      const s = await verifyPairToken(String(msg.tokenHash ?? ""));
      if (!s) return reply({ ok: false });
      await local.set(SESSION_KEY, s);
      reply({ ok: true });
    })();
    return true;
  }
});
