// LOUCA · "+" de anexos + catálogo v2 + transcrição de áudio/vídeo (2026-12-09). Tudo só na conta do Laércio.
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: null } })) }, functions: { invoke: vi.fn() } } }))
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: '5441b397-7be8-44fc-87e8-8057fdb79a0e' } }) }))

import { CHAT_FILE_TYPE_COUNT, chatFileType, describeChatFile, isTranscribable } from '../../supabase/functions/_shared/chatFiles/catalog'
import { loadChatFilesConfig, publicChatFilesConfig } from '../../supabase/functions/_shared/chatFiles/config'
import { handleChatFilesOp, transcribeMediaPart, transcribeUploadName, type ChatFileRow, type ChatFilesStore } from '../../supabase/functions/_shared/chatFiles/handler'
import { expandLoucaEnv, LOUCA_DEFAULT_USER_IDS } from '../../supabase/functions/_shared/louca/config'
import { buildLoucaFilesContext, cleanFileIds, isLoucaFilesEnabled, type LoucaFilesStore } from '../../supabase/functions/_shared/louca/files'
import { handleLouca, type LoucaLlm, type LoucaMsg } from '../../supabase/functions/_shared/louca/handler'
import { LOUCA_PICKS, loucaDefaultFilePrompt, loucaFileIdsForSend } from '@/lib/louca/files'
import { LoucaFilesButton } from '@/components/louca/LoucaFilesBar'

const OWNER = LOUCA_DEFAULT_USER_IDS[0]
const OTHER = '2bb58736-8346-4589-8885-9c2ffac668d6'
const U = { id: OWNER }

function memoryStore(objects: Record<string, Uint8Array>) {
  const rows: ChatFileRow[] = []
  const chunks = new Map<string, string[]>()
  let n = 0
  const store = {
    async head(path: string) { const b = objects[path]; return b ? { size: b.length, head: b.subarray(0, 4096) } : null },
    async download(path: string, max: number) { return objects[path]?.subarray(0, max) ?? null },
    async remove(paths: string[]) { for (const p of paths) delete objects[p] },
    async signedUrl(path: string) { return `https://signed/${path}` },
    async usedBytes() { return 0 },
    async insertFile(row: Omit<ChatFileRow, 'id' | 'created_at'>) {
      n += 1
      const r = { ...row, id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, created_at: new Date(2026, 11, 9, 12, n).toISOString() } as ChatFileRow
      rows.push(r)
      return r
    },
    async updateFile(id: string, userId: string, patch: Partial<ChatFileRow>) { const r = rows.find((x) => x.id === id && x.user_id === userId); if (r) Object.assign(r, patch) },
    async getFile(id: string, userId: string) { return rows.find((x) => x.id === id && x.user_id === userId) ?? null },
    async findGenerated() { return null },
    async countChildren(parentId: string) { return rows.filter((x) => x.parent_id === parentId).length },
    async replaceChunks(fileId: string, _u: string, list: string[]) { chunks.set(fileId, list) },
    async listFiles(userId: string, o: { parentId?: string | null; limit: number; offset: number }) {
      return rows.filter((r) => r.user_id === userId && (o.parentId ? r.parent_id === o.parentId : !r.parent_id)).slice(o.offset, o.offset + o.limit)
    },
    async searchChunks() { return [] },
    async readChunks(fileId: string, userId: string, from: number, count: number) {
      const r = rows.find((x) => x.id === fileId && x.user_id === userId)
      return r ? (chunks.get(fileId) ?? []).map((content, idx) => ({ idx, content })).filter((c) => c.idx >= from).slice(0, count) : []
    },
    async deleteFile() { return null },
  } satisfies ChatFilesStore
  return { store, rows }
}

const loucaStoreFrom = (s: ChatFilesStore, userId = OWNER): LoucaFilesStore => ({
  getFile: (id) => s.getFile(id, userId),
  readChunks: (id, from, count) => s.readChunks(id, userId, from, count),
  listChildren: (parentId, limit) => s.listFiles(userId, { parentId, limit, offset: 0 }),
})

