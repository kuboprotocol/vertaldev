// Vertal Câmeras · ferramenta "cameras" do agente do Vertal Chat. Módulo puro.
// Só entra no prompt com a flag do servidor ligada para a conta E a conversa falando de câmera/gravar/vigiar.
// Fora disso o prompt é byte a byte o de antes (mesmo padrão de CHAT_FILES / DNS_TOOLS).
import { DEFAULT_CAMERA_PRICES } from "./config.ts";

export const CAMERAS_OPS = [
  "list", "status", "snapshot", "describe", "record_start", "record_stop", "transcribe_last",
  "rule_add", "rule_list", "rule_remove", "open_hub",
] as const;
export type CamerasOp = (typeof CAMERAS_OPS)[number];
export type RecordMode = "video" | "audio" | "both";

export interface CamerasAction {
  tool: "cameras";
  op: CamerasOp;
  /** id ou nome da câmera; vazio = todas (list/status/record) ou a primeira (snapshot/describe). */
  camera?: string;
  mode?: RecordMode;
  /** describe: pergunta sobre a cena. rule_add: o pedido em texto livre. */
  text?: string;
  /** rule_add estruturada (opcional; validada no navegador com o checklist de LGPD). */
  rule?: Record<string, unknown>;
  ruleId?: string;
  minutes?: number;
}

const p = DEFAULT_CAMERA_PRICES;
export const CAMERAS_TOOL_PROMPT =
  '- {"tool":"cameras","op":"list|status|snapshot|describe|record_start|record_stop|transcribe_last|rule_add|rule_list|rule_remove|open_hub","camera":"nome ou id (opcional)","mode":"video|audio|both","text":"pergunta ou regra em texto","minutes":30} → câmeras conectadas do usuário (celular, PC, webcam, TV com câmera, câmeras de segurança/DVR/NVR pela Ponte). ' +
  `"list"/"status" grátis; "snapshot" tira foto; "describe" descreve o que a câmera vê agora (≈${p.describe} créditos); ` +
  `"record_start" grava no aparelho (vídeo ≈${p.record_video_per_min}/min, áudio ≈${p.record_audio_per_min}/min, os dois ≈${p.record_both_per_min}/min, debitado aos poucos; "minutes" opcional para parar sozinho); "record_stop" para; ` +
  `"transcribe_last" transcreve o último áudio gravado (≈${p.transcribe_per_min}/min); "rule_add" cria regra a partir do texto ("toda conversa → e-mail para x@y", "avisar quando alguém entrar depois das 22h"); "open_hub" abre o painel de câmeras.`;

export const CAMERAS_RULES =
  "Câmeras: use a ferramenta cameras para pedidos de ver, gravar, mapear, vigiar ou mandar por e-mail o que a câmera vê. " +
  "Áudio e envio de conversas por e-mail só funcionam depois que o dono confirma no painel que as pessoas sabem da gravação de som (lei: gravar conversa de terceiros sem aviso pode ser interceptação ilegal) — se a ferramenta responder que falta a confirmação, explique isso em uma frase e mande abrir o painel (op open_hub). " +
  "Nunca faça nem prometa reconhecimento facial ou identificar quem é uma pessoa: recuse com educação e ofereça contar pessoas/descrever a cena. " +
  "Sem câmera conectada, explique em uma frase como conectar (abrir o painel de câmeras e escanear o QR com o celular) e use open_hub.";

const CAM_WORDS =
  /(^|[^\p{L}])(c[âa]meras?|webcam|dvr|nvr|cftv|rtsp|onvif|intelbras|hikvision|dahua|tapo|grav(e|ar|a|ando|ação|acao|ações)|filmar?|filme|vigi(ar|e|a|ando|lância|lancia)|monitor(ar|e|a|amento)|seguran[çc]a da loja|o que (est[áa]|t[áa]) acontecendo|cameras?|record(ing)?|surveillance|cctv|security cam)(?=$|[^\p{L}])/iu;

export function wantsCameras(texts: Array<string | { content?: unknown } | unknown>): boolean {
  return texts.some((t) => {
    const s = typeof t === "string" ? t : t && typeof (t as { content?: unknown }).content === "string" ? (t as { content: string }).content : JSON.stringify(t ?? "");
    return CAM_WORDS.test(s) || s.includes('"tool":"cameras"');
  });
}

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n) : "");

/** Valida a ação do modelo. Inválida → null (a ação some, como nas outras ferramentas). */
export function parseCamerasAction(a: Record<string, unknown>): CamerasAction | null {
  const op = a.op as CamerasOp;
  if (!CAMERAS_OPS.includes(op)) return null;
  const camera = clip(a.camera, 80);
  const text = clip(a.text, 600);
  const mode: RecordMode | undefined = a.mode === "audio" || a.mode === "both" || a.mode === "video" ? a.mode : undefined;
  const out: CamerasAction = { tool: "cameras", op, ...(camera ? { camera } : {}) };
  if (op === "record_start") {
    out.mode = mode ?? "video";
    const m = Math.floor(Number(a.minutes));
    if (Number.isFinite(m) && m > 0) out.minutes = Math.min(m, 24 * 60);
  }
  if (op === "describe" && text) out.text = text;
  if (op === "rule_add") {
    if (!text && !(a.rule && typeof a.rule === "object")) return null;
    if (text) out.text = text;
    if (a.rule && typeof a.rule === "object" && !Array.isArray(a.rule)) out.rule = a.rule as Record<string, unknown>;
  }
  if (op === "rule_remove") {
    const id = clip(a.ruleId ?? a.rule_id, 40);
    if (!/^[0-9a-f-]{36}$/.test(id)) return null;
    out.ruleId = id;
  }
  return out;
}

export const CAMERAS_PRICE_LABEL = "lista grátis; gravar/mapear por minuto e descrever por pedido (créditos debitados aos poucos)";
