import { readEngineResponse } from "../vertalCodeAi/enginePaused.ts";
// Vertal Cantar (VERTAL_SING) — cliente do motor (app Modal "vertal-avatar" com `song`). Sem Deno: testável no Vitest.
// Mesmo endereço e token do Avatar IA (avatarOwnEngine): VERTAL_OWN_AVATAR_URL/_TOKEN ou o token do Clonador.
export interface SingEngine { url: string; token: string }

export interface SingSubmit {
  imageUrl: string;
  lyrics: string;
  style: string;
  language: string;
  seconds: number;
}

/** Envia o trabalho. Devolve o id "fc-…" do motor, ou null (nada foi cobrado ainda). */
export async function submitVertalSing(engine: SingEngine, s: SingSubmit, fetchImpl: typeof fetch = fetch): Promise<{ id: string } | { error: string; status: number }> {
  try {
    const r = await fetchImpl(`${engine.url}/submit`, {
      method: "POST",
      headers: { Authorization: `Bearer ${engine.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        image_url: s.imageUrl,
        motion: true,
        song: { lyrics: s.lyrics, style: s.style, language: s.language, seconds: s.seconds },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const { data, paused } = await readEngineResponse(r);
    const d = data as { id?: unknown; detail?: unknown };
    if (paused) return { error: "engine_paused", status: 503 };
    if (r.ok && typeof d.id === "string" && /^fc-[A-Za-z0-9]+$/.test(d.id)) return { id: d.id };
    return { error: typeof d.detail === "string" ? d.detail.slice(0, 60) : "engine_busy", status: r.status };
  } catch {
    return { error: "engine_unreachable", status: 0 };
  }
}

export interface SingEngineStatus {
  status: "pending" | "completed" | "failed" | "expired";
  stage?: string | null;
  error?: string | null;
  seconds?: number;
  gpu_s?: number;
  gpu?: string;
  music_gpu_s?: number;
  music_gpu?: string;
  total_s?: number;
  sung?: boolean;
}

export async function vertalSingStatus(engine: SingEngine, id: string, fetchImpl: typeof fetch = fetch): Promise<SingEngineStatus | null> {
  try {
    const r = await fetchImpl(`${engine.url}/status?id=${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${engine.token}` },
      signal: AbortSignal.timeout(20_000),
    });
    if (r.status === 404) return { status: "failed", error: "job_not_found" };
    const d = await r.json().catch(() => null) as SingEngineStatus | null;
    return r.ok && d && typeof d.status === "string" ? d : null;
  } catch {
    return null;
  }
}

export async function fetchVertalSingVideo(engine: SingEngine, id: string, fetchImpl: typeof fetch = fetch): Promise<Uint8Array | null> {
  try {
    const r = await fetchImpl(`${engine.url}/result?id=${encodeURIComponent(id)}&part=video`, {
      headers: { Authorization: `Bearer ${engine.token}` },
      signal: AbortSignal.timeout(90_000),
    });
    if (!r.ok) return null;
    const b = new Uint8Array(await r.arrayBuffer());
    return b.byteLength > 1000 ? b : null;
  } catch {
    return null;
  }
}
