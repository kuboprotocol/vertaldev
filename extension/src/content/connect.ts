// Roda só em https://vertal.dev/extension/connect* (e www). Faz a ponte página ↔ extensão para o pareamento:
// confere origem, janela e o código da vez (que a própria extensão gerou ao abrir esta aba). Não lê mais nada.
const SOURCE_PAGE = "vertal-dev";
const SOURCE_EXT = "vertal-chat-extension";

function nonceFromUrl(): string | null {
  const n = new URLSearchParams(location.search).get("n") ?? "";
  return /^[A-Za-z0-9_-]{16,64}$/.test(n) ? n : null;
}

async function main() {
  const nonce = nonceFromUrl();
  if (!nonce) return;
  const pending = await chrome.runtime.sendMessage({ type: "vertal.pairCheck", nonce }).catch(() => null);
  if (!pending?.ok) return; // código desconhecido: não é uma conexão que a extensão pediu
  const hello = () => window.postMessage({ source: SOURCE_EXT, type: "VERTAL_EXT_HELLO", nonce }, location.origin);
  hello();
  window.addEventListener("message", async (ev) => {
    if (ev.source !== window || ev.origin !== location.origin) return;
    const d = ev.data as { source?: string; type?: string; nonce?: string; tokenHash?: string } | null;
    if (!d || d.source !== SOURCE_PAGE || d.nonce !== nonce) return;
    if (d.type === "VERTAL_EXT_PING") { hello(); return; }
    if (d.type === "VERTAL_EXT_PAIR" && typeof d.tokenHash === "string") {
      const r = await chrome.runtime.sendMessage({ type: "vertal.pair", nonce, tokenHash: d.tokenHash }).catch(() => null);
      window.postMessage({ source: SOURCE_EXT, type: "VERTAL_EXT_PAIRED", nonce, ok: !!r?.ok }, location.origin);
    }
  });
}

void main();
