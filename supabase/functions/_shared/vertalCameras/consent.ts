// Vertal Câmeras · portões de LGPD (embutidos, não opcionais). Módulo puro.
//
// - Gravar ou mapear só depois do checklist do modelo confirmado pelo dono (aviso visível etc.).
// - ÁUDIO desligado por padrão. Só liga depois de uma confirmação própria de que as pessoas sabem que o som é
//   gravado. Gravar/enviar conversa de terceiros sem conhecimento deles pode ser interceptação ilegal.
// - Mandar conversas por e-mail exige o áudio liberado E uma segunda confirmação.
// - Nada de reconhecimento facial nem identificar pessoas: pedidos assim são recusados (veja forbiddenRequest).
import { CAMERA_TEMPLATES, type ConsentItemId, type TemplateId } from "./templates.ts";

export const CONSENT_VERSION = 1;

export interface SiteConsent {
  version: number;
  template: TemplateId;
  /** Itens do checklist confirmados. */
  confirmed: ConsentItemId[];
  /** Confirmação própria do áudio (texto de aviso lido e aceito). */
  audioAcknowledged: boolean;
  /** Confirmação extra para mandar conversas/transcrições por e-mail. */
  transcriptEmailAcknowledged: boolean;
  /** Dias de guarda das gravações locais (1–90). */
  retentionDays: number;
  /** Quem confirmou e quando (ISO). */
  confirmedBy: string;
  confirmedAt: string;
}

export type Capability = "view" | "map" | "record_video" | "record_audio" | "record_both" | "describe" | "transcribe" | "email_summary" | "email_transcript";

export const AUDIO_WARNING = {
  pt: "Gravar áudio é diferente de gravar imagem. Gravar ou mandar por e-mail a conversa de outras pessoas sem que elas saibam pode ser crime de interceptação e viola a LGPD. Só ligue o áudio se todo mundo no local for avisado de forma clara (placa \"Ambiente com gravação de som\", aviso aos funcionários por escrito) e se houver um motivo legítimo. Nunca grave em banheiro, vestiário ou áreas íntimas.",
  en: "Recording audio is different from recording video. Recording or emailing other people's conversations without their knowledge can be illegal interception and breaks data protection law. Only turn audio on if everyone on site is clearly told (a \"Sound is recorded here\" sign, written notice to staff) and there is a legitimate reason. Never record in bathrooms, changing rooms or private areas.",
} as const;

export const TRANSCRIPT_EMAIL_WARNING = {
  pt: "Mandar transcrições por e-mail espalha conversas para fora do local. Confirme que as pessoas foram avisadas também disso e que o e-mail de destino é seu ou da sua empresa.",
  en: "Emailing transcripts sends conversations outside the premises. Confirm people were told about this too and that the destination address is yours or your company's.",
} as const;

export const NO_FACE_ID_NOTE = {
  pt: "A Vertal não faz reconhecimento facial nem identifica pessoas. Ela conta pessoas, nota movimento e descreve cenas.",
  en: "Vertal does not do facial recognition or identify people. It counts people, notices movement and describes scenes.",
} as const;

export const clampRetention = (d: unknown) => {
  const n = Math.floor(Number(d));
  return Number.isFinite(n) ? Math.min(Math.max(n, 1), 90) : 7;
};

/** Itens que ainda faltam no checklist do modelo. */
export function missingConsent(c: SiteConsent | null | undefined, template: TemplateId): ConsentItemId[] {
  const need = CAMERA_TEMPLATES[template].consent;
  const have = new Set(c && c.version === CONSENT_VERSION && c.template === template ? c.confirmed : []);
  return need.filter((id) => !have.has(id));
}

export type Gate = { ok: true } | { ok: false; code: "consent_missing" | "audio_not_acknowledged" | "transcript_email_not_acknowledged"; missing?: ConsentItemId[] };

/** O dono pode usar esta capacidade agora? "view" (ver ao vivo) só exige o aviso visível. */
export function gate(c: SiteConsent | null | undefined, template: TemplateId, cap: Capability): Gate {
  const missing = missingConsent(c, template);
  if (cap === "view") {
    return missing.includes("visible_notice") ? { ok: false, code: "consent_missing", missing: ["visible_notice"] } : { ok: true };
  }
  if (missing.length) return { ok: false, code: "consent_missing", missing };
  const audio = cap === "record_audio" || cap === "record_both" || cap === "transcribe" || cap === "email_transcript";
  if (audio && !c?.audioAcknowledged) return { ok: false, code: "audio_not_acknowledged" };
  if (cap === "email_transcript" && !c?.transcriptEmailAcknowledged) return { ok: false, code: "transcript_email_not_acknowledged" };
  return { ok: true };
}

/** Normaliza o que veio do cliente (o servidor confere o mínimo antes de analisar/mandar e-mail). */
export function parseConsent(raw: unknown): SiteConsent | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const template = o.template as TemplateId;
  if (typeof template !== "string" || !Object.prototype.hasOwnProperty.call(CAMERA_TEMPLATES, template)) return null;
  const known = new Set<string>(CAMERA_TEMPLATES[template].consent);
  const confirmed = Array.isArray(o.confirmed) ? o.confirmed.filter((x): x is ConsentItemId => typeof x === "string" && known.has(x)) : [];
  return {
    version: Number(o.version) === CONSENT_VERSION ? CONSENT_VERSION : 0,
    template,
    confirmed: [...new Set(confirmed)],
    audioAcknowledged: o.audioAcknowledged === true,
    transcriptEmailAcknowledged: o.audioAcknowledged === true && o.transcriptEmailAcknowledged === true,
    retentionDays: clampRetention(o.retentionDays),
    confirmedBy: typeof o.confirmedBy === "string" ? o.confirmedBy.slice(0, 200) : "",
    confirmedAt: typeof o.confirmedAt === "string" ? o.confirmedAt.slice(0, 40) : "",
  };
}

// Pedidos que a Vertal recusa (reconhecimento facial / identificar alguém / vigiar pessoa específica).
const FORBIDDEN = new RegExp(
  [
    String.raw`reconhe\p{L}*\s+(facial|de\s+rostos?|(o\s+|os\s+)?rostos?|as?\s+pessoas?|quem)`,
    String.raw`identif\p{L}*\s+(a\s+pessoa|o\s+rosto|as\s+pessoas|pessoas?|quem|rostos?|people|faces?|who|the\s+person)`,
    String.raw`biometri\p{L}*`,
    String.raw`face\s*(id|recognition|match)`,
    String.raw`facial\s+recognition`,
    String.raw`recogni[sz]e\s+(faces?|people|who)`,
    String.raw`quem\s+[ée]\s+(essa|esse|aquela|aquele)\s+pessoa`,
    String.raw`(seguir|rastrear)\s+(a|o)\s+(pessoa|fulan[oa])`,
    String.raw`track\s+(this|that|the)\s+person`,
  ].join("|"),
  "iu",
);

/** O pedido pede algo que não fazemos (rosto/identificação)? */
export function forbiddenRequest(text: string): boolean {
  return FORBIDDEN.test(String(text ?? ""));
}
