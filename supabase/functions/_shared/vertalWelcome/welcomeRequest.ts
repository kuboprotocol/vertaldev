// VERTAL · modos da função send-welcome-email. PURO (testado no Vitest).
//  - "signup"/"session": chamadas normais do site. Só o v2 (VERTAL_GPU_CONFIG.VERTAL_WELCOME_EMAIL) envia;
//    o "welcome" antigo (marca KUBO VIBE, via Lovable) foi desligado: sem v2 → 200 "disabled", nunca 500.
//  - "dry_run": monta o e-mail e diz qual provedor/remetente usaria. NÃO envia, NÃO grava log.
//  - "test": envia UMA cópia só para o próprio e-mail de uma conta da allowlist explícita (userIds não vazio),
//    ignorando janela de idade e "já enviado". Grava no log como "vertal_welcome_test" (não conta como boas-vindas).
// "dry_run" e "test" exigem a service role (Authorization: Bearer <service role>) — o site nunca chama.
export type WelcomeMode = "signup" | "session" | "dry_run" | "test";
export const WELCOME_TEST_TEMPLATE = "vertal_welcome_test";

export function welcomeMode(body: { trigger?: unknown; mode?: unknown } | null | undefined): WelcomeMode {
  const m = String(body?.mode ?? "").toLowerCase();
  if (m === "dry_run" || m === "dry-run" || m === "dryrun") return "dry_run";
  if (m === "test") return "test";
  return String(body?.trigger ?? "") === "session" ? "session" : "signup";
}

export const modeNeedsServiceRole = (m: WelcomeMode) => m === "dry_run" || m === "test";

/** Teste só para conta listada explicitamente (allowlist vazia = "todas" e NÃO serve para teste). */
export function testAllowed(userIds: readonly string[] | undefined, userId: string): boolean {
  return Array.isArray(userIds) && userIds.length > 0 && userIds.includes(userId);
}

export function bearerIs(authHeader: string | null, secret: string | undefined): boolean {
  if (!secret || !authHeader) return false;
  const got = authHeader.replace(/^Bearer\s+/i, "");
  if (got.length !== secret.length) return false;
  let r = 0;
  for (let i = 0; i < got.length; i++) r |= got.charCodeAt(i) ^ secret.charCodeAt(i);
  return r === 0;
}
