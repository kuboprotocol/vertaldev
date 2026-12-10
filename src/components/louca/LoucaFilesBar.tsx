// LOUCA · botão "+" e faixa de anexos (2026-12-09). Mesmo padrão do Vibe Code (VibeFilesBar): cada opção do menu é
// um <label htmlFor> de um input sempre montado (abre o seletor do Android/WebView sem click() programático), a página
// não recarrega com o seletor aberto ou com anexo na faixa (pickerGuard), e os arquivos vão para o Vertal Chat ·
// Arquivos (mesmo "Meus arquivos"). Câmera usa capture="environment" (no WebView do APK depende do onShowFileChooser).
import { Suspense, useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent } from 'react'
import { lazy } from '@/lib/lazyWithRetry'
import { Camera, File as FileIcon, FileText, FolderOpen, Image as ImageIcon, Loader2, Plus, ShieldAlert, Video, X } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/hooks/useAuth'
import { cn } from '@/lib/utils'
import { secondaryButton } from '@/components/site'
import { ChatFileIcon } from '@/components/vertal-chat/files/ChatFileIcon'
import { closeChatFile, openChatFile, useFilesUi } from '@/components/vertal-chat/files/events'
import type { ChatFileRecord } from '@/lib/chatFiles/client'
import type { Attachment } from '@/lib/chatFiles/composerStore'
import { filesText, formatBytes } from '@/lib/chatFiles/i18n'
import { holdPageForPicker, normalizePickedFile, releasePickerHold, sniffPickedFile, syncAttachmentsBusy } from '@/lib/chatFiles/pickerGuard'
import { LOUCA_PICKS, loucaFilesStore } from '@/lib/louca/files'

const ChatFileViewer = lazy(() => import('@/components/vertal-chat/files/ChatFileViewer').then((m) => ({ default: m.ChatFileViewer })))
const ChatFilesLibrary = lazy(() => import('@/components/vertal-chat/files/ChatFilesLibrary').then((m) => ({ default: m.ChatFilesLibrary })))

const SLOT = 'louca'
const ICONS = { camera: Camera, image: ImageIcon, video: Video, document: FileText, file: FileIcon } as const

function stateLabel(a: Attachment): string {
  const t = filesText()
  switch (a.state) {
    case 'uploading': return t.uploading
    case 'reading': return a.cat === 'audio' || a.cat === 'video' ? 'Transcrevendo…' : t.reading
    case 'ready': return t.ready
    case 'stored_only': return t.storedOnly
    case 'blocked': return t.blocked
    default: return t.failed
  }
}

