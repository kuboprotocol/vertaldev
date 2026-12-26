// KYC no celular (Vertal Navigator → aparelho do próprio usuário). Doc: docs/VERTAL-KYC-CELULAR.md
//
// Quando o Navigator chega numa etapa de verificação de identidade (selfie, prova de vida, foto do
// documento, iframe de um fornecedor de KYC), o agente PAUSA e mostra o cartão "Continuar no celular":
// QR code + link curto assinado, de uso único, que expira em ~10 min e está preso à sessão.
// A etapa é feita no aparelho do usuário, com a câmera real dele.
//
// Regra dura: NUNCA injetar, transmitir ou emular câmera no navegador remoto (nada de câmera virtual,
// nada de MediaStream falso). Prova de vida detecta isso e seria um vetor de injeção. O que existe:
//   - link "continuar no celular" do PRÓPRIO fornecedor, quando a página oferece (preferido);
//   - para upload comum de arquivo (input type=file): foto tirada/escolhida no celular, mostrada ao
//     usuário, enviada pelo link assinado e colocada no input pelo navd (DOM.setFileInputFiles);
//   - etapa só com câmera ao vivo e sem link do fornecedor: o usuário abre o site no próprio celular.
//
// Módulo PURO (sem Deno, sem DOM, sem rede): usado pelo Worker, pela edge function (flag) e pelo front.
//
// Flags (segredo avulso ou chave dentro de VERTAL_GPU_CONFIG; o avulso vence):
//   VERTAL_KYC_HANDOFF_ENABLED   "true" liga. Qualquer outro valor (ou ausente) = desligado para todos.
//   VERTAL_KYC_HANDOFF_USER_IDS  allowlist (uuids). Vazio = só a conta do Laércio. "*" = todos (decisão dele).
// Desligado: as rotas /api/kyc/* respondem 404, o navd não recebe "arm" e nada muda no Navigator.

type Env = Record<string, string | undefined>;

export const KYC_HANDOFF_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio

export const KYC_LIMITS = {
  /** Validade do link curto (uso único). */
  linkTtlMs: 10 * 60_000,
  /** O registro da passagem (só metadados, cifrado) vive um pouco mais que o link (para o cartão mostrar o fim). */
  recordTtlMs: 30 * 60_000,
  /** Arquivo temporário no sandbox (para a página consumir): apagado ao fim da tarefa/sessão ou neste prazo. */
  sandboxFileTtlMs: 15 * 60_000,
  /** Tamanho máximo do arquivo enviado pelo celular. */
  maxFileBytes: 4 * 1024 * 1024,
  /** Pedaços que o Worker manda ao navd (base64), abaixo do limite de corpo do navd (4 MB). */
  navdChunkChars: 1_500_000,
  maxFileName: 80,
} as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FLAG_KEY = /^VERTAL_KYC_HANDOFF_[A-Z_]+$/;
const TRUTHY = /^(1|true|yes|on|sim)$/i;

// ─── Config ─────────────────────────────────────────────────────────────
export function kycEnvFrom(env: Env): Env {
  const out: Env = { ...env };
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!FLAG_KEY.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
    else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === "string").join(",");
  }
  return out;
}

export interface KycConfig {
  enabled: boolean;
  userIds: string[];
  allUsers: boolean;
}

