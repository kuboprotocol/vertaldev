/**
 * Vertal Apps · a "foto" do app guardada no aparelho (Cache Storage do vertal.dev), para abrir sem internet.
 *
 * O HTML é montado com o MESMO caminho do Preview instantâneo do Vibe Code (src/lib/vibePreview, só leitura):
 * app de uma página (Vertal Chat / app salvo) entra como está; projeto Vite/React é empacotado no navegador.
 * De onde vem o código, em ordem: QR code (ticket) → projeto do dono (sessão do Vertal, RLS) → app publicado (público).
 */
import { supabase } from "@/integrations/supabase/client";
import { applyBundle, planPreview, type PreviewFile } from "@/lib/vibePreview/buildPreview";
import { appBase, cleanAppName, versionOf } from "./core";

export const SNAPSHOT_CACHE = "vertal-apps-v1";

export interface AppSource {
  projectId: string;
  title: string;
  files: PreviewFile[];
  generatedCode: string;
  stamp: string;
  source: "owner" | "published" | "ticket";
}

export interface AppSnapshot {
  id: string;
  name: string;
  html: string;
  version: string;
  savedAt: string;
  source: AppSource["source"];
}

export const snapshotHtmlPath = (id: string) => `${appBase(id)}__vertal/app.html`;
export const snapshotMetaPath = (id: string) => `${appBase(id)}__vertal/meta.json`;

/** Projeto do dono (precisa da sessão do Vertal neste aparelho; RLS garante que só o dono lê). */
export async function loadOwnerSource(projectId: string): Promise<AppSource | null> {
  const { data: s } = await supabase.auth.getSession();
  if (!s.session) return null;
  try {
    const { loadProjectSnapshot } = await import("@/lib/vibePreview/loadProject");
    const snap = await loadProjectSnapshot(projectId);
    if (!snap.files.length && !snap.generatedCode.trim()) return null;
    return { projectId, title: snap.title, files: snap.files, generatedCode: snap.generatedCode, stamp: snap.stamp, source: "owner" };
  } catch {
    return null;
  }
}

/** App publicado (mesma visão pública que /app/<id> usa hoje). */
export async function loadPublishedSource(projectId: string): Promise<AppSource | null> {
  const { data, error } = (await supabase
    .from("published_projects" as never)
    .select("title, generated_code, updated_at, is_published")
    .eq("id", projectId)
    .maybeSingle()) as { data: { title: string | null; generated_code: string | null; updated_at: string | null; is_published: boolean | null } | null; error: unknown };
  if (error || !data || !data.is_published || !data.generated_code) return null;
  return { projectId, title: data.title || "App", files: [], generatedCode: data.generated_code, stamp: `pub|${data.updated_at ?? ""}`, source: "published" };
}

/** Código liberado pelo QR code (o Worker confere o ticket assinado e que o projeto é do dono). */
export async function loadTicketSource(projectId: string, ticket: string): Promise<AppSource | null> {
  try {
    const r = await fetch(`/apps/api/code?t=${encodeURIComponent(ticket)}`, { headers: { Accept: "application/json" } });
    if (!r.ok) return null;
    const j = (await r.json()) as { projectId?: string; title?: string; generatedCode?: string; files?: PreviewFile[]; stamp?: string };
    if (j.projectId !== projectId) return null;
    return { projectId, title: j.title || "App", files: Array.isArray(j.files) ? j.files : [], generatedCode: j.generatedCode || "", stamp: `tk|${j.stamp ?? ""}`, source: "ticket" };
  } catch {
    return null;
  }
}

/** Monta o HTML final (igual ao Preview instantâneo). Lança com mensagem em pt-BR se não houver o que mostrar. */
export async function buildHtml(src: AppSource): Promise<string> {
  const plan = planPreview(src.files, src.generatedCode);
  if (plan.kind === "empty") throw new Error("Projeto sem conteúdo");
  if (plan.kind === "html") return plan.html;
  const { bundleProject } = await import("@/lib/vibePreview/bundle");
  const { planPreviewEnv } = await import("@/lib/vibePreview/env"); // VIBE_PREVIEW_ENV: app publicado recebe as variáveis públicas reais dos .env do projeto (nunca substitutos)
  const out = await bundleProject([...src.files, ...(plan.extraFiles ?? [])], plan.moduleEntries, undefined, { env: planPreviewEnv(src.files, {}, { stubs: false }).env });
  return applyBundle(plan, out);
}

export async function saveSnapshot(snap: AppSnapshot): Promise<void> {
  if (typeof caches === "undefined") return;
  const cache = await caches.open(SNAPSHOT_CACHE);
  await cache.put(snapshotHtmlPath(snap.id), new Response(snap.html, { headers: { "Content-Type": "text/html; charset=utf-8" } }));
  const meta = { id: snap.id, name: snap.name, version: snap.version, savedAt: snap.savedAt, source: snap.source };
  await cache.put(snapshotMetaPath(snap.id), new Response(JSON.stringify(meta), { headers: { "Content-Type": "application/json" } }));
}

export async function readSnapshot(id: string): Promise<AppSnapshot | null> {
  if (typeof caches === "undefined") return null;
  try {
    const cache = await caches.open(SNAPSHOT_CACHE);
    const [h, m] = await Promise.all([cache.match(snapshotHtmlPath(id)), cache.match(snapshotMetaPath(id))]);
    if (!h || !m) return null;
    const meta = (await m.json()) as Omit<AppSnapshot, "html">;
    return { ...meta, html: await h.text() };
  } catch {
    return null;
  }
}

/** Apaga a foto do app e os caches do service worker dele, e tira o service worker do aparelho. */
export async function deleteAppFromDevice(id: string): Promise<void> {
  try {
    if (typeof caches !== "undefined") {
      const cache = await caches.open(SNAPSHOT_CACHE);
      await Promise.all([cache.delete(snapshotHtmlPath(id)), cache.delete(snapshotMetaPath(id))]);
      for (const key of await caches.keys()) if (key.startsWith(`vertal-app-${id}-`)) await caches.delete(key);
      for (const key of await caches.keys()) if (key.startsWith(`vertal-apps-libs-${id}-`)) await caches.delete(key); // bibliotecas offline
    }
    if (typeof navigator !== "undefined" && navigator.serviceWorker?.getRegistrations) {
      for (const reg of await navigator.serviceWorker.getRegistrations()) {
        if (reg.scope.endsWith(appBase(id))) await reg.unregister();
      }
    }
  } catch {
    /* melhor esforço */
  }
}

/**
 * Busca a versão mais nova que este aparelho consegue ler. "same" = a versão é a mesma que já está salva
 * (não empacota de novo); null = nenhuma fonte disponível (sem internet, sem sessão, app não publicado).
 */
export async function fetchLatest(id: string, opts: { ticket?: string | null; currentVersion?: string | null } = {}): Promise<AppSnapshot | "same" | null> {
  const tries: Array<() => Promise<AppSource | null>> = [];
  if (opts.ticket) tries.push(() => loadTicketSource(id, opts.ticket!));
  tries.push(() => loadOwnerSource(id));
  tries.push(() => loadPublishedSource(id));
  for (const t of tries) {
    const src = await t().catch(() => null);
    if (!src) continue;
    const version = versionOf(src.stamp);
    if (opts.currentVersion && version === opts.currentVersion) return "same";
    const html = await buildHtml(src);
    return { id, name: cleanAppName(src.title), html, version, savedAt: new Date().toISOString(), source: src.source };
  }
  return null;
}
