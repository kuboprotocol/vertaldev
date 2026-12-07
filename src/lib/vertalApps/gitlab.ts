/**
 * Vertal Apps · "Enviar para o GitLab" no navegador (servidor: supabase/functions/_shared/vertalAppsGitlab.ts, via github-repos).
 * GitMoon continua sendo o padrão automático; o GitLab é opcional e só roda depois do clique da pessoa.
 * Flag do navegador: VITE_VERTAL_APPS_GITLAB_PUSH (o servidor tem a própria: VERTAL_APPS_GITLAB_PUSH_* no VERTAL_GPU_CONFIG,
 * padrão = só a conta do Laércio).
 */
import { supabase } from "@/integrations/supabase/client";
import type { AppsLang } from "./i18n";

/** state do OAuth do Vertal Apps (o mesmo prefixo do servidor). Separa do login do Vertal Fluxos na página /fluxos/oauth/gitlab. */
export const GITLAB_STATE_PREFIX = "vapps.";

type Env = Record<string, string | boolean | undefined>;
const ENV = (): Env => (import.meta.env ?? {}) as Env;

export function vertalAppsGitlabEnabled(env: Env = ENV()): boolean {
  return /^(1|true|yes|on|sim)$/i.test(String(env.VITE_VERTAL_APPS_GITLAB_PUSH ?? "").trim());
}

export interface GitlabResult {
  ok: boolean;
  code?: string;
  url?: string;
  username?: string | null;
  connected?: boolean;
  returnPath?: string;
  created?: boolean;
}

/** Mensagens de erro em pt/en/es (o servidor manda só o código). */
export const GITLAB_ERRORS: Record<AppsLang, Record<string, string>> = {
  pt: {
    gitlab_not_connected: "Conecte o GitLab para enviar.",
    reconsent_required: "O GitLab precisa de uma nova autorização (permissão de escrita). Toque em Conectar GitLab.",
    gitlab_auth: "O GitLab recusou o acesso. Conecte de novo.",
    gitlab_state: "O login do GitLab expirou ou já foi usado. Tente conectar de novo.",
    gitlab_forbidden: "Sua conta do GitLab não deixou criar ou escrever no projeto.",
    gitlab_not_found: "Projeto não encontrado no GitLab.",
    gitlab_conflict: "O GitLab recusou o envio (nome em uso ou arquivo inválido).",
    gitlab_rate_limited: "Muitas tentativas no GitLab. Espere um pouco.",
    gitlab_not_configured: "O envio ao GitLab ainda não está configurado no servidor.",
    project_not_found: "Este app não é seu ou não existe mais.",
    project_empty: "Este app ainda não tem código para enviar.",
    not_enabled: "O envio ao GitLab ainda não está liberado na sua conta.",
    default: "Não deu para enviar ao GitLab agora.",
  },
  en: {
    gitlab_not_connected: "Connect GitLab to send.",
    reconsent_required: "GitLab needs a new authorization (write access). Tap Connect GitLab.",
    gitlab_auth: "GitLab refused access. Connect again.",
    gitlab_state: "The GitLab sign-in expired or was already used. Try connecting again.",
    gitlab_forbidden: "Your GitLab account did not allow creating or writing to the project.",
    gitlab_not_found: "Project not found on GitLab.",
    gitlab_conflict: "GitLab refused the upload (name taken or invalid file).",
    gitlab_rate_limited: "Too many tries on GitLab. Wait a little.",
    gitlab_not_configured: "Sending to GitLab is not set up on the server yet.",
    project_not_found: "This app is not yours or no longer exists.",
    project_empty: "This app has no code to send yet.",
    not_enabled: "Sending to GitLab is not enabled for your account yet.",
    default: "Could not send to GitLab right now.",
  },
  es: {
    gitlab_not_connected: "Conecta GitLab para enviar.",
    reconsent_required: "GitLab necesita una nueva autorización (permiso de escritura). Toca Conectar GitLab.",
    gitlab_auth: "GitLab rechazó el acceso. Conéctalo de nuevo.",
    gitlab_state: "El inicio de sesión de GitLab caducó o ya se usó. Intenta conectar de nuevo.",
    gitlab_forbidden: "Tu cuenta de GitLab no permitió crear o escribir en el proyecto.",
    gitlab_not_found: "Proyecto no encontrado en GitLab.",
    gitlab_conflict: "GitLab rechazó el envío (nombre en uso o archivo no válido).",
    gitlab_rate_limited: "Demasiados intentos en GitLab. Espera un poco.",
    gitlab_not_configured: "El envío a GitLab aún no está configurado en el servidor.",
    project_not_found: "Esta app no es tuya o ya no existe.",
    project_empty: "Esta app aún no tiene código para enviar.",
    not_enabled: "El envío a GitLab aún no está habilitado en tu cuenta.",
    default: "No se pudo enviar a GitLab ahora.",
  },
};

export function gitlabErrorText(lang: AppsLang, code: string | undefined): string {
  const d = GITLAB_ERRORS[lang] ?? GITLAB_ERRORS.pt;
  return d[code ?? ""] ?? d.default;
}

async function call(body: Record<string, unknown>): Promise<GitlabResult> {
  const { data, error } = await supabase.functions.invoke("github-repos", { body });
  let d = (data ?? null) as Record<string, unknown> | null;
  if (error) {
    const ctx = (error as { context?: unknown }).context;
    d = ctx && typeof (ctx as Response).json === "function" ? ((await (ctx as Response).clone().json().catch(() => null)) as Record<string, unknown> | null) : null;
  }
  if (!d || d.ok !== true) return { ok: false, code: typeof d?.code === "string" ? d.code : "default" };
  return {
    ok: true,
    url: typeof d.url === "string" ? d.url : undefined,
    username: typeof d.username === "string" ? d.username : null,
    connected: d.connected === true,
    returnPath: typeof d.returnPath === "string" ? d.returnPath : undefined,
    created: d.created === true,
  };
}

export const gitlabStatus = () => call({ op: "gitlab_status" });

/** Abre o consentimento do GitLab nesta aba; volta para `returnPath` depois. */
export async function startGitlabConnect(returnPath: string): Promise<GitlabResult> {
  const r = await call({ op: "gitlab_auth_start", returnPath });
  if (r.ok && r.url && /^https:\/\/gitlab\.com\/oauth\/authorize\?/.test(r.url)) window.location.assign(r.url);
  return r;
}

/** Envia o código do app para um projeto PRIVADO no GitLab da pessoa. Só chamar depois do clique dela. */
export const pushToGitlab = (projectId: string, appName: string) => call({ op: "gitlab_push", projectId: projectId.toLowerCase(), name: appName, confirmed: true });

/** Retorno do GitLab em /fluxos/oauth/gitlab: é do Vertal Apps quando o state começa com "vapps.". */
export function vertalAppsGitlabReturn(search: string): { code: string; state: string } | null {
  const q = new URLSearchParams(search);
  const state = q.get("state") ?? "";
  const code = q.get("code") ?? "";
  return state.startsWith(GITLAB_STATE_PREFIX) && code ? { code, state } : null;
}

/** Termina a conexão e devolve para onde a pessoa estava. Erro = mensagem para a tela. */
export async function finishGitlabConnect(ret: { code: string; state: string }): Promise<{ ok: boolean; returnPath: string; code?: string }> {
  const r = await call({ op: "gitlab_auth_complete", code: ret.code, state: ret.state });
  return { ok: r.ok, returnPath: r.returnPath && r.returnPath.startsWith("/") && !r.returnPath.startsWith("//") ? r.returnPath : "/apps/", code: r.code };
}
