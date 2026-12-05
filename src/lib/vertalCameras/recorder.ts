// Vertal Câmeras · gravação LOCAL (MediaRecorder → IndexedDB deste navegador). Nada sobe para a nuvem.
// Em trechos de 10 min (não estoura a memória em gravações longas). Guarda pelo prazo do checklist e apaga depois.
export type RecordMode = 'video' | 'audio' | 'both'

export interface RecordingMeta {
  id: string
  userId: string
  cameraId: string
  cameraName: string
  mode: RecordMode
  mime: string
  startedAt: number
  endedAt: number
  size: number
}

const DB = 'vertal-cameras'
const STORE = 'recordings'
export const SEGMENT_MS = 10 * 60_000

/** Só as trilhas do modo pedido. Áudio sem liberação nunca entra (quem chama já passou pelo portão). */
export function tracksForMode(stream: MediaStream, mode: RecordMode): MediaStreamTrack[] {
  const v = stream.getVideoTracks()
  const a = stream.getAudioTracks()
  return mode === 'video' ? v : mode === 'audio' ? a : [...v, ...a]
}

export function pickMime(mode: RecordMode, isSupported: (m: string) => boolean = (m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)): string {
  const list = mode === 'audio'
    ? ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm']
    : ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/mp4', 'video/webm']
  return list.find((m) => isSupported(m)) ?? ''
}

export const isExpired = (m: Pick<RecordingMeta, 'endedAt'>, retentionDays: number, now = Date.now()) => now - m.endedAt > retentionDays * 86_400_000

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('no_indexeddb')); return }
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      const s = req.result.createObjectStore(STORE, { keyPath: 'id' })
      s.createIndex('userId', 'userId')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db()
  return await new Promise<T>((resolve, reject) => {
    const r = fn(d.transaction(STORE, mode).objectStore(STORE))
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

export async function listRecordings(userId: string): Promise<RecordingMeta[]> {
  const all = await tx<Array<RecordingMeta & { blob?: Blob }>>('readonly', (s) => s.index('userId').getAll(userId)).catch(() => [])
  return all.map(({ blob: _b, ...m }) => m).sort((a, b) => b.startedAt - a.startedAt)
}

export async function getRecordingBlob(id: string): Promise<Blob | null> {
  const r = await tx<(RecordingMeta & { blob?: Blob }) | undefined>('readonly', (s) => s.get(id)).catch(() => undefined)
  return r?.blob ?? null
}

export const deleteRecording = (id: string) => tx('readwrite', (s) => s.delete(id)).catch(() => undefined)

export async function deleteAllRecordings(userId: string): Promise<number> {
  const list = await listRecordings(userId)
  for (const m of list) await deleteRecording(m.id)
  return list.length
}

export async function purgeExpired(userId: string, retentionDays: number): Promise<number> {
  const list = await listRecordings(userId)
  let n = 0
  for (const m of list) if (isExpired(m, retentionDays)) { await deleteRecording(m.id); n++ }
  return n
}

export interface RecordingHandle {
  mode: RecordMode
  startedAt: number
  stop: () => Promise<void>
  /** Último trecho de áudio gravado (para "transcrever a última conversa"). */
  lastBlob: () => Blob | null
}

/** Começa a gravar. Cada trecho de 10 min vira um arquivo; parar salva o trecho atual. */
export function startRecording(opts: {
  userId: string
  stream: MediaStream
  cameraId: string
  cameraName: string
  mode: RecordMode
  onSaved?: (m: RecordingMeta) => void
  onError?: (e: unknown) => void
}): RecordingHandle {
  const tracks = tracksForMode(opts.stream, opts.mode)
  if (!tracks.length) throw new Error(opts.mode === 'video' ? 'no_video' : 'no_audio')
  const mime = pickMime(opts.mode)
  const src = new MediaStream(tracks)
  const startedAt = Date.now()
  let rec: MediaRecorder | null = null
  let chunks: Blob[] = []
  let segStart = startedAt
  let last: Blob | null = null
  let stopping = false
  let timer: ReturnType<typeof setInterval> | null = null

  const save = async (blob: Blob, from: number) => {
    last = blob
    const meta: RecordingMeta = {
      id: crypto.randomUUID(), userId: opts.userId, cameraId: opts.cameraId, cameraName: opts.cameraName,
      mode: opts.mode, mime: blob.type || mime, startedAt: from, endedAt: Date.now(), size: blob.size,
    }
    try {
      await tx('readwrite', (s) => s.put({ ...meta, blob }))
      opts.onSaved?.(meta)
    } catch (e) { opts.onError?.(e) }
  }

  const begin = () => {
    chunks = []
    segStart = Date.now()
    rec = new MediaRecorder(src, mime ? { mimeType: mime } : undefined)
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    rec.onerror = (e) => opts.onError?.(e)
    rec.start(5_000)
  }
  const finish = () => new Promise<void>((resolve) => {
    const r = rec
    if (!r || r.state === 'inactive') { resolve(); return }
    const from = segStart
    r.onstop = () => { void save(new Blob(chunks, { type: mime || chunks[0]?.type || '' }), from).then(resolve) }
    r.stop()
  })

  begin()
  timer = setInterval(() => { if (!stopping) void finish().then(() => { if (!stopping) begin() }) }, SEGMENT_MS)

  return {
    mode: opts.mode,
    startedAt,
    stop: async () => { stopping = true; if (timer) clearInterval(timer); await finish() },
    lastBlob: () => last,
  }
}