export function loadKycConfig(envIn: Env): KycConfig {
  const env = kycEnvFrom(envIn ?? {});
  const enabled = TRUTHY.test((env.VERTAL_KYC_HANDOFF_ENABLED ?? "").trim());
  const raw = (env.VERTAL_KYC_HANDOFF_USER_IDS ?? "").trim();
  const ids = (raw || KYC_HANDOFF_OWNER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const allUsers = ids.includes("*");
  return { enabled, allUsers, userIds: ids.filter((s) => UUID_RE.test(s)) };
}

export function kycAllowed(cfg: KycConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.allUsers || cfg.userIds.includes(String(userId).toLowerCase());
}

/** Rota de acesso (creative-router, tool "kyc_access"): 200 só para quem está na flag; senão 404 (como chat_files/dns). */
export function kycAccessResponse(userId: string | null | undefined, env: Env): [number, Record<string, unknown>] {
  return kycAllowed(loadKycConfig(env), userId) ? [200, { ok: true, enabled: true }] : [404, { ok: false, error: "not_found" }];
}

// ─── Fornecedores de KYC conhecidos ─────────────────────────────────────
export interface KycVendor {
  id: string;
  name: string;
  /** Domínios registráveis (o host casa com o domínio ou subdomínio). */
  domains: string[];
  /**
   * URLs de sessão do próprio fornecedor que abrem em outro aparelho (fluxo "cross-device" oficial).
   * Só quando a URL casa, o cartão oferece "abrir a verificação do <fornecedor> no celular".
   */
  crossDevice?: RegExp[];
}

export const KYC_VENDORS: KycVendor[] = [
  { id: "unico", name: "Unico", domains: ["unico.io", "unico.app", "acessodigital.com.br", "unicocheck.com"], crossDevice: [/^https:\/\/[a-z0-9.-]*unico\.(io|app)\/(?:[a-z0-9-]+\/)*(?:process|processos|p|link)\/[A-Za-z0-9_-]{8,}/i] },
  { id: "idwall", name: "idwall", domains: ["idwall.co", "idwall.com.br"], crossDevice: [/^https:\/\/[a-z0-9.-]*idwall\.co\/(?:[a-z0-9-]+\/)*(?:flow|sdk|link|l)\/[A-Za-z0-9_-]{8,}/i] },
  { id: "onfido", name: "Onfido", domains: ["onfido.com", "onfido.app"], crossDevice: [/^https:\/\/(?:id|eu\.id|us\.id|ca\.id)\.onfido\.com\/[A-Za-z0-9_-]{6,}/i, /^https:\/\/[a-z0-9.-]*onfido\.(?:com|app)\/(?:[a-z0-9-]+\/)*(?:cross-device|link|l)\/[A-Za-z0-9_-]{6,}/i] },
  { id: "veriff", name: "Veriff", domains: ["veriff.com", "veriff.me"], crossDevice: [/^https:\/\/(?:magic|alchemy|station)\.veriff\.(?:me|com)\/v\/[A-Za-z0-9._-]{10,}/i] },
  { id: "sumsub", name: "Sumsub", domains: ["sumsub.com", "sumsub.io"], crossDevice: [/^https:\/\/in\.sumsub\.com\/(?:websdk\/)?p\/[A-Za-z0-9_-]{6,}/i, /^https:\/\/in\.sumsub\.com\/idensic\/l\/#\/[A-Za-z0-9_-]{6,}/i] },
  { id: "persona", name: "Persona", domains: ["withpersona.com"], crossDevice: [/^https:\/\/inquiry\.withpersona\.com\/(?:verify|inquiry)\?[^#\s]*inquiry-id=inq_[A-Za-z0-9]{6,}/i, /^https:\/\/withpersona\.com\/verify\?[^#\s]*inquiry-id=inq_[A-Za-z0-9]{6,}/i] },
  { id: "jumio", name: "Jumio", domains: ["jumio.com", "jumio.ai", "netverify.com"], crossDevice: [/^https:\/\/[a-z0-9-]+\.web\.[a-z0-9-]+\.jumio\.ai\/web\/v4\/app\?[^#\s]*authorizationToken=/i, /^https:\/\/[a-z0-9.-]*netverify\.com\/web\/v4\/app\?/i] },
  { id: "caf", name: "CAF", domains: ["caf.io", "combateafraude.com"] },
];

export function hostOf(url: string | null | undefined): string {
  try {
    return new URL(String(url ?? "")).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function vendorForHost(host: string): KycVendor | null {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!h) return null;
  return KYC_VENDORS.find((v) => v.domains.some((d) => h === d || h.endsWith(`.${d}`))) ?? null;
}

export function vendorForUrl(url: string | null | undefined): KycVendor | null {
  return vendorForHost(hostOf(url));
}

/** URL de sessão do fornecedor que abre no celular (só https e só nos padrões oficiais). */
export function vendorCrossDeviceUrl(url: string | null | undefined): { vendor: KycVendor; url: string } | null {
  const u = String(url ?? "").trim();
  if (!/^https:\/\//i.test(u) || u.length > 2_000) return null;
  const vendor = vendorForUrl(u);
  if (!vendor?.crossDevice) return null;
  return vendor.crossDevice.some((re) => re.test(u)) ? { vendor, url: u } : null;
}

// ─── Detecção da etapa ──────────────────────────────────────────────────
/** O que o navd lê da página (script FIXO e só leitura, ver navd_kyc.py KYC_PROBE_JS). */
export interface KycProbe {
  url?: string;
  title?: string;
  /** Texto visível (curto). */
  text?: string;
  /** src dos iframes. */
  frames?: string[];
  fileInputs?: Array<{ slot: number; accept?: string; capture?: string; label?: string; multiple?: boolean }>;
  /** Há <video> tocando um MediaStream (câmera ao vivo) na página. */
  liveVideo?: boolean;
  /** Links visíveis (para achar o "continuar no celular" do fornecedor). */
  links?: Array<{ href?: string; text?: string }>;
}

export type KycStepKind = "liveness" | "selfie" | "document" | "identity";

export interface KycUploadSlot {
  slot: number;
  label: string;
  accept: string;
  side: "front" | "back" | "selfie" | "any";
}

export interface KycDetection {
  detected: boolean;
  kind: KycStepKind | null;
  vendor: { id: string; name: string } | null;
  /** Link oficial do fornecedor para continuar no celular (quando a página oferece). */
  vendorPhoneUrl: string | null;
  uploadSlots: KycUploadSlot[];
  /** Etapa só com câmera ao vivo (sem input de arquivo): não há o que enviar pelo Navigator. */
  liveCameraOnly: boolean;
  reasons: string[];
}

const NO_DETECTION: KycDetection = { detected: false, kind: null, vendor: null, vendorPhoneUrl: null, uploadSlots: [], liveCameraOnly: false, reasons: [] };

export function normalizeKycText(s: string): string {
  return String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

// Frases (sem acento, minúsculas). pt / en / es. Os mesmos padrões estão em infra/vertal-browser/navd_kyc.py
// e os dois lados são testados com infra/vertal-browser/kyc_cases.json.
export const KYC_PATTERNS = {
  liveness: /\b(prova de vida|liveness|reconhecimento facial|biometria facial|verificacao facial|face ?match|face verification|facial verification|prueba de vida|verificacion facial|reconocimiento facial|mova (a|sua) cabeca|move your head|gire (a|sua) cabeca|piscar|blink)\b/,
  selfie: /\b(selfie|foto do (seu )?rosto|foto de (seu )?rosto|take a selfie|tire uma selfie|tome una selfie|hazte una selfie|photo of your face)\b/,
  document: /\b(envie (o |seu |a |sua )?(documento|rg|cnh|passaporte)|foto do (seu )?documento|frente do (seu )?documento|verso do (seu )?documento|documento de identidade|documento com foto|carteira de motorista|upload (your|an?) (id|identity document|document|passport|driver'?s licen[cs]e)|photo of your (id|document|passport)|front of your (id|document)|back of your (id|document)|identity document|sube (tu|su) documento|foto de (tu|su) documento|documento de identidad|parte frontal|reverso del documento)\b/,
  identity: /\b(verifique sua identidade|verificacao de identidade|confirme sua identidade|validacao de identidade|verify your identity|identity verification|confirm your identity|kyc|verifica tu identidad|verificacion de identidad|confirma tu identidad)\b/,
  camera: /\b(permit(a|ir) (o )?acesso a camera|permita a camera|allow (access to )?(your )?camera|camera access|camera permission|habilite (a )?camera|ative (a )?camera|permite (el )?acceso a la camara|activa (tu|la) camara|use (a|sua) camera|use your camera|usar la camara)\b/,
} as const;
const PHONE_LINK_RE = /\b(celular|telefone|smartphone|phone|mobile|movil|outro (aparelho|dispositivo)|another device|otro dispositivo|qr ?code|codigo qr)\b/;
const FRONT_RE = /\b(frente|front|frontal|anverso)\b/;
const BACK_RE = /\b(verso|back|reverso|traseira|trasera)\b/;

function slotSide(label: string): KycUploadSlot["side"] {
  const l = normalizeKycText(label);
  if (KYC_PATTERNS.selfie.test(l) || /\b(rosto|face|cara)\b/.test(l)) return "selfie";
  if (BACK_RE.test(l)) return "back";
  if (FRONT_RE.test(l)) return "front";
  return "any";
}

function acceptsDocument(accept: string): boolean {
  const a = accept.toLowerCase().trim();
  if (!a) return true; // sem accept = qualquer arquivo
  return /image\/|\.jpe?g|\.png|\.heic|\.webp|application\/pdf|\.pdf/.test(a);
}

/** Campos de arquivo da página que aceitam foto/PDF (os únicos onde o Navigator pode colocar um arquivo). */
export function uploadSlotsFrom(probe: KycProbe | null | undefined): KycUploadSlot[] {
  const files = (Array.isArray(probe?.fileInputs) ? probe!.fileInputs! : []).filter((f) => f && Number.isInteger(f.slot) && f.slot >= 0 && f.slot < 50).slice(0, 10);
  return files.filter((f) => acceptsDocument(String(f.accept ?? ""))).map((f) => {
    const label = String(f.label ?? "").slice(0, 120);
    return { slot: f.slot, label, accept: String(f.accept ?? "").slice(0, 200), side: slotSide(label) };
  });
}

/**
 * Decide se a página é uma etapa de KYC. Só "detected" com sinal forte: fornecedor conhecido (página ou
 * iframe), pedido de permissão de câmera, ou frase de KYC junto com input de arquivo / câmera ao vivo.
 * Frase sozinha (ex.: um artigo sobre KYC) não pausa o agente.
 */
export function detectKycStep(probe: KycProbe | null | undefined): KycDetection {
  if (!probe || typeof probe !== "object") return NO_DETECTION;
  const url = String(probe.url ?? "");
  const text = normalizeKycText(`${probe.title ?? ""} ${String(probe.text ?? "").slice(0, 6_000)}`);
  const frames = (Array.isArray(probe.frames) ? probe.frames : []).filter((s): s is string => typeof s === "string").slice(0, 30);
  const links = (Array.isArray(probe.links) ? probe.links : []).filter((l) => l && typeof l.href === "string").slice(0, 200);
  const reasons: string[] = [];

  const pageVendor = vendorForUrl(url);
  const frameVendor = frames.map((f) => vendorForUrl(f)).find(Boolean) ?? null;
  const vendor = pageVendor ?? frameVendor;
  if (pageVendor) reasons.push(`vendor_page:${pageVendor.id}`);
  if (frameVendor) reasons.push(`vendor_iframe:${frameVendor.id}`);

  const liveness = KYC_PATTERNS.liveness.test(text);
  const selfie = KYC_PATTERNS.selfie.test(text);
  const doc = KYC_PATTERNS.document.test(text);
  const identity = KYC_PATTERNS.identity.test(text);
  const camera = KYC_PATTERNS.camera.test(text);
  const uploadSlots = uploadSlotsFrom(probe);
  const liveVideo = probe.liveVideo === true;
  if (liveness) reasons.push("text:liveness");
  if (selfie) reasons.push("text:selfie");
  if (doc) reasons.push("text:document");
  if (identity) reasons.push("text:identity");
  if (camera) reasons.push("text:camera");
  if (uploadSlots.length) reasons.push(`file_inputs:${uploadSlots.length}`);
  if (liveVideo) reasons.push("live_video");

  const kycWords = liveness || selfie || doc || identity;
  const strong = !!vendor || camera || (kycWords && (uploadSlots.length > 0 || liveVideo));
  if (!strong) return { ...NO_DETECTION, reasons };

  const kind: KycStepKind = liveness ? "liveness" : selfie && !doc ? "selfie" : doc || uploadSlots.length ? "document" : camera ? "selfie" : "identity";

  // Link oficial do fornecedor: a própria página (sessão cross-device), um iframe de sessão ou um link
  // visível com texto de "continuar no celular" que aponte para o fornecedor ou para o mesmo site.
  let vendorPhoneUrl: string | null = vendorCrossDeviceUrl(url)?.url ?? frames.map((f) => vendorCrossDeviceUrl(f)?.url).find(Boolean) ?? null;
  if (!vendorPhoneUrl) {
    const pageHost = hostOf(url);
    for (const l of links) {
      const href = String(l.href);
      if (!/^https:\/\//i.test(href) || href.length > 2_000) continue;
      const t = normalizeKycText(String(l.text ?? ""));
      const h = hostOf(href);
      const sameSite = !!pageHost && (h === pageHost || h.endsWith(`.${pageHost}`) || pageHost.endsWith(`.${h}`));
      if ((sameSite || !!vendorForHost(h)) && PHONE_LINK_RE.test(t) && (kycWords || vendorForHost(h))) {
        vendorPhoneUrl = href;
        break;
      }
    }
  }
  if (vendorPhoneUrl) reasons.push("vendor_phone_link");

  const liveCameraOnly = uploadSlots.length === 0 && (liveVideo || liveness || camera || (!!frameVendor && !pageVendor));
  return {
    detected: true,
    kind,
    vendor: vendor ? { id: vendor.id, name: vendor.name } : null,
    vendorPhoneUrl,
    uploadSlots,
    liveCameraOnly,
    reasons,
  };
}

// ─── Link curto assinado (uso único) ────────────────────────────────────
const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmac(key: string, msg: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", enc.encode(`vertal-kyc-handoff:v1:${key}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}

const HANDOFF_ID_RE = /^[A-Za-z0-9_-]{16}$/;
const TOKEN_RE = /^([A-Za-z0-9_-]{16})([A-Za-z0-9_-]{16})$/;

export function newHandoffId(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(12)));
}

export function isHandoffId(v: unknown): v is string {
  return typeof v === "string" && HANDOFF_ID_RE.test(v);
}

/** Token do link curto: id (12 bytes) + HMAC truncado (12 bytes), 32 caracteres base64url. */
export async function signHandoffToken(key: string, id: string): Promise<string> {
  if (!HANDOFF_ID_RE.test(id)) throw new Error("bad_handoff_id");
  const mac = await hmac(key, `token:${id}`);
  return `${id}${b64url(mac.slice(0, 12))}`;
}

export async function verifyHandoffToken(key: string, token: unknown): Promise<string | null> {
  const m = typeof token === "string" ? TOKEN_RE.exec(token) : null;
  if (!m) return null;
  const want = b64url((await hmac(key, `token:${m[1]}`)).slice(0, 12));
  let diff = want.length ^ m[2].length;
  for (let i = 0; i < Math.max(want.length, m[2].length); i++) diff |= (want.charCodeAt(i) || 0) ^ (m[2].charCodeAt(i) || 0);
  return diff === 0 ? m[1] : null;
}

/** Hash do segredo do aparelho que abriu o link (o link vale para UM aparelho). */
export async function deviceHash(key: string, id: string, deviceKey: string): Promise<string> {
  return b64url(await hmac(key, `device:${id}:${deviceKey}`));
}

export function newDeviceKey(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(24)));
}

// ─── Estado da passagem ─────────────────────────────────────────────────
// O arquivo NUNCA fica guardado no banco: o celular envia, o Worker confere e repassa ao navd na mesma
// requisição (só em memória). No sandbox ele vive como arquivo temporário até a página consumir
// (apagado ao fim da tarefa, ao encerrar a sessão ou em 15 min). O registro guarda só metadados.
export type KycHandoffStatus = "waiting" | "opened" | "applied" | "done" | "cancelled" | "expired" | "failed";

export interface KycFileMeta {
  name: string;
  mime: string;
  size: number;
  slot: number;
  side: KycUploadSlot["side"];
}

export type KycLang = "pt" | "en" | "es";

export interface KycHandoffRecord {
  v: 1;
  id: string;
  userId: string;
  sessionId: string;
  /** Pedido pendente do navd (pausa automática ou request_kyc_handoff) que esta passagem responde. */
  requestId: string;
  kind: KycStepKind;
  vendor: { id: string; name: string } | null;
  vendorPhoneUrl: string | null;
  uploadSlots: KycUploadSlot[];
  liveCameraOnly: boolean;
  /** URL da página (sem query/fragmento) para o "abra o site no celular". */
  pageUrl: string | null;
  lang: KycLang;
  createdAt: number;
  linkExpiresAt: number;
  status: KycHandoffStatus;
  deviceHash: string | null;
  /** Arquivos já colocados na página (só metadados). */
  files: KycFileMeta[];
  /** Motivo do fim, curto e sem dados pessoais. */
  reason: string | null;
  updatedAt: number;
}

export type KycHandoffEvent =
  | { type: "open"; deviceHash: string }
  | { type: "upload"; deviceHash: string; slot: number }
  | { type: "applied"; file: KycFileMeta }
  | { type: "phone_done"; deviceHash: string }
  | { type: "cancel"; by: "owner" | "phone" }
  | { type: "fail"; reason: string }
  /** A tarefa do navegador parou (ou o navd soltou a pausa) com a passagem ainda aberta: o cartão termina, nada fica "esperando". */
  | { type: "close"; reason: "run_stopped" };

export type KycTransition = { ok: true; record: KycHandoffRecord } | { ok: false; error: "expired" | "used_elsewhere" | "bad_state" | "ended" | "bad_slot" };

const ENDED: KycHandoffStatus[] = ["done", "cancelled", "expired", "failed"];

export function isEnded(status: KycHandoffStatus): boolean {
  return ENDED.includes(status);
}

/** Link vencido = expired (o agente não fica esperando para sempre; o navd também tem seu teto de 10 min). */
export function withExpiry(rec: KycHandoffRecord, now: number): KycHandoffRecord {
  if (!isEnded(rec.status) && now >= rec.linkExpiresAt) return { ...rec, status: "expired", reason: "link_expired", updatedAt: now };
  return rec;
}

/** Todos os campos de arquivo da etapa já receberam um arquivo. */
export function allSlotsFilled(rec: KycHandoffRecord): boolean {
  return rec.uploadSlots.length > 0 && rec.uploadSlots.every((s) => rec.files.some((f) => f.slot === s.slot));
}

export function transitionHandoff(recIn: KycHandoffRecord, ev: KycHandoffEvent, now: number): KycTransition {
  const rec = withExpiry(recIn, now);
  if (isEnded(rec.status)) return { ok: false, error: rec.status === "expired" ? "expired" : "ended" };
  switch (ev.type) {
    case "open": {
      if (rec.deviceHash !== null && rec.deviceHash !== ev.deviceHash) return { ok: false, error: "used_elsewhere" };
      return { ok: true, record: { ...rec, status: rec.status === "waiting" ? "opened" : rec.status, deviceHash: ev.deviceHash, updatedAt: now } };
    }
    case "upload": {
      if (rec.deviceHash === null || rec.deviceHash !== ev.deviceHash) return { ok: false, error: "used_elsewhere" };
      if (rec.status !== "opened" && rec.status !== "applied") return { ok: false, error: "bad_state" };
      // Etapa só com câmera ao vivo: nada vai para o navegador remoto.
      if (rec.liveCameraOnly || !rec.uploadSlots.some((s) => s.slot === ev.slot)) return { ok: false, error: "bad_slot" };
      return { ok: true, record: rec };
    }
    case "applied": {
      if (rec.status !== "opened" && rec.status !== "applied") return { ok: false, error: "bad_state" };
      const files = [...rec.files.filter((f) => f.slot !== ev.file.slot), ev.file].slice(-6);
      return { ok: true, record: { ...rec, status: "applied", files, updatedAt: now } };
    }
    case "phone_done": {
      if (rec.deviceHash === null || rec.deviceHash !== ev.deviceHash) return { ok: false, error: "used_elsewhere" };
      if (rec.status !== "opened" && rec.status !== "applied") return { ok: false, error: "bad_state" };
      return { ok: true, record: { ...rec, status: "done", reason: rec.files.length ? "files_applied" : "phone_done", updatedAt: now } };
    }
    case "cancel":
      return { ok: true, record: { ...rec, status: "cancelled", reason: ev.by === "phone" ? "cancelled_on_phone" : "cancelled", updatedAt: now } };
    case "fail":
      return { ok: true, record: { ...rec, status: "failed", reason: ev.reason.replace(/[^a-z0-9_]/gi, "").slice(0, 40) || "failed", updatedAt: now } };
    case "close":
      return { ok: true, record: { ...rec, status: "cancelled", reason: ev.reason, updatedAt: now } };
  }
}

/** Resposta ao navd para o pedido pausado (o agente continua ou para). */
export function navdAnswerFor(rec: KycHandoffRecord): "done" | "uploaded" | "cancelled" | "expired" | "failed" | null {
  if (rec.status === "done") return rec.files.length ? "uploaded" : "done";
  if (rec.status === "cancelled") return "cancelled";
  if (rec.status === "expired") return "expired";
  if (rec.status === "failed") return "failed";
  return null;
}

/** Página sem query nem fragmento (tokens costumam estar ali). Só https/http. */
export function safePageUrl(url: string | null | undefined): string | null {
  try {
    const u = new URL(String(url ?? ""));
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return `${u.origin}${u.pathname}`.slice(0, 500);
  } catch {
    return null;
  }
}

export function newHandoffRecord(input: {
  id: string; userId: string; sessionId: string; requestId: string; detection: KycDetection; pageUrl: string | null; lang: KycLang; now: number;
}): KycHandoffRecord {
  const d = input.detection;
  return {
    v: 1,
    id: input.id,
    userId: input.userId,
    sessionId: input.sessionId,
    requestId: input.requestId,
    kind: d.kind ?? "identity",
    vendor: d.vendor,
    vendorPhoneUrl: d.vendorPhoneUrl,
    uploadSlots: d.uploadSlots.slice(0, 6),
    liveCameraOnly: d.liveCameraOnly,
    pageUrl: safePageUrl(input.pageUrl),
    lang: input.lang,
    createdAt: input.now,
    linkExpiresAt: input.now + KYC_LIMITS.linkTtlMs,
    status: "waiting",
    deviceHash: null,
    files: [],
    reason: null,
    updatedAt: input.now,
  };
}

/** Visão para o dono (cartão no Chat/Vibe Code): sem o hash do aparelho, sem a URL do fornecedor. */
export function ownerView(rec: KycHandoffRecord, now: number) {
  const r = withExpiry(rec, now);
  return {
    id: r.id, sessionId: r.sessionId, status: r.status, kind: r.kind, vendor: r.vendor, hasVendorLink: !!r.vendorPhoneUrl,
    uploadSlots: r.uploadSlots, liveCameraOnly: r.liveCameraOnly, lang: r.lang, linkExpiresAt: r.linkExpiresAt, reason: r.reason, updatedAt: r.updatedAt,
    files: r.files.map((f) => ({ name: f.name, mime: f.mime, size: f.size, slot: f.slot, side: f.side })),
  };
}

/** Visão para o celular: o que fazer, sem ids de sessão/usuário. */
export function phoneView(rec: KycHandoffRecord, now: number) {
  const r = withExpiry(rec, now);
  return {
    status: r.status, kind: r.kind, vendor: r.vendor, vendorPhoneUrl: r.vendorPhoneUrl, pageUrl: r.liveCameraOnly && !r.vendorPhoneUrl ? r.pageUrl : null,
    uploadSlots: r.uploadSlots.map((s) => ({ slot: s.slot, label: s.label, side: s.side, ...(wantsPhotoOnly(s.accept) ? { photoOnly: true } : {}) })), liveCameraOnly: r.liveCameraOnly,
    lang: r.lang, linkExpiresAt: r.linkExpiresAt, sent: r.files.map((f) => ({ slot: f.slot, name: f.name, size: f.size, side: f.side })),
  };
}

// ─── Arquivo ─────────────────────────────────────────────────────────────
export const KYC_FILE_TYPES: Record<string, { ext: string; magic: (b: Uint8Array) => boolean }> = {
  "image/jpeg": { ext: "jpg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/png": { ext: "png", magic: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  "image/webp": { ext: "webp", magic: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 },
  "image/heic": { ext: "heic", magic: (b) => b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70 },
  "image/heif": { ext: "heif", magic: (b) => b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70 },
  "application/pdf": { ext: "pdf", magic: (b) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 },
};

export function sanitizeFileName(name: unknown, mime: string): string {
  const ext = KYC_FILE_TYPES[mime]?.ext ?? "bin";
  const base = String(name ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\.[a-z0-9]{1,5}$/, "")
    .replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, KYC_LIMITS.maxFileName - 6) || "documento";
  return `${base}.${ext}`;
}

export type KycFileCheck = { ok: true; mime: string; name: string } | { ok: false; error: "too_large" | "empty" | "type" | "mismatch" };

export function validateKycFile(input: { name?: unknown; mime?: unknown; bytes: Uint8Array }): KycFileCheck {
  const mime = String(input.mime ?? "").toLowerCase().split(";")[0].trim();
  if (!input.bytes || input.bytes.length === 0) return { ok: false, error: "empty" };
  if (input.bytes.length > KYC_LIMITS.maxFileBytes) return { ok: false, error: "too_large" };
  const t = KYC_FILE_TYPES[mime];
  if (!t) return { ok: false, error: "type" };
  if (input.bytes.length < 12 || !t.magic(input.bytes)) return { ok: false, error: "mismatch" };
  return { ok: true, mime, name: sanitizeFileName(input.name, mime) };
}

export function isKycSide(v: unknown): v is KycUploadSlot["side"] {
  return v === "front" || v === "back" || v === "selfie" || v === "any";
}

// ─── Idioma ──────────────────────────────────────────────────────────────
/** Pedido explícito → idioma salvo do usuário → navegador → pt-BR. Fora de pt/en/es: inglês. */
export function kycLang(...candidates: Array<string | null | undefined>): KycLang {
  for (const c of candidates) {
    const l = String(c ?? "").trim().toLowerCase();
    if (!l) continue;
    if (l.startsWith("pt")) return "pt";
    if (l.startsWith("es")) return "es";
    return "en";
  }
  return "pt";
}

export function isKycLang(v: unknown): v is KycLang {
  return v === "pt" || v === "en" || v === "es";
}

/**
 * Idioma da passagem (cartão, página do celular, frases de fim e aprovação): o idioma em que o usuário escreve
 * no chat → o idioma salvo da conta → o navegador (só reserva) → pt-BR. Bug do teste real (05/12): num navegador
 * em inglês o cartão e a página saíam em inglês com a conversa em português.
 */
export function pickKycLang(o: { chat?: string | null; setting?: string | null; browser?: string | null }): KycLang {
  return kycLang(o.chat, o.setting, o.browser);
}

// ─── Frases de fim (navd) no idioma da conversa ─────────────────────────────────────────────
// O navd (template E2B) escreve sempre em pt-BR; o cliente troca pela frase do idioma da conversa.
// As frases pt TÊM de ser iguais às de kyc_stop_text() em infra/vertal-browser/navd.py (teste garante).
export type KycStopReason = "cancelled" | "expired" | "failed" | "disarmed" | "field_loop" | "other";
export const KYC_STOP_TEXTS: Record<KycLang, Record<KycStopReason, string>> = {
  pt: {
    cancelled: "Parei: você cancelou a verificação de identidade no celular. Nada foi enviado.",
    expired: "Parei: o link para concluir a verificação no celular expirou. Peça de novo quando quiser.",
    failed: "Parei: não consegui colocar o arquivo na página. Nada foi enviado.",
    disarmed: "Parei na etapa de verificação de identidade: o cartão para continuar no celular foi fechado.",
    field_loop: "Parei: o arquivo que você mandou pelo celular já está no campo, e eu não vou mexer nele. Confira a página e continue você, ou peça de novo.",
    other: "Parei na etapa de verificação de identidade.",
  },
  en: {
    cancelled: "I stopped: you cancelled the identity check on your phone. Nothing was sent.",
    expired: "I stopped: the link to finish the check on your phone expired. Ask again whenever you like.",
    failed: "I stopped: I couldn't put the file on the page. Nothing was sent.",
    disarmed: "I stopped at the identity check: the card to continue on your phone was closed.",
    field_loop: "I stopped: the file you sent from your phone is already in the field, and I won't touch it. Check the page and continue yourself, or ask again.",
    other: "I stopped at the identity check step.",
  },
  es: {
    cancelled: "Me detuve: cancelaste la verificación de identidad en el celular. No se envió nada.",
    expired: "Me detuve: el enlace para terminar la verificación en el celular venció. Pídelo de nuevo cuando quieras.",
    failed: "Me detuve: no pude poner el archivo en la página. No se envió nada.",
    disarmed: "Me detuve en la verificación de identidad: se cerró la tarjeta para continuar en el celular.",
    field_loop: "Me detuve: el archivo que enviaste desde el celular ya está en el campo y no lo voy a tocar. Revisa la página y continúa tú, o pídelo de nuevo.",
    other: "Me detuve en el paso de verificación de identidad.",
  },
};

/** Qual frase de fim é esta (em qualquer idioma), ou null se não for uma frase de fim do KYC. */
export function kycStopReasonOf(text: string | null | undefined): KycStopReason | null {
  const t = String(text ?? "").trim();
  if (!t) return null;
  for (const lang of ["pt", "en", "es"] as KycLang[]) {
    for (const [reason, phrase] of Object.entries(KYC_STOP_TEXTS[lang]) as Array<[KycStopReason, string]>) {
      if (t === phrase) return reason;
    }
  }
  return null;
}

/**
 * Motivo do fim do KYC visto nos eventos DESTA tarefa (evento "kyc_stopped" do navd, que só existe com o
 * KYC armado = flag do usuário). Bug do teste 06/12: o resultado final da tarefa às vezes é o texto do
 * último passo ("🔗 Navigated to …") e não a frase de fim; o evento é a fonte confiável. null = sem fim de KYC.
 */
export function kycStopReasonFromEvents(events: ReadonlyArray<{ type?: unknown; result?: unknown }> | null | undefined): KycStopReason | null {
  let found: KycStopReason | null = null;
  for (const e of events ?? []) {
    if (!e || e.type !== "kyc_stopped") continue;
    const r = String(e.result ?? "");
    found = (["cancelled", "expired", "failed", "disarmed", "field_loop"] as string[]).includes(r) ? (r as KycStopReason) : "other";
  }
  return found;
}

/** Resposta curta do chat quando a verificação no celular terminou neste pedido (o chat para e espera o usuário). */
export const KYC_CHAT_STOP_REPLIES: Record<KycLang, Record<KycStopReason, string>> = {
  pt: {
    cancelled: "Parei, como você pediu. Nada foi enviado. Quando quiser continuar, é só me pedir.",
    expired: "Parei: o link do celular expirou e nada foi enviado. Quando quiser, é só me pedir de novo.",
    failed: "Parei: não consegui colocar o arquivo na página e nada foi enviado. Quando quiser, é só me pedir de novo.",
    disarmed: "Parei na verificação de identidade e nada foi enviado. Quando quiser continuar, é só me pedir.",
    field_loop: "Parei: o arquivo do celular já está no campo e eu não vou mexer nele. Confira a página e me diga como seguir.",
    other: "Parei na verificação de identidade. Quando quiser continuar, é só me pedir.",
  },
  en: {
    cancelled: "Stopped, as you asked. Nothing was sent. Just ask when you want to continue.",
    expired: "Stopped: the phone link expired and nothing was sent. Just ask again when you're ready.",
    failed: "Stopped: I couldn't put the file on the page, and nothing was sent. Just ask again when you're ready.",
    disarmed: "Stopped at the identity check, and nothing was sent. Just ask when you want to continue.",
    field_loop: "Stopped: the file from your phone is already in the field and I won't touch it. Check the page and tell me how to go on.",
    other: "Stopped at the identity check. Just ask when you want to continue.",
  },
  es: {
    cancelled: "Me detuve, como pediste. No se envió nada. Pídemelo cuando quieras continuar.",
    expired: "Me detuve: el enlace del celular venció y no se envió nada. Pídemelo de nuevo cuando quieras.",
    failed: "Me detuve: no pude poner el archivo en la página y no se envió nada. Pídemelo de nuevo cuando quieras.",
    disarmed: "Me detuve en la verificación de identidad y no se envió nada. Pídemelo cuando quieras continuar.",
    field_loop: "Me detuve: el archivo del celular ya está en el campo y no lo voy a tocar. Revisa la página y dime cómo seguir.",
    other: "Me detuve en la verificación de identidad. Pídemelo cuando quieras continuar.",
  },
};

export function kycChatStopReply(reason: KycStopReason | null | undefined, lang: KycLang | null | undefined): string {
  const l: KycLang = lang && KYC_CHAT_STOP_REPLIES[lang] ? lang : "pt";
  return KYC_CHAT_STOP_REPLIES[l][reason ?? "other"] ?? KYC_CHAT_STOP_REPLIES[l].other;
}

/** Troca a frase de fim do navd pela do idioma da conversa. Qualquer outro texto volta igual. */
export function localizeKycStopText(text: string, lang: KycLang | null | undefined): string {
  if (!lang || lang === "pt") return text;
  const reason = kycStopReasonOf(text);
  if (!reason) return text;
  return KYC_STOP_TEXTS[lang][reason];
}

// ─── Chat (Vertal Chat): pedido de documento/selfie com a flag ligada ───────────────────────────
// Bug do teste real (05/12): o chat recusava "envie a foto do meu documento". Com a flag ligada para o usuário,
// o chat oferece o "Continuar no celular" (o próprio usuário tira/escolhe a foto no celular e toca para enviar).
// Nunca gera, inventa ou edita documento, e nunca manda o navegador "criar uma imagem de teste".
const KYC_CHAT_HINTS = /\b(foto d[oa] (meu |minha |seu |sua )?(documento|rg|cnh|passaporte|identidade|rosto)|documento de identidade|(meu|minha|seu|sua) (rg|cnh|passaporte|identidade)|selfie|prova de vida|verifica[cç][aã]o de identidade|validar (minha |a )?identidade|kyc|upload (of |do |da )?(my |meu |minha )?(id|document|passport)|photo of my (id|document|passport|face)|identity verification|verify my identity|foto de mi (documento|cara)|verificaci[oó]n de identidad)\b/i;

export function wantsKycHelp(text: string | null | undefined): boolean {
  return KYC_CHAT_HINTS.test(String(text ?? ""));
}

export const KYC_CHAT_RULE =
  "Documento/selfie/prova de vida num site (KYC no celular LIGADO para este usuário): NÃO recuse. Use navigator run com a tarefa de abrir a página e chegar na etapa; " +
  "quando o site pedir a foto, o Navigator pausa e o cartão \"Continuar no celular\" aparece aqui: o usuário tira ou escolhe a foto no PRÓPRIO celular e toca para enviar. " +
  "Diga isso em uma frase, começando pelo que você vai fazer (ex.: \"Abro a página e, quando o site pedir a foto, aparece aqui o cartão Continuar no celular para você enviar do seu celular.\"). " +
  "Nunca comece com \"não consigo\", \"não posso\" ou \"não devo\" e não pergunte se pode abrir: abra. Nunca gere, invente, edite ou baixe documento/foto, nunca peça a foto no chat e nunca escreva na tarefa do navegador para criar/usar imagem de teste ou enviar arquivo: " +
  "escreva \"chegue na etapa de envio do documento e espere o usuário enviar pelo celular\". " +
  "Se o Navigator parar por cancelamento, link vencido ou campo já preenchido, NÃO repita a tarefa sozinho: diga o que aconteceu em uma frase e espere o usuário pedir de novo.";

/** Frase de fim do navd numa etapa de KYC (cancelado, vencido, falha, cartão fechado, campo já preenchido). */
export function isKycStopText(text: string | null | undefined): boolean {
  const t = String(text ?? "");
  if (/^Parei(:| na etapa de verifica)/.test(t.trim()) && /(verifica[cç][aã]o|celular|identidade|arquivo)/i.test(t)) return true;
  return kycStopReasonOf(t) !== null; // frase já trocada para en/es (idioma da conversa)
}

// ─── Página mudou depois do link (caso X 09/12) ──────────────────────────
// Espelho de accepts_mime / wants_photo_only / rearm_slot em navd_kyc.py.
/** O campo (atributo accept) aceita este tipo? accept vazio = qualquer arquivo. */
export function acceptsMime(accept: string | null | undefined, mime: string): boolean {
  const a = String(accept ?? "").toLowerCase().trim();
  if (!a) return true;
  const m = String(mime ?? "").toLowerCase();
  const ext = KYC_FILE_TYPES[m]?.ext ?? "";
  for (const part of a.split(",").map((x) => x.trim()).filter(Boolean)) {
    if (part === m || part === "*/*") return true;
    if (part.endsWith("/*") && m.startsWith(part.slice(0, -1))) return true;
    if (part.startsWith(".") && ext && (part.slice(1) === ext || (ext === "jpg" && (part === ".jpeg" || part === ".jpg")))) return true;
  }
  return false;
}

/** Campo que aceita foto e NÃO aceita PDF (o X, por exemplo): PDF tem que virar foto antes. */
export function wantsPhotoOnly(accept: string | null | undefined): boolean {
  return !!String(accept ?? "").trim() && acceptsMime(accept, "image/jpeg") && !acceptsMime(accept, "application/pdf");
}

/**
 * A página do site mudou enquanto o link estava aberto: o MESMO link passa a valer para os campos de arquivo da
 * página nova (em vez de "o site mudou de página"). Só re-arma se a passagem está viva, a URL mudou e a página
 * nova tem campo de arquivo. Arquivos já colocados na página antiga saem da conta (a página nova pede de novo).
 */
export function rearmHandoff(rec: KycHandoffRecord, probe: KycProbe | null | undefined, now: number): KycHandoffRecord | null {
  const fresh = withExpiry(rec, now);
  if (isEnded(fresh.status) || !probe) return null;
  const url = safePageUrl(probe.url ?? null);
  const slots = uploadSlotsFrom(probe);
  if (!url || !slots.length) return null;
  const sameSlots = JSON.stringify(slots.map((s) => [s.slot, s.accept])) === JSON.stringify(fresh.uploadSlots.map((s) => [s.slot, s.accept]));
  if (url === fresh.pageUrl && sameSlots) return null;
  return {
    ...fresh, pageUrl: url, uploadSlots: slots, liveCameraOnly: false,
    files: url === fresh.pageUrl ? fresh.files.filter((f) => slots.some((s) => s.slot === f.slot)) : [],
    status: fresh.status === "applied" ? "opened" : fresh.status,
    // Mais um tempo para a pessoa terminar no celular (nunca além do registro).
    linkExpiresAt: Math.min(Math.max(fresh.linkExpiresAt, now + 5 * 60_000), fresh.createdAt + KYC_LIMITS.recordTtlMs - 60_000),
    reason: "rearmed", updatedAt: now,
  };
}