function Chip({ a, disabled }: { a: Attachment; disabled?: boolean }) {
  const t = filesText()
  const busy = a.state === 'uploading' || a.state === 'reading'
  const bad = a.state === 'failed' || a.state === 'blocked'
  return (
    <li className={cn('relative flex max-w-[14rem] shrink-0 items-center gap-2 rounded-lg border bg-muted/40 py-1 pl-1 pr-6 text-[11px]', bad ? 'border-destructive/50' : 'border-border/60')}
      title={a.error ?? `${a.name} · ${stateLabel(a)}`} data-testid="louca-file-chip" data-state={a.state}>
      <button type="button" disabled={!a.record} onClick={() => a.record && openChatFile(a.record.id)} className="flex min-w-0 items-center gap-2 text-left disabled:cursor-default" aria-label={`${t.open}: ${a.name}`}>
        {a.localUrl
          ? <img src={a.localUrl} alt="" className="h-8 w-8 shrink-0 rounded-md object-cover" />
          : <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-background"><ChatFileIcon cat={a.cat} className="h-4 w-4" /></span>}
        <span className="min-w-0">
          <span className="block truncate font-medium">{a.name}</span>
          <span className={cn('flex items-center gap-1 truncate', bad ? 'text-destructive' : 'text-muted-foreground')}>
            {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}
            {a.state === 'blocked' && <ShieldAlert className="h-3 w-3" aria-hidden />}
            {stateLabel(a)} · {formatBytes(a.size)}
          </span>
        </span>
      </button>
      <button type="button" disabled={disabled} onClick={() => loucaFilesStore.remove(a.key)} aria-label={`${t.remove}: ${a.name}`}
        className="absolute right-0.5 top-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground">
        <X className="h-3 w-3" />
      </button>
    </li>
  )
}

/** Faixa de anexos (acima do campo). */
export function LoucaFilesChips({ disabled }: { disabled?: boolean }) {
  const items = loucaFilesStore.useItems()
  if (!items.length) return null
  return (
    <ul className="mb-2 flex gap-2 overflow-x-auto pb-0.5" aria-label="Anexos" data-testid="louca-files-chips">
      {items.map((a) => <Chip key={a.key} a={a} disabled={disabled} />)}
    </ul>
  )
}

/** Botão "+" ao lado do campo: Câmera · Foto/Imagem · Vídeo · Documento · Arquivo · Meus arquivos. */
export function LoucaFilesButton({ disabled }: { disabled?: boolean }) {
  const { user } = useAuth()
  const ui = useFilesUi()
  const uid = useId().replace(/[^A-Za-z0-9_-]/g, '')
  const ids = useMemo(() => Object.fromEntries(LOUCA_PICKS.map((p) => [p.id, `louca-pick-${p.id}-${uid}`])) as Record<(typeof LOUCA_PICKS)[number]['id'], string>, [uid])
  const menuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const items = loucaFilesStore.useItems()
  const picked = useMemo(() => new Set(items.map((a) => a.record?.id).filter((x): x is string => !!x)), [items])

  // Anexo na faixa: a versão nova do site espera o envio (não recarrega a página no meio).
  useEffect(() => {
    const sync = () => syncAttachmentsBusy(loucaFilesStore.get().length, undefined, SLOT)
    sync()
    const off = loucaFilesStore.subscribe(sync)
    return () => { off(); syncAttachmentsBusy(0, 0, SLOT) }
  }, [])

  // Seletor cancelado (Chrome 113+ dispara "cancel"): solta a trava da página.
  useEffect(() => {
    const els = Object.values(ids).map((id) => document.getElementById(id)).filter((el): el is HTMLElement => !!el)
    const cancel = () => releasePickerHold()
    els.forEach((el) => el.addEventListener('cancel', cancel))
    return () => els.forEach((el) => el.removeEventListener('cancel', cancel))
  }, [ids])

  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false) }
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', esc) }
  }, [open])

  const take = async (files: File[]) => {
    if (!user?.id || !files.length) return
    // Foto do celular sem extensão/tipo: os primeiros bytes dizem o que é (mesma correção do Vertal Chat, PR #527).
    const list = await Promise.all(files.map((f) => sniffPickedFile(f).catch(() => normalizePickedFile(f))))
    const errors = loucaFilesStore.add(user.id, list, null)
    errors.forEach((e) => toast.error(e))
  }

  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files ?? [])
    e.target.value = ''
    void take(list).finally(releasePickerHold)
  }

  const afterPick = () => { holdPageForPicker(); window.setTimeout(() => setOpen(false), 0) }
  const keyOpen = (id: string) => (e: KeyboardEvent<HTMLLabelElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    ;(document.getElementById(id) as HTMLInputElement | null)?.click()
    afterPick()
  }
  const onPickLibrary = (f: ChatFileRecord) => {
    if (picked.has(f.id)) return
    if (!loucaFilesStore.addRecord(f)) toast.error('Limite de anexos por mensagem.')
  }

  const itemClass = 'flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-secondary focus:bg-secondary focus:outline-none'
  return (
    <div ref={menuRef} className="relative shrink-0" data-testid="louca-files">
      {/* Inputs sempre montados, só visualmente escondidos (nunca display:none). */}
      {LOUCA_PICKS.map((p) => (
        <input key={p.id} id={ids[p.id]} type="file" tabIndex={-1} className="sr-only" aria-label={p.label} data-testid={`louca-input-${p.id}`}
          multiple={p.multiple} {...(p.accept ? { accept: p.accept } : {})} {...('capture' in p ? { capture: p.capture } : {})} onChange={onChange} />
      ))}
      <button type="button" disabled={disabled} aria-label="Anexar" title="Anexar arquivos" aria-haspopup="menu" aria-expanded={open}
        data-testid="louca-files-plus" onClick={() => setOpen((v) => !v)} className={cn(secondaryButton, 'h-[52px] px-3', open && 'text-primary')}>
        <Plus className="h-4 w-4" />
      </button>
      {open && (
        <div role="menu" aria-label="Anexar" data-testid="louca-files-menu"
          className="absolute bottom-full left-0 z-50 mb-2 w-72 max-w-[calc(100vw-2rem)] rounded-md border bg-popover p-1.5 text-popover-foreground shadow-md">
          {LOUCA_PICKS.map((p) => {
            const Icon = ICONS[p.id]
            return (
              <label key={p.id} htmlFor={ids[p.id]} role="menuitem" tabIndex={0} className={itemClass} onClick={afterPick} onKeyDown={keyOpen(ids[p.id])} data-testid={`louca-pick-${p.id}`}>
                <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                <span><span className="block font-medium">{p.label}</span><span className="block text-xs text-muted-foreground">{p.hint}</span></span>
              </label>
            )
          })}
          <button type="button" role="menuitem" data-testid="louca-pick-library" className={cn(itemClass, 'items-center')}
            onClick={() => { setLibraryOpen(true); setOpen(false) }}>
            <FolderOpen className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /> Meus arquivos
          </button>
        </div>
      )}
      <Suspense fallback={null}>
        {libraryOpen && <ChatFilesLibrary onClose={() => setLibraryOpen(false)} onPick={onPickLibrary} picked={picked} />}
        {ui.openFileId && <ChatFileViewer fileId={ui.openFileId} onClose={closeChatFile} />}
      </Suspense>
    </div>
  )
}

/** Soltar arquivos em cima da conversa (computador). */
export function useLoucaDrop(enabled: boolean) {
  const { user } = useAuth()
  const [dragging, setDragging] = useState(false)
  const has = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')
  return {
    dragging,
    props: enabled ? {
      onDragOver: (e: DragEvent<HTMLElement>) => { if (has(e)) { e.preventDefault(); setDragging(true) } },
      onDragLeave: () => setDragging(false),
      onDrop: (e: DragEvent<HTMLElement>) => {
        if (!has(e)) return
        e.preventDefault(); setDragging(false)
        if (!user?.id) return
        const errs = loucaFilesStore.add(user.id, Array.from(e.dataTransfer.files ?? []).map(normalizePickedFile), null)
        errs.forEach((m) => toast.error(m))
      },
    } : {},
  }
}
