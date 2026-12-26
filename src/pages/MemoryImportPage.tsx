// Vertal Dev · Configurações → Memória ("Importar memória" / "Import memory").
// 1) copiar o texto pronto, 2) colar a resposta do outro chat, 3) ver/editar/apagar o que ficou, 4) "Copiar minha memória".
// Linguagem simples, sem nome de modelo (só os nomes dos chats nas instruções). Nada aqui cobra créditos.
import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, Loader2, Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import AppShell, { AppTopBar, PanelHeader } from '@/components/site/AppShell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  MEMORY_SECTIONS,
  MemoryImportError,
  SOURCE_CHATS,
  cleanEdited,
  emptySections,
  memoryImportDelete,
  memoryImportExport,
  memoryImportSave,
  memoryImportStatus,
  memoryImportUpdate,
  type ImportedMemoryView,
  type MemorySections,
  type MemoryImportStatus,
} from '@/lib/memoryImport/client'
import { MEMORY_UI, OTHER_SOURCE, fill, formatMemoryDate, sourceLabel, useMemoryUiLang } from '@/lib/memoryImport/i18n'

const card = 'rounded-2xl border border-white/[0.06] bg-card/50 p-6 sm:p-8'

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export default function MemoryImportPage() {
  const { lang, ready: langReady } = useMemoryUiLang()
  const t = MEMORY_UI[lang]
  const [status, setStatus] = useState<MemoryImportStatus | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'disabled' | 'error'>('loading')
  const [pasted, setPasted] = useState('')
  const [source, setSource] = useState<string | null>(null)
  const [busy, setBusy] = useState<null | 'import' | 'save' | 'delete' | 'export'>(null)
  const [copiedPrompt, setCopiedPrompt] = useState(false)
  const [notes, setNotes] = useState<string[]>([])
  const [edit, setEdit] = useState<MemorySections>(emptySections())
  const [dirty, setDirty] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const applyMemory = useCallback((m: ImportedMemoryView | null) => {
    setEdit(m ? { ...emptySections(), ...m.sections } : emptySections())
    setDirty(false)
  }, [])

  const load = useCallback(async () => {
    setState('loading')
    try {
      const s = await memoryImportStatus(lang)
      setStatus(s)
      applyMemory(s.memory)
      setState('ready')
    } catch (e) {
      setState(e instanceof MemoryImportError && e.status === 404 ? 'disabled' : 'error')
    }
  }, [lang, applyMemory])

  useEffect(() => {
    if (langReady) void load()
  }, [load, langReady])

  const errorText = (e: unknown) => {
    if (e instanceof MemoryImportError) {
      if (e.code === 'nothing_found' || e.code === 'empty_memory') return t.nothingFound
      if (e.code === 'text_too_long') return t.tooLong
      if (e.status === 404) return t.notEnabled
    }
    return t.error
  }

  const onCopyPrompt = async () => {
    if (!status) return
    if (await copyText(status.prompt)) {
      setCopiedPrompt(true)
      setTimeout(() => setCopiedPrompt(false), 2000)
    }
  }

  const onImport = async () => {
    if (!pasted.trim() || busy) return
    setBusy('import')
    setNotes([])
    try {
      const r = await memoryImportSave(pasted, source, lang)
      const n: string[] = [fill(t.doneItems, { n: r.memory.items })]
      if (r.neutralized) n.push(fill(t.ignoredLines, { n: r.neutralized }))
      if (r.redacted) n.push(fill(t.removedBits, { n: r.redacted }))
      if (r.dropped) n.push(fill(t.droppedItems, { n: r.dropped }))
      setNotes(n)
      setPasted('')
      setStatus((s) => (s ? { ...s, memory: r.memory } : s))
      applyMemory(r.memory)
      toast.success(n[0])
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  const onSave = async () => {
    if (busy) return
    setBusy('save')
    try {
      const r = await memoryImportUpdate(cleanEdited(edit, status?.limits.perSection ?? 15))
      setStatus((s) => (s ? { ...s, memory: r.memory } : s))
      applyMemory(r.memory)
      toast.success(t.saved)
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  const onDelete = async () => {
    setConfirmDelete(false)
    setBusy('delete')
    try {
      await memoryImportDelete()
      setStatus((s) => (s ? { ...s, memory: null } : s))
      applyMemory(null)
      setNotes([])
      toast.success(t.deleted)
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  const onExport = async () => {
    if (busy) return
    setBusy('export')
    try {
      const r = await memoryImportExport(lang)
      if (r.empty) {
        toast(t.nothingToCopy)
        return
      }
      if (await copyText(r.text)) toast.success(t.copyMemoryDone)
      else toast.error(t.error)
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  const setItem = (s: (typeof MEMORY_SECTIONS)[number], i: number, v: string) => {
    setEdit((prev) => ({ ...prev, [s]: prev[s].map((x, j) => (j === i ? v : x)) }))
    setDirty(true)
  }
  const removeItem = (s: (typeof MEMORY_SECTIONS)[number], i: number) => {
    setEdit((prev) => ({ ...prev, [s]: prev[s].filter((_x, j) => j !== i) }))
    setDirty(true)
  }
  const addItem = (s: (typeof MEMORY_SECTIONS)[number]) => {
    setEdit((prev) => ({ ...prev, [s]: [...prev[s], ''] }))
    setDirty(true)
  }

  const memory = status?.memory ?? null
  const maxPaste = status?.limits.maxPasteChars ?? 20000
  const itemChars = status?.limits.itemChars ?? 500
  const perSection = status?.limits.perSection ?? 15

  return (
    <AppShell width="narrow" topBar={<AppTopBar back={{ to: '/profile', label: langReady ? t.back : '' }} />}>
      {/* Só pinta texto depois de saber o idioma do app (senão a 1ª visita abria em inglês com navegador em inglês) */}
      {langReady && <PanelHeader title={t.title} description={t.intro} />}

      {state === 'loading' && (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-primary" aria-label="…" />
        </div>
      )}

      {state === 'disabled' && <p className={`${card} text-muted-foreground`}>{t.notEnabled}</p>}

      {state === 'error' && (
        <div className={`${card} space-y-4`}>
          <p className="text-muted-foreground">{t.error}</p>
          <Button variant="outline" onClick={() => void load()}>
            OK
          </Button>
        </div>
      )}

      {state === 'ready' && status && (
        <div className="space-y-6">
          <section className={`${card} space-y-4`} aria-labelledby="mi-step1">
            <div>
              <h2 id="mi-step1" className="text-lg font-medium">{t.step1}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t.step1Help}</p>
            </div>
            <Textarea readOnly value={status.prompt} rows={8} className="font-mono text-xs leading-relaxed" aria-label={t.step1} onFocus={(e) => e.currentTarget.select()} />
            <Button onClick={() => void onCopyPrompt()} className="gap-2">
              {copiedPrompt ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
              {copiedPrompt ? t.copied : t.copyPrompt}
            </Button>
          </section>

          <section className={`${card} space-y-4`} aria-labelledby="mi-step2">
            <div>
              <h2 id="mi-step2" className="text-lg font-medium">{t.step2}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t.step2Help}</p>
            </div>
            <Textarea value={pasted} onChange={(e) => setPasted(e.target.value.slice(0, maxPaste))} rows={10} placeholder={t.pastePlaceholder} aria-label={t.step2} />
            <div>
              <p className="mb-2 text-sm text-muted-foreground">{t.from}</p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t.from}>
                {[...SOURCE_CHATS, OTHER_SOURCE].map((name) => (
                  <button
                    key={name}
                    type="button"
                    role="radio"
                    aria-checked={source === name}
                    onClick={() => setSource((cur) => (cur === name ? null : name))}
                    className={`rounded-full border px-3 py-1 text-sm transition-colors ${source === name ? 'border-primary bg-primary/10 text-foreground' : 'border-white/10 text-muted-foreground hover:text-foreground'}`}
                  >
                    {name === OTHER_SOURCE ? t.otherChat : name}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1 text-sm text-muted-foreground">
              <p>{t.privacyLine}</p>
              {status.library_sync && <p>{t.libraryLine}</p>}
              {memory && <p>{t.replaceNote}</p>}
            </div>
            <Button onClick={() => void onImport()} disabled={!pasted.trim() || busy !== null} className="gap-2">
              {busy === 'import' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {busy === 'import' ? t.importing : t.importBtn}
            </Button>
            {notes.length > 0 && (
              <ul className="space-y-1 text-sm" aria-live="polite">
                {notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
          </section>

          {memory && (
            <section className={`${card} space-y-6`} aria-labelledby="mi-saved">
              <div>
                <h2 id="mi-saved" className="text-lg font-medium">{t.savedTitle}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{t.savedHelp}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {sourceLabel(memory.source, t) ? `${fill(t.importedFrom, { source: sourceLabel(memory.source, t) as string })} · ` : ''}
                  {fill(t.updatedOn, { date: formatMemoryDate(memory.updated_at, lang) })}
                </p>
              </div>
              {MEMORY_SECTIONS.map((s) => (
                <div key={s} className="space-y-2">
                  <h3 className="text-sm font-medium">{t.sections[s]}</h3>
                  {edit[s].map((item, i) => (
                    <div key={`${s}-${i}`} className="flex items-center gap-2">
                      <Input value={item} maxLength={itemChars} onChange={(e) => setItem(s, i, e.target.value)} aria-label={`${t.sections[s]} ${i + 1}`} />
                      <Button variant="ghost" size="icon" onClick={() => removeItem(s, i)} aria-label={t.removeItem}>
                        <X className="h-4 w-4" aria-hidden />
                      </Button>
                    </div>
                  ))}
                  {edit[s].length < perSection && (
                    <Button variant="ghost" size="sm" className="gap-1 text-muted-foreground" onClick={() => addItem(s)}>
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                      {t.add}
                    </Button>
                  )}
                </div>
              ))}
              <div className="flex flex-wrap gap-3 pt-2">
                <Button onClick={() => void onSave()} disabled={!dirty || busy !== null} className="gap-2">
                  {busy === 'save' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                  {busy === 'save' ? t.saving : t.saveChanges}
                </Button>
                <Button variant="outline" onClick={() => setConfirmDelete(true)} disabled={busy !== null} className="gap-2 text-destructive">
                  {busy === 'delete' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Trash2 className="h-4 w-4" aria-hidden />}
                  {t.deleteBtn}
                </Button>
              </div>
            </section>
          )}

          <section className={`${card} space-y-4`} aria-labelledby="mi-take">
            <div>
              <h2 id="mi-take" className="text-lg font-medium">{t.takeTitle}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t.takeHelp}</p>
            </div>
            <Button variant="outline" onClick={() => void onExport()} disabled={busy !== null} className="gap-2">
              {busy === 'export' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
              {t.copyMemory}
            </Button>
          </section>
        </div>
      )}

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.deleteConfirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>{t.deleteConfirmText}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void onDelete()}>{t.deleteConfirm}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  )
}