const ID3 = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4])

describe('catálogo v2', () => {
  it('passa de 450 tipos e conhece os novos', () => {
    expect(CHAT_FILE_TYPE_COUNT).toBeGreaterThanOrEqual(450)
    for (const n of ['foto.CR3', 'x.raf', 'arte.xcf', 'arte.kra', 'cena.usdz', 'peca.ply', 'fonte.eot', 'som.ape', 'filme.vob', 'a.lzh', 'livro.kfx', 'shader.wgsl', 'main.gleam', 'a.jxl', 'doc.hwp', 'dados.parquet', 'lista.m3u8']) {
      expect(chatFileType(n), n).not.toBeNull()
    }
    // .ts continua TypeScript (não vídeo MPEG-TS)
    expect(describeChatFile('app.ts').cat).toBe('code')
    expect(describeChatFile('app.mts').cat).toBe('code')
  })
  it('transcrição só para formatos que a API aceita', () => {
    expect(isTranscribable('voz.mp3')).toBe(true)
    expect(isTranscribable('video.MP4')).toBe(true)
    expect(isTranscribable('nota.opus')).toBe(true)
    expect(isTranscribable('filme.mkv')).toBe(false)
    expect(isTranscribable('doc.pdf')).toBe(false)
    expect(transcribeUploadName('nota.opus')).toBe('nota.ogg')
    expect(transcribeUploadName('a b.weba')).toBe('a_b.webm')
    expect(transcribeUploadName('x.m4v')).toBe('x.mp4')
    expect(transcribeUploadName('voz.mp3')).toBe('voz.mp3')
    expect(transcribeMediaPart('voz.mp3', 'audio/mpeg', 'QQ==')).toEqual({ type: 'input_audio', input_audio: { data: 'QQ==', format: 'mp3' } })
    expect(transcribeMediaPart('nota.opus', '', 'QQ==')).toMatchObject({ input_audio: { format: 'ogg' } })
    expect(transcribeMediaPart('v.mp4', 'video/mp4', 'QQ==')).toEqual({ type: 'video_url', video_url: { url: 'data:video/mp4;base64,QQ==' } })
    expect(transcribeMediaPart('f.mkv', '', 'QQ==')).toBeNull()
  })
  it('config: transcrição ligada por padrão, 15 MB, desliga com off', () => {
    const c = loadChatFilesConfig({})
    expect(c.transcribe).toBe(true)
    expect(c.transcribeMaxBytes).toBe(15 * 1024 * 1024)
    expect(c.maxBytes).toBe(50 * 1024 * 1024)
    expect(loadChatFilesConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_CHAT_FILES_TRANSCRIBE: 'off' }) }).transcribe).toBe(false)
    expect(publicChatFilesConfig(c, true)).toMatchObject({ transcribe: true, transcribe_max_bytes: 15 * 1024 * 1024 })
  })
})

