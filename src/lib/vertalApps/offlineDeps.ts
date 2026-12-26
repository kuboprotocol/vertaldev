/**
 * Vertal Apps · bibliotecas externas (CDN) funcionando SEM internet.
 *
 * Por que não no service worker: o app roda num iframe `srcdoc` SEM allow-same-origin (origem opaca), e os navegadores
 * não deixam o service worker do vertal.dev interceptar os pedidos de um documento de origem opaca. Então o pedido do
 * app para o CDN nunca chegava ao cache do SW, e o app abria offline sem React/Tailwind/Chart.js etc.
 *
 * Como fica: ao PREPARAR o app (e a cada versão nova), a moldura baixa os <script src> clássicos e os
 * <link rel="stylesheet"> https do app e guarda no Cache Storage do aparelho, num cache por app e por versão
 * (`vertal-apps-libs-<id>-<versão>`; versão nova = cache novo, o antigo é apagado). Ao abrir, a moldura coloca o
 * conteúdo guardado DENTRO do documento do app como data: URL na própria tag (cache-first; defer/async/media continuam
 * valendo): funciona offline e abre mais rápido.
 *
 * Limites: até 30 arquivos, 3 MB por arquivo, 12 MB por app; só https; respeita `integrity` (SRI) — se não bater, não
 * guarda. Não cobre `<script type="module">`/`import` de esm.sh (os imports internos do módulo continuam indo à rede),
 * fontes e imagens carregadas pelo CSS (url() vira absoluto e segue online).
 * Flag: VITE_VERTAL_APPS_OFFLINE_LIBS. Desligada = app abre exatamente como antes.
 */

export const LIBS_CACHE_PREFIX = "vertal-apps-libs-";
export const OFFLINE_LIMITS = { maxFiles: 30, maxFileBytes: 3_000_000, maxTotalBytes: 12_000_000 } as const;

type Env = Record<string, string | boolean | undefined>;
const ENV = (): Env => (import.meta.env ?? {}) as Env;

export function offlineLibsEnabled(env: Env = ENV()): boolean {
  return /^(1|true|yes|on|sim)$/i.test(String(env.VITE_VERTAL_APPS_OFFLINE_LIBS ?? "").trim());
}

export const libsCacheName = (id: string, version: string) => `${LIBS_CACHE_PREFIX}${id.toLowerCase()}-${version}`;

export interface Dep {
  kind: "script" | "style";
  url: string;
  integrity: string | null;
  /** A tag inteira, como está no HTML (é ela que é trocada). */
  tag: string;
}

const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? (m[2] ?? m[3] ?? m[4] ?? "") : null;
};

const httpsUrl = (raw: string | null): string | null => {
  if (!raw) return null;
  const s = raw.trim().replace(/&amp;/g, "&");
  const full = s.startsWith("//") ? `https:${s}` : s;
  try {
    const u = new URL(full);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
};

/** Dependências externas que dá para guardar: <script src> clássico (sem type=module) e <link rel=stylesheet>. */
export function extractDeps(html: string): Dep[] {
  const out: Dep[] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(/<script\b[^>]*\bsrc\s*=[^>]*>\s*<\/script>/gi)) {
    const tag = m[0];
    const open = tag.slice(0, tag.indexOf(">") + 1);
    const type = (attr(open, "type") ?? "").toLowerCase();
    if (type && type !== "text/javascript" && type !== "application/javascript") continue; // module, json, etc.
    const url = httpsUrl(attr(open, "src"));
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({ kind: "script", url, integrity: attr(open, "integrity"), tag });
  }
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\brel\s*=\s*["']?stylesheet/i.test(tag)) continue;
    const url = httpsUrl(attr(tag, "href"));
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({ kind: "style", url, integrity: attr(tag, "integrity"), tag });
  }
  return out.slice(0, OFFLINE_LIMITS.maxFiles);
}

async function sriOk(integrity: string | null, bytes: ArrayBuffer): Promise<boolean> {
  if (!integrity) return true;
  const want = integrity.trim().split(/\s+/);
  for (const w of want) {
    const m = /^(sha256|sha384|sha512)-(.+)$/.exec(w);
    if (!m) continue;
    const algo = m[1] === "sha256" ? "SHA-256" : m[1] === "sha384" ? "SHA-384" : "SHA-512";
    const d = new Uint8Array(await crypto.subtle.digest(algo, bytes));
    let s = "";
    for (const b of d) s += String.fromCharCode(b);
    if (btoa(s) === m[2]) return true;
  }
  return false;
}

