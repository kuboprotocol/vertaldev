// Vertal Apps · "Instalar como app" (docs/VERTAL-APPS-INSTALAR.md). DESLIGADO por padrão.
//
// Cada app gerado no Vertal Chat / Vibe Code vira um PWA próprio em /apps/<id>/ (escopo, start_url e id únicos,
// então vários apps convivem instalados lado a lado). Este módulo só responde aos arquivos do PWA de cada app:
//
//   GET  /apps/<id>/manifest.webmanifest?n=<nome>&c=<cor>&v=<versão>   manifesto do app
//   GET  /apps/<id>/sw.js?v=<versão>                                    service worker do app (offline + notificações)
//   GET  /apps/<id>/icon-192.png | icon-512.png | icon-maskable-512.png | icon.svg   ícone gerado (monograma)
//   POST /apps/api/ticket   (Authorization: Bearer <sessão>)  {projectId} → {ticket}  QR code "instalar no celular"
//   GET  /apps/api/code?t=<ticket>                            código do app para o aparelho que leu o QR
//
// A página /apps/<id>/ em si NÃO é respondida aqui: cai no index.html do site (src/vertal-apps/VertalAppsRoot.tsx).
// Com VERTAL_APPS_INSTALL_ENABLED vazio/"false" nada disso existe (null → o Worker segue como antes).
import { getUserId, table, type SupabaseEnv } from './supabaseRest';

export const VERTAL_APPS_PREFIX = '/apps';
/** Conta do Laércio: lista padrão quando VERTAL_APPS_INSTALL_USER_IDS está vazia. "*" = todos (decisão dele). */
export const VERTAL_APPS_OWNER_IDS = ['5441b397-7be8-44fc-87e8-8057fdb79a0e'];
/** Validade do ticket do QR code (instalar no celular a partir do PC). */
export const VERTAL_APPS_TICKET_TTL_S = 15 * 60;