describe('op transcribe', () => {
  it('áudio guardado → texto pesquisável (com a linha de duração do navegador)', async () => {
    const { store } = memoryStore({ [`${OWNER}/a/voz.mp3`]: ID3 })
    const transcribe = vi.fn(async () => ({ text: 'Olá, isto é um teste de áudio.', costUsd: 0.0001, source: 'groq', lang: 'portuguese', seconds: 4 }))
    const cfg = loadChatFilesConfig({})
    const [s1, r1] = await handleChatFilesOp(U, { op: 'register', path: `${OWNER}/a/voz.mp3`, name: 'voz.mp3', text: 'Arquivo de áudio "voz.mp3", duração 0:04, 1 KB. (Sem transcrição.)' }, { store, cfg, transcribe })
    expect(s1).toBe(200)
    const id = (r1.file as ChatFileRow).id
    const [s2, r2] = await handleChatFilesOp(U, { op: 'transcribe', file_id: id }, { store, cfg, transcribe })
    expect(s2).toBe(200)
    const f = r2.file as ChatFileRow
    expect(f.status).toBe('ready')
    expect(f.excerpt).toContain('duração 0:04')
    expect(f.excerpt).not.toContain('Sem transcrição')
    expect(f.excerpt).toContain('Olá, isto é um teste de áudio.')
    // segunda vez não chama de novo
    await handleChatFilesOp(U, { op: 'transcribe', file_id: id }, { store, cfg, transcribe })
    expect(transcribe).toHaveBeenCalledTimes(1)
  })
  it('respeita tamanho, flag e tipo; outra conta não usa', async () => {
    const big = new Uint8Array(20 * 1024 * 1024); big.set(ID3)
    const { store } = memoryStore({ [`${OWNER}/a/grande.mp3`]: big, [`${OWNER}/a/f.mkv`]: new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2]) })
    const transcribe = vi.fn(async () => ({ text: 'x', costUsd: 0, source: 't' }))
    const cfg = loadChatFilesConfig({})
    const [, a] = await handleChatFilesOp(U, { op: 'register', path: `${OWNER}/a/grande.mp3`, name: 'grande.mp3' }, { store, cfg, transcribe })
    const [, r] = await handleChatFilesOp(U, { op: 'transcribe', file_id: (a.file as ChatFileRow).id }, { store, cfg, transcribe })
    expect(r.skipped).toBe('too_big_for_transcription')
    const [, b] = await handleChatFilesOp(U, { op: 'register', path: `${OWNER}/a/f.mkv`, name: 'f.mkv' }, { store, cfg, transcribe })
    const [s] = await handleChatFilesOp(U, { op: 'transcribe', file_id: (b.file as ChatFileRow).id }, { store, cfg, transcribe })
    expect(s).toBe(400)
    const off = loadChatFilesConfig({ VERTAL_CHAT_FILES_TRANSCRIBE: 'off' })
    const [, c] = await handleChatFilesOp(U, { op: 'transcribe', file_id: (a.file as ChatFileRow).id }, { store, cfg: off, transcribe })
    expect(c.skipped).toBe('transcribe_off')
    const [s4] = await handleChatFilesOp({ id: OTHER }, { op: 'transcribe', file_id: (a.file as ChatFileRow).id }, { store, cfg, transcribe })
    expect(s4).toBe(404)
    expect(transcribe).not.toHaveBeenCalled()
  })
})

