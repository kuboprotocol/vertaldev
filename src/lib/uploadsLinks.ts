import { supabase } from '@/integrations/supabase/client'
import { PRIVATE_UPLOADS_BUCKET, PRIVATE_UPLOAD_URL_TTL } from '@/lib/fileUpload'

/**
 * Links to files in the PRIVATE `uploads` bucket are stored as signed URLs (or, for old messages, as the
 * former public URL / a token-less `/object/sign/uploads/<path>` reference). Signed URLs expire, so text
 * loaded back from the database is re-signed: every such link gets a fresh signed URL for the same path.
 */
const UPLOADS_LINK = /https:\/\/[^\s"'()<>\]]+?\/storage\/v1\/object\/(?:public|sign)\/uploads\/([^\s"'()<>?\]]+)(?:\?token=[^\s"'()<>\]]*)?/g

/** Storage paths (inside `uploads`) referenced by links in `text`, de-duplicated. */
export function uploadsPathsIn(text: string): string[] {
  const out = new Set<string>()
  for (const m of text.matchAll(UPLOADS_LINK)) {
    try {
      const p = decodeURIComponent(m[1])
      if (!p.includes('..')) out.add(p)
    } catch {
      /* malformed escape: leave the link alone */
    }
  }
  return [...out]
}

/** Replaces each `uploads` link whose path is in `signed` with its fresh signed URL. */
export function replaceUploadsLinks(text: string, signed: Map<string, string>): string {
  return text.replace(UPLOADS_LINK, (whole, raw: string) => {
    try {
      return signed.get(decodeURIComponent(raw)) ?? whole
    } catch {
      return whole
    }
  })
}

type Signer = (paths: string[], ttl: number) => Promise<{ data: { path: string | null; signedUrl: string; error: string | null }[] | null; error: unknown }>

const defaultSigner: Signer = (paths, ttl) =>
  supabase.storage.from(PRIVATE_UPLOADS_BUCKET).createSignedUrls(paths, ttl) as ReturnType<Signer>

/**
 * Re-signs every `uploads` link inside the messages' `content`. Links the current user can't sign (other
 * users' files) are left unchanged. Returns the same array when nothing needed re-signing.
 */
export async function resignUploadsLinks<T extends { content?: unknown }>(messages: T[], signer: Signer = defaultSigner): Promise<T[]> {
  const paths = new Set<string>()
  for (const m of messages) if (typeof m?.content === 'string') uploadsPathsIn(m.content).forEach((p) => paths.add(p))
  if (paths.size === 0) return messages
  const { data, error } = await signer([...paths], PRIVATE_UPLOAD_URL_TTL)
  if (error || !data) return messages
  const signed = new Map<string, string>()
  for (const d of data) if (d.path && d.signedUrl && !d.error) signed.set(d.path, d.signedUrl)
  if (signed.size === 0) return messages
  return messages.map((m) => {
    if (typeof m?.content !== 'string') return m
    const content = replaceUploadsLinks(m.content, signed)
    return content === m.content ? m : { ...m, content }
  })
}