export interface VertalAppsEnv extends SupabaseEnv {
  /** "true" liga as rotas /apps/*. Vazio/ausente = desligado (padrão). */
  VERTAL_APPS_INSTALL_ENABLED?: string;
  /** Quem pode gerar o QR (ticket). Vazio = só a conta do Laércio; "*" = todos. */
  VERTAL_APPS_INSTALL_USER_IDS?: string;
  /** Opcional: segredo próprio para assinar tickets. Sem ele, deriva da chave secreta do Supabase (HKDF). */
  VERTAL_APPS_TICKET_SECRET?: string;
  /** Notificações com o app fechado (worker/vertalAppsPush.ts). "true" põe o tratamento de push no service worker. */
  VERTAL_APPS_PUSH_ENABLED?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PALETTE = ['#1F3A5F', '#2E5E4E', '#7A3E2E', '#4B3F72', '#2F4858', '#7A5A12', '#3D5A80', '#5B4636', '#1E4D5C', '#6B2D3E'];

export function vertalAppsEnabled(env: VertalAppsEnv): boolean {
  return /^(1|true|yes|on|sim)$/i.test(String(env.VERTAL_APPS_INSTALL_ENABLED ?? '').trim());
}

export function vertalAppsUserAllowed(env: VertalAppsEnv, userId: string | null | undefined): boolean {
  if (!userId) return false;
  const raw = String(env.VERTAL_APPS_INSTALL_USER_IDS ?? '').trim();
  const ids = (raw || VERTAL_APPS_OWNER_IDS.join(',')).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return ids.includes('*') || ids.includes(userId.toLowerCase());
}

export function isAppId(id: string | null | undefined): id is string {
  return !!id && UUID_RE.test(id);
}

/** Nome seguro para manifesto/ícone: sem controles nem < >, espaços juntos, até 40 caracteres. */
export function cleanAppName(raw: string | null | undefined): string {
  // eslint-disable-next-line no-control-regex
  const s = String(raw ?? '').replace(/[\u0000-\u001f\u007f<>"`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  return s || 'App';
}

/** Cor do app: só hex #RRGGBB; senão uma cor sóbria derivada do nome (sempre a mesma para o mesmo nome). */
export function appColor(raw: string | null | undefined, name: string): string {
  const c = String(raw ?? '').trim();
  if (/^#[0-9a-f]{6}$/i.test(c)) return c.toUpperCase();
  let h = 2166136261;
  for (const ch of name) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619) >>> 0;
  return PALETTE[h % PALETTE.length];
}

/** Até duas letras (A–Z, 0–9) do nome, sem acento. "Controle de Gastos" → "CG". */
export function appInitials(name: string): string {
  const words = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  if (!words.length) return 'V';
  if (words.length === 1) return words[0].slice(0, 2);
  return (words[0][0] + words[words.length - 1][0]).slice(0, 2); // primeira e última palavra: "Controle de Gastos" → CG
}

export function cleanVersion(v: string | null): string {
  return String(v ?? '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 32) || '0';
}

export function buildManifest(id: string, params: URLSearchParams): Record<string, unknown> {
  const name = cleanAppName(params.get('n'));
  const color = appColor(params.get('c'), name);
  const v = cleanVersion(params.get('v'));
  const base = `${VERTAL_APPS_PREFIX}/${id}/`;
  const q = `n=${encodeURIComponent(name)}&c=${encodeURIComponent(color)}&v=${v}`;
  return {
    id: base,
    name,
    short_name: name.length > 12 ? name.slice(0, 12).trim() : name,
    description: `${name} · feito no Vertal Dev`,
    start_url: `${base}?source=pwa`,
    scope: base,
    display: 'standalone',
    display_override: ['window-controls-overlay', 'standalone', 'minimal-ui'],
    background_color: '#FFFFFF',
    theme_color: color,
    icons: [
      { src: `${base}icon-192.png?${q}`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `${base}icon-512.png?${q}`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: `${base}icon-maskable-512.png?${q}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: `${base}icon.svg?${q}`, sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
    shortcuts: [
      { name: 'Abrir', url: `${base}?source=shortcut` },
      { name: 'Permissões', url: `${base}?menu=1` },
    ],
    share_target: {
      action: base,
      method: 'GET',
      params: { title: 'share_title', text: 'share_text', url: 'share_url' },
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Ícone: fundo na cor do app + monograma em fonte 5×7 desenhada pixel a pixel (sem canvas no Worker).
// ---------------------------------------------------------------------------------------------------------------
const FONT: Record<string, number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30], E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17], I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16], Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4], U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31], '0': [14, 17, 19, 21, 25, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14], '2': [14, 17, 1, 2, 4, 8, 31], '3': [30, 1, 1, 14, 1, 1, 30],
  '4': [2, 6, 10, 18, 31, 2, 2], '5': [31, 16, 30, 1, 1, 17, 14], '6': [6, 8, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8], '8': [14, 17, 17, 14, 17, 17, 14], '9': [14, 17, 17, 15, 1, 2, 12],
};

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Pixels RGBA do ícone. maskable = fundo cheio (o sistema recorta); senão cantos arredondados transparentes. */
export function iconPixels(size: number, color: string, initials: string, maskable: boolean): Uint8Array {
  const px = new Uint8Array(size * size * 4);
  const [r, g, b] = hexRgb(color);
  const radius = maskable ? 0 : Math.round(size * 0.22);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (radius) {
        const cx = x < radius ? radius : x >= size - radius ? size - radius - 1 : x;
        const cy = y < radius ? radius : y >= size - radius ? size - radius - 1 : y;
        if ((x - cx) ** 2 + (y - cy) ** 2 > radius * radius) continue;
      }
      const i = (y * size + x) * 4;
      px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255;
    }
  }
  const chars = initials.split('').filter((c) => FONT[c]).slice(0, 2);
  if (!chars.length) return px;
  // Área segura do maskable: o miolo. Cada letra 5 colunas + 1 de espaço.
  const cols = chars.length * 6 - 1;
  const cell = Math.max(1, Math.floor((size * (maskable ? 0.42 : 0.5)) / Math.max(cols, 7)));
  const ox = Math.floor((size - cols * cell) / 2);
  const oy = Math.floor((size - 7 * cell) / 2);
  chars.forEach((ch, k) => {
    FONT[ch].forEach((row, ry) => {
      for (let rx = 0; rx < 5; rx++) {
        if (!(row & (1 << (4 - rx)))) continue;
        for (let dy = 0; dy < cell; dy++) {
          for (let dx = 0; dx < cell; dx++) {
            const i = ((oy + ry * cell + dy) * size + ox + (k * 6 + rx) * cell + dx) * 4;
            px[i] = 255; px[i + 1] = 255; px[i + 2] = 255; px[i + 3] = 255;
          }
        }
      }
    });
  });
  return px;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** PNG RGBA 8 bits (zlib via CompressionStream, disponível no Worker e no Node 18+). */
export async function encodePng(size: number, rgba: Uint8Array): Promise<Uint8Array> {
  const row = size * 4 + 1;
  const raw = new Uint8Array(size * row);
  for (let y = 0; y < size; y++) raw.set(rgba.subarray(y * size * 4, (y + 1) * size * 4), y * row + 1); // filtro 0
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, size);
  v.setUint32(4, size);
  ihdr[8] = 8; ihdr[9] = 6;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', await deflate(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export function iconSvg(name: string, color: string): string {
  const initials = appInitials(name);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="${color}"/>` +
    `<text x="256" y="256" dy=".35em" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,sans-serif" font-weight="600" font-size="${initials.length > 1 ? 210 : 260}" fill="#FFFFFF" letter-spacing="-4">${initials}</text></svg>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Service worker de cada app (escopo /apps/<id>/). Versão no nome do cache: app novo → SW novo → cache trocado.
// ---------------------------------------------------------------------------------------------------------------
export function serviceWorkerSource(id: string, version: string, opts: { push?: boolean } = {}): string {
  return `// Vertal Apps · service worker do app ${id} (versão ${version}). Gerado por worker/vertalAppsRoutes.ts.
const ID = ${JSON.stringify(id)};
const V = ${JSON.stringify(version)};
const SCOPE = "/apps/" + ID + "/";
const CACHE = "vertal-app-" + ID + "-" + V;
const SNAPSHOT_CACHE = "vertal-apps-v1";
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(SCOPE, { credentials: "same-origin" });
      if (res.ok) {
        const html = await res.clone().text();
        await cache.put(SCOPE, res);
        const urls = [...html.matchAll(/(?:src|href)="(\\/(?:js|assets|fonts)\\/[^"]+)"/g)].map((m) => m[1]);
        await Promise.all(urls.map((u) => cache.add(u).catch(() => undefined)));
      }
    } catch (_) { /* sem internet na instalação: o cache enche no primeiro uso */ }
  })());
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("vertal-app-" + ID + "-") && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "warm" && Array.isArray(data.urls)) {
    event.waitUntil(caches.open(CACHE).then((c) => Promise.all(data.urls.slice(0, 200).map((u) => c.add(u).catch(() => undefined)))));
  }
});
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin && url.pathname.startsWith(SCOPE + "__vertal/")) {
    event.respondWith(caches.open(SNAPSHOT_CACHE).then((c) => c.match(url.pathname)).then((r) => r || new Response("", { status: 404 })));
    return;
  }
  if (req.mode === "navigate") {
    if (!url.pathname.startsWith(SCOPE)) return;
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 4000);
        const res = await fetch(req, { signal: ctl.signal });
        clearTimeout(timer);
        if (res.ok) await cache.put(SCOPE, res.clone());
        return res;
      } catch (_) {
        return (await cache.match(SCOPE)) || new Response("Sem internet", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
      }
    })());
    return;
  }
  if (url.origin === self.location.origin && /^\\/(js|assets|fonts)\\//.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) await cache.put(req, res.clone());
      return res;
    })());
    return;
  }
  if (url.origin !== self.location.origin && /^(esm\\.sh|unpkg\\.com|cdn\\.tailwindcss\\.com|cdn\\.jsdelivr\\.net|fonts\\.(googleapis|gstatic)\\.com)$/.test(url.hostname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      const net = fetch(req).then((res) => { if (res.ok || res.type === "opaque") cache.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    })());
  }
});
${opts.push ? PUSH_SW_SOURCE : ""}self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) if (new URL(c.url).pathname.startsWith(SCOPE)) return c.focus();
    return self.clients.openWindow(SCOPE);
  })());
});
`;
}

/**
 * Notificações com o app FECHADO (Web Push, worker/vertalAppsPush.ts): o serviço de push acorda este service worker,
 * que mostra o aviso com o ícone do app. Só entra no SW com VERTAL_APPS_PUSH_ENABLED.
 */
export const PUSH_SW_SOURCE = `self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (_) { d = { title: event.data ? event.data.text() : "" }; }
  const title = String(d.title || "Novo aviso").slice(0, 120);
  event.waitUntil(self.registration.showNotification(title, { body: String(d.body || "").slice(0, 400), tag: d.tag ? String(d.tag).slice(0, 64) : undefined, icon: SCOPE + "icon-192.png", badge: SCOPE + "icon-192.png", data: { url: typeof d.url === "string" && d.url.startsWith(SCOPE) ? d.url : SCOPE } }));
});
`;

// ---------------------------------------------------------------------------------------------------------------
// Ticket do QR code: HMAC-SHA256 de {p: projeto, u: dono, e: expira}. Só o dono (na allowlist) gera.
// ---------------------------------------------------------------------------------------------------------------
const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function ticketKey(env: VertalAppsEnv): Promise<CryptoKey | null> {
  const secret = env.VERTAL_APPS_TICKET_SECRET || env.SUPABASE_SECRET_KEY;
  if (!secret) return null;
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('vertal-apps'), info: enc.encode('install-ticket-v1') },
    base,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign', 'verify'],
  );
}

export async function signTicket(env: VertalAppsEnv, projectId: string, userId: string, nowS = Math.floor(Date.now() / 1000)): Promise<string | null> {
  const key = await ticketKey(env);
  if (!key) return null;
  const body = b64url(enc.encode(JSON.stringify({ p: projectId, u: userId, e: nowS + VERTAL_APPS_TICKET_TTL_S })));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(body)));
  return `${body}.${b64url(sig)}`;
}

export async function verifyTicket(env: VertalAppsEnv, ticket: string | null, nowS = Math.floor(Date.now() / 1000)): Promise<{ p: string; u: string } | null> {
  const m = /^([A-Za-z0-9_-]{10,400})\.([A-Za-z0-9_-]{20,100})$/.exec(ticket ?? '');
  if (!m) return null;
  const key = await ticketKey(env);
  if (!key) return null;
  let ok = false;
  try {
    ok = await crypto.subtle.verify('HMAC', key, fromB64url(m[2]), enc.encode(m[1]));
  } catch {
    return null;
  }
  if (!ok) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(fromB64url(m[1]))) as { p?: string; u?: string; e?: number };
    if (!isAppId(data.p) || !data.u || typeof data.e !== 'number' || data.e < nowS) return null;
    return { p: data.p, u: data.u };
  } catch {
    return null;
  }
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
}

async function readProject(env: VertalAppsEnv, projectId: string) {
  const rows = await table(env, 'projects').select<{ id: string; user_id: string; title: string; generated_code: string | null; updated_at: string }>({
    id: `eq.${projectId}`,
    select: 'id,user_id,title,generated_code,updated_at',
    limit: '1',
  });
  return rows[0] ?? null;
}

async function readLatestFiles(env: VertalAppsEnv, projectId: string) {
  const rows = await table(env, 'vibe_project_files').select<{ id: string; path: string; version: number; content: string }>({
    project_id: `eq.${projectId}`,
    select: 'id,path,version,content',
    order: 'version.desc',
    limit: '1500',
  });
  const newest = new Map<string, { id: string; path: string; version: number; content: string }>();
  for (const r of rows) {
    const cur = newest.get(r.path);
    if (!cur || r.version > cur.version) newest.set(r.path, r);
  }
  return [...newest.values()];
}

/** Rotas /apps/*. null = não é deste módulo (ou está desligado): o Worker segue o caminho de sempre. */
export async function handleVertalApps(request: Request, env: VertalAppsEnv, url: URL): Promise<Response | null> {
  if (!vertalAppsEnabled(env)) return null;
  const path = url.pathname;
  if (!path.startsWith(`${VERTAL_APPS_PREFIX}/`)) return null;

  if (path === `${VERTAL_APPS_PREFIX}/api/ticket`) {
    if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
    const userId = await getUserId(env, request.headers.get('Authorization')).catch(() => null);
    if (!userId) return json(401, { error: 'login_required' });
    if (!vertalAppsUserAllowed(env, userId)) return json(403, { error: 'not_enabled' });
    const body = (await request.json().catch(() => ({}))) as { projectId?: string };
    if (!isAppId(body.projectId)) return json(400, { error: 'bad_project' });
    const project = await readProject(env, body.projectId).catch(() => null);
    if (!project || project.user_id !== userId) return json(404, { error: 'not_found' });
    const ticket = await signTicket(env, body.projectId, userId);
    if (!ticket) return json(503, { error: 'not_configured' });
    return json(200, { ticket, expiresIn: VERTAL_APPS_TICKET_TTL_S });
  }

  if (path === `${VERTAL_APPS_PREFIX}/api/code`) {
    if (request.method !== 'GET') return json(405, { error: 'method_not_allowed' });
    const t = await verifyTicket(env, url.searchParams.get('t'));
    if (!t) return json(401, { error: 'ticket_invalid' });
    const project = await readProject(env, t.p).catch(() => null);
    if (!project || project.user_id !== t.u) return json(404, { error: 'not_found' });
    const files = await readLatestFiles(env, t.p).catch(() => []);
    const stamp = [project.updated_at, ...files.map((f) => f.id).sort()].join('|');
    return json(200, {
      projectId: project.id,
      title: project.title,
      generatedCode: project.generated_code ?? '',
      files: files.map((f) => ({ path: f.path, content: f.content })),
      stamp,
    });
  }

  const m = /^\/apps\/([0-9a-fA-F-]{36})\/(manifest\.webmanifest|sw\.js|icon-192\.png|icon-512\.png|icon-maskable-512\.png|icon\.svg)$/.exec(path);
  if (!m || !isAppId(m[1])) return null;
  const id = m[1].toLowerCase();
  const file = m[2];
  const name = cleanAppName(url.searchParams.get('n'));
  const color = appColor(url.searchParams.get('c'), name);

  if (file === 'manifest.webmanifest') {
    return new Response(JSON.stringify(buildManifest(id, url.searchParams)), {
      headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex' },
    });
  }
  if (file === 'sw.js') {
    return new Response(serviceWorkerSource(id, cleanVersion(url.searchParams.get('v')), { push: /^(1|true|yes|on|sim)$/i.test(String(env.VERTAL_APPS_PUSH_ENABLED ?? '').trim()) }), {
      headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex' },
    });
  }
  if (file === 'icon.svg') {
    return new Response(iconSvg(name, color), {
      headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' },
    });
  }
  const size = file === 'icon-192.png' ? 192 : 512;
  const png = await encodePng(size, iconPixels(size, color, appInitials(name), file === 'icon-maskable-512.png'));
  return new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' } });
}

/** Permissions-Policy das páginas /apps/: o app (iframe isolado) só recebe câmera/microfone/local se o dono liberar (allow do iframe). */
export function vertalAppsPermissionsPolicy(): string {
  return 'camera=*, microphone=*, geolocation=*, payment=()';
}

export function isVertalAppPage(path: string): boolean {
  return /^\/apps(\/|$)/.test(path);
}
