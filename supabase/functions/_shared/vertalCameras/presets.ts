// Vertal Câmeras · marcas de câmeras de segurança/DVR/NVR e o endereço RTSP de cada uma. Módulo puro.
// A Ponte (tools/vertal-camera-bridge) usa a cópia em presets.json; o teste confere que as duas batem.
// Os modelos de URL são os documentados pelos fabricantes/comunidade; variam por firmware — o dono pode
// sempre colar a URL completa ("RTSP genérico") ou usar ONVIF (a Ponte descobre sozinha na rede).

export type BrandId = "intelbras" | "hikvision" | "dahua" | "tapo" | "onvif" | "rtsp";

export interface BrandPreset {
  id: BrandId;
  name: string;
  /** {user} {pass} {ip} {port} {channel} {stream} — {stream}: 0 = principal (HD), 1 = secundário (leve). */
  template: string;
  defaultPort: number;
  defaultUser: string;
  /** Canal começa em 1 (DVR/NVR com várias câmeras). */
  channels: boolean;
  notePt: string;
  noteEn: string;
}

export const BRAND_PRESETS: Record<BrandId, BrandPreset> = {
  intelbras: {
    id: "intelbras",
    name: "Intelbras (DVR/NVR/IP)",
    template: "rtsp://{user}:{pass}@{ip}:{port}/cam/realmonitor?channel={channel}&subtype={stream}",
    defaultPort: 554,
    defaultUser: "admin",
    channels: true,
    notePt: "Mesmo padrão da Dahua. No DVR/NVR, o canal é o número da câmera. Use o sub-stream (leve) para ver pelo celular.",
    noteEn: "Same pattern as Dahua. On a DVR/NVR the channel is the camera number. Use the sub-stream (light) for phones.",
  },
  hikvision: {
    id: "hikvision",
    name: "Hikvision / HiLook",
    template: "rtsp://{user}:{pass}@{ip}:{port}/Streaming/Channels/{channel}0{streamPlus1}",
    defaultPort: 554,
    defaultUser: "admin",
    channels: true,
    notePt: "Canal 1 principal = 101, secundário = 102. Ative o RTSP no menu Rede > Avançado se estiver desligado.",
    noteEn: "Channel 1 main = 101, sub = 102. Enable RTSP under Network > Advanced if it is off.",
  },
  dahua: {
    id: "dahua",
    name: "Dahua / Imou",
    template: "rtsp://{user}:{pass}@{ip}:{port}/cam/realmonitor?channel={channel}&subtype={stream}",
    defaultPort: 554,
    defaultUser: "admin",
    channels: true,
    notePt: "Câmeras Imou podem exigir o código de segurança da etiqueta como senha.",
    noteEn: "Imou cameras may need the safety code from the label as the password.",
  },
  tapo: {
    id: "tapo",
    name: "TP-Link Tapo",
    template: "rtsp://{user}:{pass}@{ip}:{port}/stream{streamPlus1}",
    defaultPort: 554,
    defaultUser: "",
    channels: false,
    notePt: "Crie uma \"Conta da câmera\" no app Tapo (Configurações avançadas) e use esse usuário e senha, não os da sua conta TP-Link.",
    noteEn: "Create a \"Camera Account\" in the Tapo app (Advanced settings) and use that username and password, not your TP-Link account.",
  },
  onvif: {
    id: "onvif",
    name: "ONVIF (qualquer marca compatível)",
    template: "onvif://{user}:{pass}@{ip}:{port}",
    defaultPort: 80,
    defaultUser: "admin",
    channels: false,
    notePt: "A Ponte procura câmeras ONVIF na rede e pega o endereço do vídeo sozinha.",
    noteEn: "The Bridge looks for ONVIF cameras on the network and gets the video address by itself.",
  },
  rtsp: {
    id: "rtsp",
    name: "RTSP genérico (colar a URL)",
    template: "{url}",
    defaultPort: 554,
    defaultUser: "",
    channels: false,
    notePt: "Cole a URL rtsp:// que o manual ou o app da câmera mostra.",
    noteEn: "Paste the rtsp:// URL shown in the camera's manual or app.",
  },
};

export const isBrandId = (v: unknown): v is BrandId => typeof v === "string" && Object.prototype.hasOwnProperty.call(BRAND_PRESETS, v);

const IP_OR_HOST = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*)$/i;

export interface PresetFields {
  ip?: string;
  port?: number | string;
  user?: string;
  pass?: string;
  channel?: number | string;
  /** 0 = principal, 1 = secundário. */
  stream?: number | string;
  url?: string;
}

export type BuiltUrl = { ok: true; url: string; masked: string } | { ok: false; error: string };

/** Monta a URL da câmera. Usuário/senha vão codificados (senha com @ ou : não quebra a URL). */
export function buildSourceUrl(brand: BrandId, f: PresetFields): BuiltUrl {
  const p = BRAND_PRESETS[brand];
  if (!p) return { ok: false, error: "unknown_brand" };
  if (brand === "rtsp") {
    const u = String(f.url ?? "").trim();
    if (!/^rtsps?:\/\/[^\s]+$/i.test(u)) return { ok: false, error: "invalid_url" };
    return { ok: true, url: u, masked: maskSourceUrl(u) };
  }
  const ip = String(f.ip ?? "").trim();
  if (!IP_OR_HOST.test(ip)) return { ok: false, error: "invalid_ip" };
  const port = Math.floor(Number(f.port ?? p.defaultPort));
  if (!(port >= 1 && port <= 65535)) return { ok: false, error: "invalid_port" };
  const channel = Math.floor(Number(f.channel ?? 1));
  if (!(channel >= 1 && channel <= 256)) return { ok: false, error: "invalid_channel" };
  const stream = Number(f.stream ?? 1) === 0 ? 0 : 1;
  const user = String(f.user ?? p.defaultUser);
  const pass = String(f.pass ?? "");
  const url = p.template
    .replace("{user}", encodeURIComponent(user))
    .replace("{pass}", encodeURIComponent(pass))
    .replace("{ip}", ip)
    .replace("{port}", String(port))
    .replace("{channel}", String(channel))
    .replace("{streamPlus1}", String(stream + 1))
    .replace("{stream}", String(stream))
    .replace(/^(\w+:\/\/):@/, "$1"); // sem usuário e senha
  return { ok: true, url, masked: maskSourceUrl(url) };
}

/** Esconde a senha para mostrar na tela e nos registros. */
export function maskSourceUrl(url: string): string {
  return String(url ?? "").replace(/^(\w+:\/\/)([^:@/]*):([^@/]*)@/, (_m, s, u) => `${s}${u}:••••@`);
}
