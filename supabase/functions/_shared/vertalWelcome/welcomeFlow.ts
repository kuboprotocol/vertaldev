// VERTAL · fluxo do e-mail de boas-vindas v2. PURO: recebe as dependências (usuário, log, envio) por injeção,
// então os testes rodam sem rede e sem mandar e-mail de verdade.
//
// Regras (pedido do Laércio, 2026-11-26):
//  - Uma vez por conta nova, DEPOIS do cadastro com e-mail confirmado (ou 1º login com Google, que já vem confirmado).
//  - Nunca dois e-mails de boas-vindas: se o "welcome" antigo ou o v2 já constar como enviado, não envia.
//  - Chave de idempotência fixa por usuário no provedor (vertal-welcome-<userId>) cobre corrida entre duas chamadas.
import {
  buildWelcomeEmail,
  firstNameFrom,
  WELCOME_TEMPLATES_SENT,
  WELCOME_V2_TEMPLATE,
  type WelcomeConfig,
  type WelcomeEmail,
} from "./welcomeEmail.ts";

export interface WelcomeUser {
  id: string;
  email: string | null;
  createdAt: string | null;
  /** auth.users.email_confirmed_at (Google/OAuth já chega preenchido). */
  emailConfirmedAt: string | null;
  meta: Record<string, unknown> | null;
}

export interface WelcomeSendInput {
  to: string;
  fromName: string;
  /** Endereço do remetente (domínio verificado). */
  fromAddress: string;
  replyTo: string;
  email: WelcomeEmail;
  idempotencyKey: string;
  label: string;
}

export interface WelcomeDeps {
  /** Já existe envio com status "sent" deste destinatário em algum dos templates? */
  alreadySent(recipient: string, templates: readonly string[]): Promise<boolean>;
  send(input: WelcomeSendInput): Promise<{ sent: boolean; reason?: string; id?: string }>;
  /** Trava atômica "uma vez por destinatário" ANTES do envio (índice único no banco). "error" = não envia. */
  claim?(recipient: string): Promise<"claimed" | "taken" | "error">;
  /** Libera a trava quando o provedor recusou/falhou, para uma nova tentativa poder enviar. */
  release?(recipient: string): Promise<void>;
  log(entry: { status: "sent" | "suppressed" | "failed"; recipient: string; error?: string; template?: string; messageId?: string }): Promise<void>;
  now(): number;
}

export type WelcomeOutcome =
  | { status: "sent" }
  | { status: "skipped"; reason: "no_email" | "awaiting_confirmation" | "account_not_new" | "already_sent" | "suppressed" }
  | { status: "failed"; error: string };

export function welcomeIdempotencyKey(userId: string): string {
  return `vertal-welcome-${userId}`;
}

export interface WelcomeRunOptions {
  /** Envio de TESTE para a própria conta (allowlist explícita, checada por quem chama): ignora janela de idade,
   * confirmação e "já enviado"; chave de idempotência única por tentativa; log com template próprio. */
  test?: { template: string };
}

export async function runWelcomeV2(
  cfg: WelcomeConfig,
  user: WelcomeUser,
  deps: WelcomeDeps,
  opts: WelcomeRunOptions = {},
): Promise<WelcomeOutcome> {
  if (!user.email) return { status: "skipped", reason: "no_email" };
  if (!opts.test) {
    if (!user.emailConfirmedAt) return { status: "skipped", reason: "awaiting_confirmation" };

    const created = user.createdAt ? new Date(user.createdAt).getTime() : NaN;
    if (!Number.isFinite(created) || deps.now() - created > cfg.maxAccountAgeHours * 3_600_000) {
      return { status: "skipped", reason: "account_not_new" };
    }
    // Sem backfill: conta criada antes do corte nunca recebe.
    if (cfg.notBefore !== null && created < cfg.notBefore) return { status: "skipped", reason: "account_not_new" };

    if (await deps.alreadySent(user.email, WELCOME_TEMPLATES_SENT)) return { status: "skipped", reason: "already_sent" };
    if (deps.claim) {
      const c = await deps.claim(user.email);
      if (c !== "claimed") return { status: "skipped", reason: "already_sent" };
    }
  }
  const claimed = !opts.test && !!deps.claim;
  const template = opts.test?.template ?? WELCOME_V2_TEMPLATE;

  const email = buildWelcomeEmail({ firstName: firstNameFrom(user.meta), cfg });
  try {
    const r = await deps.send({
      to: user.email,
      fromName: cfg.fromName,
      fromAddress: cfg.fromAddress,
      replyTo: cfg.replyTo,
      email,
      idempotencyKey: opts.test ? `vertal-welcome-test-${user.id}-${deps.now()}` : welcomeIdempotencyKey(user.id),
      label: template,
    });
    if (!r.sent) {
      if (claimed) await deps.release?.(user.email);
      await deps.log({ status: "suppressed", recipient: user.email, template });
      return { status: "skipped", reason: "suppressed" };
    }
    await deps.log({ status: "sent", recipient: user.email, template, messageId: r.id });
    return { status: "sent" };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    if (claimed) await deps.release?.(user.email);
    await deps.log({ status: "failed", recipient: user.email, error, template });
    return { status: "failed", error };
  }
}
