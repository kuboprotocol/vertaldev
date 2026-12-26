// Recursos criativos que dependem de chaves do servidor (hoje: fal.ai para Avatar AI e para as qualidades
// Realista/Ultra do Video Studio). Pergunta uma vez por sessão ao creative-video (action "capabilities",
// sem custo). Se a pergunta falhar, trata como indisponível: melhor mostrar "Em breve" do que deixar o
// usuário tentar e receber erro.
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type AvatarVoiceOption = { id: string; label: string };

export type CreativeCapabilities = {
  avatar: boolean;
  video_ai: boolean;
  /** "own" = GPU própria (Vertal Avatar na Modal, só contas liberadas); "fal" = caminho antigo; null = indisponível. */
  avatar_engine?: "own" | "fal" | null;
  /** Só no motor próprio: vozes prontas e as vozes clonadas do usuário ("mine:<id>"). */
  avatar_voices?: AvatarVoiceOption[];
  avatar_max_text_chars?: number;
};

export const NO_CAPABILITIES: CreativeCapabilities = { avatar: false, video_ai: false };

export function parseCapabilities(data: unknown): CreativeCapabilities {
  const d = (data ?? {}) as Record<string, unknown>;
  const caps: CreativeCapabilities = { avatar: d.avatar === true, video_ai: d.video_ai === true };
  if (d.avatar_engine === "own" || d.avatar_engine === "fal") caps.avatar_engine = d.avatar_engine;
  if (caps.avatar_engine === "own") {
    const voices: AvatarVoiceOption[] = [];
    for (const v of Array.isArray(d.avatar_my_voices) ? d.avatar_my_voices : []) {
      const r = v as Record<string, unknown>;
      if (typeof r?.id === "string" && r.id.startsWith("mine:")) voices.push({ id: r.id, label: `Minha voz · ${String(r.name ?? "").slice(0, 40)}` });
    }
    for (const v of Array.isArray(d.avatar_presets) ? d.avatar_presets : []) {
      const r = v as Record<string, unknown>;
      const label = (r?.label as Record<string, unknown> | undefined)?.pt;
      if (typeof r?.id === "string" && r.id.startsWith("preset:") && typeof label === "string") voices.push({ id: r.id, label });
    }
    caps.avatar_voices = voices;
    const max = Number(d.avatar_max_text_chars);
    if (Number.isFinite(max) && max > 0) caps.avatar_max_text_chars = max;
  }
  return caps;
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