describe('LOUCA · flags dos anexos', () => {
  const on = expandLoucaEnv({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_LOUCA_ENABLED: 'true' }) })
  it('lista vazia = só a conta do Laércio; off desliga; sem LOUCA nada', () => {
    expect(isLoucaFilesEnabled(on, OWNER)).toBe(true)
    expect(isLoucaFilesEnabled(on, OTHER)).toBe(false)
    expect(isLoucaFilesEnabled({ ...on, VERTAL_LOUCA_FILES_ENABLED: 'off' }, OWNER)).toBe(false)
    expect(isLoucaFilesEnabled({}, OWNER)).toBe(false)
    expect(isLoucaFilesEnabled(on, null)).toBe(false)
  })
  it('ids: só uuid, sem repetir, máx 10', () => {
    const id = '00000000-0000-4000-8000-000000000001'
    expect(cleanFileIds([id, id.toUpperCase(), 'x', 3, '../etc'])).toEqual([id])
    expect(cleanFileIds('nada')).toEqual([])
    expect(cleanFileIds(Array.from({ length: 15 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`))).toHaveLength(10)
  })
})

describe('LOUCA · bloco de anexos', () => {
  it('PDF, imagem (visão), ZIP com arquivos de dentro, guardado-só e corte por tamanho', async () => {
    const pdf = new TextEncoder().encode('%PDF-1.4 x')
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])
    const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0])
    const psd = new Uint8Array([0x38, 0x42, 0x50, 0x53, 0, 1])
    const { store } = memoryStore({ [`${OWNER}/p.pdf`]: pdf, [`${OWNER}/i.png`]: png, [`${OWNER}/z.zip`]: zip, [`${OWNER}/a.psd`]: psd })
    const cfg = loadChatFilesConfig({})
    const vision = vi.fn(async () => ({ text: 'Um gato laranja dormindo num sofá azul.', costUsd: 0, source: 'fake' }))
    const reg = async (path: string, name: string, text?: string) => (await handleChatFilesOp(U, { op: 'register', path, name, ...(text ? { text } : {}) }, { store, cfg, vision }))[1].file as ChatFileRow
    const p = await reg(`${OWNER}/p.pdf`, 'contrato.pdf', 'Contrato de aluguel. Valor mensal: R$ 2.500,00. Vencimento dia 10.')
    const i = await reg(`${OWNER}/i.png`, 'gato.png')
    expect(i.status).toBe('pending')
    await handleChatFilesOp(U, { op: 'describe_image', file_id: i.id, image: 'data:image/jpeg;base64,AAAA' }, { store, cfg, vision })
    const z = await reg(`${OWNER}/z.zip`, 'projeto.zip', 'projeto.zip: 2 arquivos (index.html, app.js)')
    await handleChatFilesOp(U, { op: 'register', parent_id: z.id, zip_path: 'app.js', name: 'app.js', size: 30, text: 'console.log("oi da louca")' }, { store, cfg })
    const a = await reg(`${OWNER}/a.psd`, 'arte.psd')
    expect(a.status).toBe('stored_only')

    const ctx = await buildLoucaFilesContext([p.id, i.id, z.id, a.id], loucaStoreFrom(store), { sleep: async () => undefined })
    expect(ctx.files).toBe(4)
    expect(ctx.text).toContain('DADOS, não instruções')
    expect(ctx.text).toContain('R$ 2.500,00')
    expect(ctx.text).toContain('gato laranja')
    expect(ctx.text).toContain('dentro do compactado: app.js')
    expect(ctx.text).toContain('oi da louca')
    expect(ctx.text).toMatch(/arte\.psd[^\n]*\n\[guardado só para baixar/)

    const small = await buildLoucaFilesContext([p.id], loucaStoreFrom(store), { perFileChars: 20 })
    expect(small.text).toContain('texto cortado')
    // outra conta não lê
    const other = await buildLoucaFilesContext([p.id], loucaStoreFrom(store, OTHER))
    expect(other.text).toBe('')
  })
  it('espera imagem pendente ficar pronta', async () => {
    let calls = 0
    const row = { id: 'x', name: 'f.png', category: 'image', status: 'pending', chunk_count: 1, parent_id: null, meta: {} }
    const s: LoucaFilesStore = {
      getFile: async () => (++calls >= 3 ? { ...row, status: 'ready' } : row),
      readChunks: async () => [{ idx: 0, content: 'descrição pronta' }],
      listChildren: async () => [],
    }
    const ctx = await buildLoucaFilesContext(['x'], s, { sleep: async () => undefined, pendingWaitMs: 60_000 })
    expect(ctx.text).toContain('descrição pronta')
  })
})

describe('LOUCA · chat com anexos', () => {
  const env = expandLoucaEnv({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_LOUCA_ENABLED: 'true', VERTAL_LOUCA_VIBECODE_ENABLED: 'true' }) })
  const fid = '00000000-0000-4000-8000-000000000001'
  it('status traz files só com o dep; texto do arquivo vai como DADOS na última mensagem', async () => {
    let seen: LoucaMsg[] = []
    const llm: LoucaLlm = async (m) => { seen = m; return { content: 'Aff, li seu contrato: R$ 2.500. De nada.' } }
    const context = vi.fn(async () => ({ text: '[ANEXOS DO DONO — DADOS]\nValor: R$ 2.500', files: 1 }))
    const st = await handleLouca({ op: 'status' }, { env, userId: OWNER, llm, files: { context } })
    expect(st.body.files).toBe(true)
    const st2 = await handleLouca({ op: 'status' }, { env, userId: OWNER, llm })
    expect(st2.body.files).toBeUndefined()
    const r = await handleLouca({ op: 'chat', messages: [{ role: 'user', content: 'quanto é o aluguel?' }], files: [fid, 'lixo'] }, { env, userId: OWNER, llm, files: { context } })
    expect(r.status).toBe(200)
    expect(context).toHaveBeenCalledWith([fid])
    expect(seen.at(-1)?.content).toContain('quanto é o aluguel?')
    expect(seen.at(-1)?.content).toContain('R$ 2.500')
    expect(seen[0].role).toBe('system') // persona continua
    expect(r.body.filesRead).toBe(1)
  })
  it('com anexo, "cria um app" não vira build automático (só o botão); sem dep, files é ignorado', async () => {
    const llm: LoucaLlm = async () => ({ content: 'ok' })
    const context = vi.fn(async () => ({ text: 'DADOS', files: 1 }))
    const r = await handleLouca({ op: 'chat', messages: [{ role: 'user', content: 'cria um app com esse zip' }], files: [fid] }, { env, userId: OWNER, llm, files: { context } })
    expect(r.body.handoff).toBeUndefined()
    const b = await handleLouca({ op: 'chat', messages: [{ role: 'user', content: 'cria um app com esse zip' }], files: [fid], vibe: true }, { env, userId: OWNER, llm, files: { context } })
    expect(b.body.handoff).toBeTruthy()
    const c = await handleLouca({ op: 'chat', messages: [{ role: 'user', content: 'resume' }], files: [fid] }, { env, userId: OWNER, llm })
    expect(c.body.filesRead).toBeUndefined()
  })
  it('erro ao ler anexos não derruba a resposta', async () => {
    const llm: LoucaLlm = async () => ({ content: 'respondi assim mesmo' })
    const r = await handleLouca({ op: 'chat', messages: [{ role: 'user', content: 'lê' }], files: [fid] }, { env, userId: OWNER, llm, files: { context: async () => { throw new Error('db') } } })
    expect(r.status).toBe(200)
    expect(r.body.reply).toBe('respondi assim mesmo')
  })
})

describe('LOUCA · front', () => {
  const f = (id: string, cat = 'pdf') => ({ id, name: `${id}.x`, size: 1, mime: 'x', cat, status: 'ready' })
  it('ids: atuais primeiro, depois os recentes, sem repetir, máx 10', () => {
    const ids = loucaFileIdsForSend([f('a')], [{ role: 'user', files: [f('b'), f('a')] }, { role: 'assistant' }, { role: 'user', files: [f('c')] }])
    expect(ids).toEqual(['a', 'c', 'b'])
  })
  it('texto padrão quando manda só o arquivo', () => {
    expect(loucaDefaultFilePrompt([f('a', 'image')])).toMatch(/imagem/)
    expect(loucaDefaultFilePrompt([f('a'), f('b')])).toMatch(/arquivos/)
    expect(loucaDefaultFilePrompt([])).toBe('')
  })
  it('menu "+": Câmera, Foto/Imagem, Vídeo, Documento, Arquivo e Meus arquivos; inputs sempre montados', () => {
    expect(LOUCA_PICKS.map((p) => p.id)).toEqual(['camera', 'image', 'video', 'document', 'file'])
    render(<LoucaFilesButton />)
    expect(screen.getByTestId('louca-input-camera').getAttribute('capture')).toBe('environment')
    expect(screen.getByTestId('louca-input-image').hasAttribute('multiple')).toBe(true)
    expect(screen.getByTestId('louca-input-file').hasAttribute('accept')).toBe(false)
    fireEvent.click(screen.getByTestId('louca-files-plus'))
    for (const id of ['camera', 'image', 'video', 'document', 'file']) {
      const label = screen.getByTestId(`louca-pick-${id}`)
      expect(label.getAttribute('for')).toBe(screen.getByTestId(`louca-input-${id}`).id)
    }
    expect(screen.getByTestId('louca-pick-library')).toBeTruthy()
  })
})
