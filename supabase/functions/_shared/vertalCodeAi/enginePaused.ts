// Motor de GPU (Modal) pausado pela conta — limite de gasto do mês, workspace desativado ou cobrança.
// O Modal responde 404/402/429 com texto ("modal-http: workspace … is disabled", "… exceeded its spend limit").
// Antes isso virava "o motor está ocupado" (genérico). Agora a API devolve um erro claro e amigável,
// sempre ANTES de qualquer cobrança (nada foi cobrado; nenhum crédito reservado fica preso).

export const ENGINE_PAUSED_CODE = "engine_temporarily_unavailable";

const PAUSED_RE = /workspace\s+\S+\s+(?:is|has been)\s+disabled|spend(?:ing)?[\s_-]*limit|exceeded\s+(?:its|the|your)\s+(?:monthly\s+)?(?:spend|budget|limit)|billing\s+(?:limit|hold|suspended)|account\s+(?:is\s+)?suspended/i;

/** Verdadeiro quando a resposta do motor é a recusa da conta Modal (não um erro do pedido). */
export function isEnginePaused(status: number, text: string | null | undefined): boolean {
  if (status >= 200 && status < 300) return false;
  return PAUSED_RE.test(String(text ?? "").slice(0, 2000));
}

/** Lê o corpo do motor uma vez: texto (para detectar a pausa) + JSON quando houver. */
export async function readEngineResponse(res: Response): Promise<{ text: string; data: any; paused: boolean }> {
  const text = await res.text().catch(() => "");
  let data: any = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
  return { text, data, paused: isEnginePaused(res.status, text) };
}

export type EngineKind = "video" | "dance" | "cinema" | "music" | "sing" | "voice";

const NAME_PT: Record<EngineKind, string> = { video: "vídeo", dance: "vídeo de dança", cinema: "vídeo cinema", music: "música", sing: "canto", voice: "voz" };
const NAME_EN: Record<EngineKind, string> = { video: "video", dance: "dance video", cinema: "cinema video", music: "music", sing: "singing", voice: "voice" };

export function wantsPortuguese(acceptLanguage: string | null | undefined): boolean {
  return /^\s*pt\b|,\s*pt\b/i.test(String(acceptLanguage ?? ""));
}

/** Mensagem amigável (pt ou en). */
export function enginePausedMessage(kind: EngineKind, pt: boolean): string {
  return pt
    ? `O motor de ${NAME_PT[kind]} está temporariamente indisponível. Nada foi cobrado. Tente novamente mais tarde.`
    : `The ${NAME_EN[kind]} engine is temporarily unavailable. Nothing was charged. Please try again later.`;
}

/** Corpo + status no formato de erro da API Vertal AI (503 + Retry-After de 1 h). */
export function enginePausedError(kind: EngineKind, acceptLanguage: string | null | undefined) {
  return {
    status: 503,
    headers: { "Retry-After": "3600" },
    body: {
      error: {
        message: enginePausedMessage(kind, wantsPortuguese(acceptLanguage)),
        type: "api_error",
        code: ENGINE_PAUSED_CODE,
        charged: false,
        retryable: true,
      },
    },
  };
}
