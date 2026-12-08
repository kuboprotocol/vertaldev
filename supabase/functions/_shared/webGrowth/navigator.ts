// Crescer na internet · leitura pelo Vertal Navigator do PRÓPRIO usuário (só leitura, sem IA).
// creative-router → Worker POST /api/navigator/internal/growth (x-navigator-token = NAVIGATOR_INTERNAL_TOKEN,
// mesmo segredo dos posts via navegador do PR #467) → navd POST /growth (navd_growth.py).
// No Worker a rota só existe com NAVIGATOR_GROWTH=on (desligada por padrão). Login/captcha/2FA → errorClass
// "login_required"/"challenge": o radar para esse canal e avisa o usuário (nunca digita senha/código).
import type { NavigatorReadResult } from "./edge.ts";

export function navigatorGrowthUrl(env: (k: string) => string | undefined): string {
  return `${(env("NAVIGATOR_WORKER_URL") || "https://vertal.dev").replace(/\/+$/, "")}/api/navigator/internal/growth`;
}

export function makeNavigatorRead(env: (k: string) => string | undefined, fetchImpl: typeof fetch = fetch) {
  const token = env("NAVIGATOR_INTERNAL_TOKEN") ?? "";
  if (!token) return undefined;
  return async (userId: string, req: { op: "x_search" | "x_profile"; query?: string; handle?: string; tab?: "top" | "live" }): Promise<NavigatorReadResult> => {
    try {
      const res = await fetchImpl(navigatorGrowthUrl(env), {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-navigator-token": token },
        body: JSON.stringify({ userId, ...req }),
        signal: AbortSignal.timeout(120_000),
      });
      if (res.status === 404) return { ok: false, errorClass: "unavailable", message: "navigator_growth_off" };
      const data = await res.json().catch(() => ({})) as Record<string, unknown>;
      return {
        ok: data.ok === true,
        items: Array.isArray(data.items) ? data.items : [],
        profile: data.profile && typeof data.profile === "object" ? data.profile as NavigatorReadResult["profile"] : null,
        errorClass: typeof data.errorClass === "string" ? data.errorClass : undefined,
        message: typeof data.message === "string" ? data.message.slice(0, 300) : undefined,
      };
    } catch (e) {
      return { ok: false, errorClass: "transient", message: String((e as Error)?.message ?? e).slice(0, 120) };
    }
  };
}
