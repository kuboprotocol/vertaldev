// Recursos criativos que dependem de chaves do servidor (hoje: fal.ai para Avatar AI e para as qualidades
// Realista/Ultra do Video Studio). Pergunta uma vez por sessão ao creative-video (action "capabilities",
// sem custo). Se a pergunta falhar, trata como indisponível: melhor mostrar "Em breve" do que deixar o
// usuário tentar e receber erro.
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type CreativeCapabilities = { avatar: boolean; video_ai: boolean };

export const NO_CAPABILITIES: CreativeCapabilities = { avatar: false, video_ai: false };

export function parseCapabilities(data: unknown): CreativeCapabilities {
  const d = (data ?? {}) as Record<string, unknown>;
  return { avatar: d.avatar === true, video_ai: d.video_ai === true };
}

let cached: Promise<CreativeCapabilities> | null = null;

export function fetchCreativeCapabilities(): Promise<CreativeCapabilities> {
  if (!cached) {
    cached = supabase.functions
      .invoke("creative-video", { body: { action: "capabilities" } })
      .then(({ data, error }) => (error ? NO_CAPABILITIES : parseCapabilities(data)))
      .catch(() => NO_CAPABILITIES);
  }
  return cached;
}

/** Só para testes. */
export function resetCreativeCapabilitiesCache() {
  cached = null;
}

/** null enquanto carrega. */
export function useCreativeCapabilities(): CreativeCapabilities | null {
  const [caps, setCaps] = useState<CreativeCapabilities | null>(null);
  useEffect(() => {
    let alive = true;
    fetchCreativeCapabilities().then((c) => alive && setCaps(c));
    return () => {
      alive = false;
    };
  }, []);
  return caps;
}

/** Qualidades do Video Studio que podem aparecer: as com IA (engine "fal") só com video_ai. */
export function visibleVideoTiers<K extends string>(
  tiers: Record<K, { engine: string }>,
  caps: CreativeCapabilities | null,
): K[] {
  return (Object.keys(tiers) as K[]).filter((k) => tiers[k].engine !== "fal" || caps?.video_ai === true);
}