export interface CacheLike {
  match(url: string): Promise<Response | undefined>;
  put(url: string, res: Response): Promise<void>;
}
export interface CachesLike {
  open(name: string): Promise<CacheLike>;
  keys(): Promise<string[]>;
  delete(name: string): Promise<boolean>;
}

/**
 * Guarda as dependências do app neste aparelho (idempotente: o que já está no cache é pulado).
 * Apaga os caches de versões antigas do mesmo app. Nunca lança.
 */
export async function precacheDeps(
  id: string,
  version: string,
  html: string,
  deps: { fetch: typeof fetch; caches: CachesLike | undefined },
): Promise<{ saved: number; skipped: number }> {
  const res = { saved: 0, skipped: 0 };
  if (!deps.caches) return res;
  try {
    const name = libsCacheName(id, version);
    for (const key of await deps.caches.keys()) if (key.startsWith(`${LIBS_CACHE_PREFIX}${id.toLowerCase()}-`) && key !== name) await deps.caches.delete(key);
    const cache = await deps.caches.open(name);
    let total = 0;
    for (const d of extractDeps(html)) {
      const hit = await cache.match(d.url);
      if (hit) {
        total += Number(hit.headers.get("X-Vertal-Bytes") || 0);
        continue;
      }
      try {
        const r = await deps.fetch(d.url, { mode: "cors", credentials: "omit" });
        if (!r.ok) {
          res.skipped++;
          continue;
        }
        const bytes = await r.arrayBuffer();
        if (bytes.byteLength > OFFLINE_LIMITS.maxFileBytes || total + bytes.byteLength > OFFLINE_LIMITS.maxTotalBytes || !(await sriOk(d.integrity, bytes))) {
          res.skipped++;
          continue;
        }
        total += bytes.byteLength;
        await cache.put(d.url, new Response(bytes, { headers: { "Content-Type": d.kind === "script" ? "text/javascript" : "text/css", "X-Vertal-Bytes": String(bytes.byteLength) } }));
        res.saved++;
      } catch {
        res.skipped++;
      }
    }
  } catch {
    /* melhor esforço */
  }
  return res;
}

/** url(...) relativo do CSS → absoluto (o CSS passa a morar dentro do documento do app). */
export function absolutizeCssUrls(css: string, base: string): string {
  return css.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (all, q: string, u: string) => {
    if (/^(data:|https?:|#|\/\/)/i.test(u.trim())) return all;
    try {
      return `url(${q}${new URL(u.trim(), base).toString()}${q})`;
    } catch {
      return all;
    }
  });
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Troca só o endereço da tag (src/href) por um data: URL com o conteúdo guardado e tira o integrity (já conferido ao guardar). */
export function withDataUrl(tag: string, d: Pick<Dep, "kind">, dataUrl: string): string {
  const name = d.kind === "script" ? "src" : "href";
  return tag
    .replace(new RegExp(`(\\s${name}\\s*=\\s*)("[^"]*"|'[^']*'|[^\\s>]+)`, "i"), (_all, pre: string) => `${pre}"${dataUrl}"`)
    .replace(/\sintegrity\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, "");
}

/**
 * Troca as tags externas pelo conteúdo guardado (cache-first), mantendo a própria tag (defer, async, media, ordem):
 * só o endereço vira data: URL. O que não está no cache fica como está (vai à rede).
 */
export async function inlineDeps(html: string, cache: CacheLike | null): Promise<{ html: string; inlined: number }> {
  if (!cache) return { html, inlined: 0 };
  let out = html;
  let inlined = 0;
  for (const d of extractDeps(html)) {
    const hit = await cache.match(d.url).catch(() => undefined);
    if (!hit) continue;
    let bytes = new Uint8Array(await hit.arrayBuffer());
    if (d.kind === "style") bytes = new TextEncoder().encode(absolutizeCssUrls(new TextDecoder().decode(bytes), d.url));
    const dataUrl = `data:${d.kind === "script" ? "text/javascript" : "text/css"};base64,${toBase64(bytes)}`;
    const at = out.indexOf(d.tag);
    if (at < 0) continue;
    out = out.slice(0, at) + withDataUrl(d.tag, d, dataUrl) + out.slice(at + d.tag.length);
    inlined++;
  }
  return { html: out, inlined };
}

/** Abre o cache das bibliotecas do app nesta versão (null = sem Cache Storage). */
export async function openLibsCache(id: string, version: string, c: CachesLike | undefined = typeof caches !== "undefined" ? (caches as unknown as CachesLike) : undefined): Promise<CacheLike | null> {
  if (!c) return null;
  try {
    return await c.open(libsCacheName(id, version));
  } catch {
    return null;
  }
}
