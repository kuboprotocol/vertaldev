/**
 * Vertal Apps · "Instalar como app" (docs/VERTAL-APPS-INSTALAR.md).
 * VITE_VERTAL_APPS_INSTALL=true liga o recurso no build; VITE_VERTAL_APPS_INSTALL_USER_IDS escolhe quem vê o botão
 * (vazio = só a conta do Laércio; "*" = todos, decisão dele). Desligado = nada muda: /apps/* continua 404 e nenhum botão aparece.
 * O servidor (Worker) tem a própria chave: VERTAL_APPS_INSTALL_ENABLED / VERTAL_APPS_INSTALL_USER_IDS (wrangler.jsonc).
 */
export const VERTAL_APPS_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio

type Env = Record<string, string | boolean | undefined>;
const ENV = (): Env => (import.meta.env ?? {}) as Env;

export function vertalAppsBuildEnabled(env: Env = ENV()): boolean {
  return /^(1|true|yes|on|sim)$/i.test(String(env.VITE_VERTAL_APPS_INSTALL ?? "").trim());
}

export function vertalAppsAllowed(userId: string | null | undefined, env: Env = ENV()): boolean {
  if (!vertalAppsBuildEnabled(env) || !userId) return false;
  const raw = String(env.VITE_VERTAL_APPS_INSTALL_USER_IDS ?? "").trim();
  const ids = (raw || VERTAL_APPS_OWNER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return ids.includes("*") || ids.includes(String(userId).toLowerCase());
}
