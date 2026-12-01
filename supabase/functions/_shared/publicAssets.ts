// Storage split (2026-12): `uploads` is PRIVATE (served with signed URLs); media meant to be embedded in
// published apps or shown as generated output (images and videos) lives in the PUBLIC `public-assets`
// bucket, always under `<userId>/...`. The bucket itself only accepts image/video types (see migration
// 20261201050000_uploads_private_public_assets.sql).

export const PUBLIC_ASSETS_BUCKET = "public-assets";
export const PRIVATE_UPLOADS_BUCKET = "uploads";

/** Normalizes an image content-type to one the public bucket accepts (falls back to png). */
export function publicImageType(type: string | null | undefined): { type: string; ext: string } {
  const t = (type ?? "").toLowerCase();
  if (t.includes("jpeg") || t.includes("jpg")) return { type: "image/jpeg", ext: "jpg" };
  if (t.includes("webp")) return { type: "image/webp", ext: "webp" };
  if (t.includes("gif")) return { type: "image/gif", ext: "gif" };
  return { type: "image/png", ext: "png" };
}

/**
 * True when `url` points at a file in the user's own folder of our Supabase Storage, either a public
 * `public-assets` URL or a signed `uploads` URL. Rejects other hosts, other users and path traversal.
 */
export function isOwnStorageUrl(url: string, supabaseUrl: string, userId: string): boolean {
  try {
    const u = new URL(url);
    const base = new URL(supabaseUrl);
    if (u.protocol !== "https:" || u.host !== base.host || u.pathname.includes("..") || !userId) return false;
    return [
      `/storage/v1/object/public/${PUBLIC_ASSETS_BUCKET}/${userId}/`,
      `/storage/v1/object/sign/${PRIVATE_UPLOADS_BUCKET}/${userId}/`,
    ].some((prefix) => u.pathname.startsWith(prefix));
  } catch {
    return false;
  }
}
