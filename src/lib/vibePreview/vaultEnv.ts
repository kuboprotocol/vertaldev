/**
 * VIBE_PREVIEW_ENV (2026-12-07): valores PÚBLICOS (VITE_*, NEXT_PUBLIC_*…) que o Dev guardou no Cofre de segredos,
 * para o Preview do Vibe Code usar de verdade. Só pede o que o código lê e o projeto não declara em .env.
 * Falhou/demorou → {} (o Preview segue com substitutos e avisa). Nunca pede nome fora dos prefixos públicos.
 */
import { supabase } from "@/integrations/supabase/client";
import { isPublicEnvName } from "./env";

export async function loadPublicEnvFromVault(keys: string[], timeoutMs = 4000): Promise<Record<string, string>> {
  const wanted = [...new Set(keys.filter(isPublicEnvName))].slice(0, 50);
  if (!wanted.length) return {};
  try {
    const call = supabase.functions.invoke("kubo-secrets", { body: { action: "public_env", keys: wanted } });
    const timeout = new Promise<null>((r) => setTimeout(() => r(null), timeoutMs));
    const res = (await Promise.race([call, timeout])) as { data?: { env?: Record<string, unknown> } } | null;
    const env = res?.data?.env ?? {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(env)) if (isPublicEnvName(k) && typeof v === "string" && v) out[k] = v;
    return out;
  } catch {
    return {};
  }
}
