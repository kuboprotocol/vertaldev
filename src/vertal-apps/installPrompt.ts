/**
 * Vertal Apps · guarda o pedido de instalação do navegador (Chrome/Edge no Android, Windows, Mac, Linux, ChromeOS).
 * Precisa ser registrado cedo (main.tsx), antes do React montar, senão o evento passa e o botão "Instalar" não aparece.
 */
export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
let installed = false;

export function captureInstallPrompt(target: Window = window): void {
  target.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    listeners.forEach((l) => l());
  });
  target.addEventListener("appinstalled", () => {
    installed = true;
    deferred = null;
    listeners.forEach((l) => l());
  });
}

export function getInstallPrompt(): InstallPromptEvent | null {
  return deferred;
}

export function wasInstalledNow(): boolean {
  return installed;
}

export function onInstallPromptChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Abre o pedido do navegador. true = a pessoa aceitou. */
export async function runInstallPrompt(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null;
  await e.prompt();
  const choice = await e.userChoice.catch(() => ({ outcome: "dismissed" as const }));
  listeners.forEach((l) => l());
  return choice.outcome === "accepted";
}

export function isStandaloneDisplay(): boolean {
  try {
    return window.matchMedia?.("(display-mode: standalone)").matches || window.matchMedia?.("(display-mode: window-controls-overlay)").matches || (navigator as { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}
