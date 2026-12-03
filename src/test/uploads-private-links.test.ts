// @vitest-environment node
// Bucket `uploads` privado: divisão public-assets x uploads, re-assinatura de links e exceção UPLOADS_PRIVATE do engine guard.
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/integrations/supabase/client', () => ({ supabase: { storage: { from: vi.fn() } } }))

import { PUBLIC_ASSETS_BUCKET, PRIVATE_UPLOADS_BUCKET, uploadBucketFor } from '@/lib/fileUpload'
import { replaceUploadsLinks, resignUploadsLinks, uploadsPathsIn } from '@/lib/uploadsLinks'
import { UPLOADS_PRIVATE_ADDED, UPLOADS_PRIVATE_REMOVED, uploadsPrivateAllow } from '../../scripts/vertal-code-ai/engine-guard.mjs'

const BASE = 'https://abc.supabase.co/storage/v1/object'

describe('uploads private / public-assets split', () => {
  it('images and videos go to public-assets; documents, audio and archives stay private', () => {
    for (const t of ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'video/webm']) {
      expect(uploadBucketFor(t)).toBe(PUBLIC_ASSETS_BUCKET)
    }
    for (const t of [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/csv',
      'audio/mpeg',
      'application/zip',
      'image/svg+xml',
      '',
    ]) {
      expect(uploadBucketFor(t)).toBe(PRIVATE_UPLOADS_BUCKET)
    }
  })

  it('finds uploads paths in public, signed and token-less links, not in other buckets', () => {
    const text = [
      `[spreadsheet: a.xlsx](${BASE}/public/uploads/u1/1_a.xlsx)`,
      `[document: b.pdf](${BASE}/sign/uploads/u1/2_b.pdf?token=abc.def)`,
      `[document: c.pdf](${BASE}/sign/uploads/u1/3_c.pdf)`,
      `[image: d.png](${BASE}/public/public-assets/u1/4_d.png)`,
      `${BASE}/public/uploads/u1/../evil.pdf`,
    ].join('\n')
    expect(uploadsPathsIn(text)).toEqual(['u1/1_a.xlsx', 'u1/2_b.pdf', 'u1/3_c.pdf'])
  })

  it('replaces only links it has a fresh signed URL for', () => {
    const text = `x ${BASE}/sign/uploads/u1/2_b.pdf?token=old y ${BASE}/public/uploads/u2/z.pdf`
    const out = replaceUploadsLinks(text, new Map([['u1/2_b.pdf', `${BASE}/sign/uploads/u1/2_b.pdf?token=new`]]))
    expect(out).toBe(`x ${BASE}/sign/uploads/u1/2_b.pdf?token=new y ${BASE}/public/uploads/u2/z.pdf`)
  })

  it('re-signs message contents and leaves messages without links untouched', async () => {
    const signer = vi.fn(async (paths: string[]) => ({
      data: paths.map((p) => ({ path: p, signedUrl: `${BASE}/sign/uploads/${p}?token=fresh`, error: null })),
      error: null,
    }))
    const msgs = [
      { role: 'user', content: `see (${BASE}/public/uploads/u1/1_a.xlsx)` },
      { role: 'assistant', content: 'ok' },
    ]
    const out = await resignUploadsLinks(msgs, signer)
    expect(signer).toHaveBeenCalledWith(['u1/1_a.xlsx'], 60 * 60 * 24 * 7)
    expect(out[0].content).toBe(`see (${BASE}/sign/uploads/u1/1_a.xlsx?token=fresh)`)
    expect(out[1]).toBe(msgs[1])

    const none = [{ role: 'user', content: 'hi' }]
    expect(await resignUploadsLinks(none, signer)).toBe(none)
    expect(signer).toHaveBeenCalledTimes(1)
  })
})

describe('engine guard: UPLOADS_PRIVATE exception', () => {
  it('allows only the two listed lines', () => {
    const g = { UPLOADS_PRIVATE_ADDED, UPLOADS_PRIVATE_REMOVED, uploadsPrivateAllow }
    const cr = 'supabase/functions/creative-router/index.ts'
    const bp = 'src/pages/BuilderPage.tsx'
    const v = [
      `${cr}: linha existente removida/alterada: ${g.UPLOADS_PRIVATE_REMOVED[cr]}`,
      `${cr}: linha nova fora do conector Vertal AI / busca na web do Vibe Code / design Hallmark: ${g.UPLOADS_PRIVATE_ADDED[cr].slice(0, 120)}`,
      `${bp}: linha nova fora do VERTAL Code AI: ${g.UPLOADS_PRIVATE_ADDED[bp].slice(0, 120)}`,
      `${cr}: linha nova fora do conector Vertal AI / busca na web do Vibe Code / design Hallmark: const x = 1; // UPLOADS_PRIVATE`,
      `${cr}: linha existente removida/alterada: const other = 2;`,
    ]
    expect(g.uploadsPrivateAllow([...v])).toEqual(v.slice(3))
    expect(g.uploadsPrivateAllow([v[0], v[0]])).toEqual([v[0]])
  })
})
