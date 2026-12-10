// LOUCA · anexos do "+" (2026-12-09). Instância própria do compositor do Vertal Chat · Arquivos: mesmo envio,
// leitura, visão, transcrição e segurança; os arquivos caem no mesmo "Meus arquivos" da conta.
// Aparece só com o servidor liberando (status.files: VERTAL_LOUCA_FILES_* + VERTAL_CHAT_FILES_*; padrão só a conta
// do Laércio). Nada é cobrado.
import { useEffect, useState } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { createAttachmentStore } from '@/lib/chatFiles/composerStore'
import { loadChatFilesConfig } from '@/lib/chatFiles/client'
import type { ChatFileRef } from '../../../supabase/functions/_shared/chatFiles/prompt'

export const loucaFilesStore = createAttachmentStore({
  meta: { origin: 'louca' },
  // Imagem "Pronto" assim que guardada; o envio espera a descrição da Vertal Visão (até 30 s).
  backgroundVision: true,
  awaitVisionOnSend: true,
})

/** A conta pode usar o "+" da LOUCA? (o servidor marcou `files` E os arquivos do chat estão liberados). */
export function useLoucaFilesOn(statusFiles: boolean | undefined): boolean {
  const { user } = useAuth()
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!statusFiles || !user?.id) { setOn(false); return }
    let alive = true
    void loadChatFilesConfig(user.id).then((c) => alive && setOn(!!c.enabled)).catch(() => alive && setOn(false))
    return () => { alive = false }
  }, [statusFiles, user?.id])
  return on
}

/** Menu do "+": o que cada opção abre no aparelho. */
export const LOUCA_PICKS = [
  { id: 'camera', label: 'Câmera', hint: 'Tirar uma foto agora', accept: 'image/*', capture: 'environment', multiple: false },
  { id: 'image', label: 'Foto / Imagem', hint: 'Da galeria: JPG, PNG, WEBP, HEIC…', accept: 'image/*', multiple: true },
  { id: 'video', label: 'Vídeo', hint: 'MP4, MOV, WEBM… (ela lê o áudio)', accept: 'video/*', multiple: true },
  {
    id: 'document', label: 'Documento', hint: 'PDF, Word, Excel, PowerPoint, TXT…', multiple: true,
    accept: '.pdf,.doc,.docx,.odt,.rtf,.txt,.md,.xls,.xlsx,.ods,.csv,.tsv,.ppt,.pptx,.odp,.epub,.json,.xml,.html,.htm,application/pdf,text/*',
  },
  { id: 'file', label: 'Arquivo', hint: 'Qualquer tipo: ZIP, código, áudio, +450 tipos', accept: undefined, multiple: true },
] as const

/**
 * Ids que vão ao servidor: os anexos desta mensagem primeiro, depois os de mensagens recentes do dono
 * (para perguntas de continuação sobre o mesmo arquivo). No máximo 10.
 */
export function loucaFileIdsForSend(current: ChatFileRef[], recent: Array<{ role: string; files?: ChatFileRef[] }>, max = 10): string[] {
  const out: string[] = []
  const push = (id: string) => { if (!out.includes(id) && out.length < max) out.push(id) }
  current.forEach((f) => push(f.id))
  const users = recent.filter((m) => m.role === 'user' && m.files?.length).slice(-3).reverse()
  for (const m of users) m.files!.forEach((f) => push(f.id))
  return out
}

/** Texto padrão quando o dono manda só o arquivo. */
export function loucaDefaultFilePrompt(files: ChatFileRef[]): string {
  if (!files.length) return ''
  if (files.every((f) => f.cat === 'image')) return files.length > 1 ? 'Olha essas imagens e me diz o que você vê.' : 'Olha essa imagem e me diz o que você vê.'
  return files.length > 1 ? 'Lê esses arquivos e me diz o que tem neles.' : 'Lê esse arquivo e me diz o que tem nele.'
}
