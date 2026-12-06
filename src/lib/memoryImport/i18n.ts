// Vertal Dev · Importar memória — textos da tela em pt-BR, en e es.
// Idioma: a mesma ordem do resto do app (Ajustes → Idioma → idioma do último pedido no chat → navegador → perfil → pt-BR),
// pela função que o Clonador de voz já usa. Outros idiomas caem no inglês.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { voiceUiLangCode } from '@/lib/voiceClone/i18n'
import { getSchedulerLangSnapshot, subscribeSchedulerLang, syncSchedulerLang } from '@/lib/chatScheduler/client'
import type { MemorySection } from './client'

export type MemoryUiLang = 'pt' | 'en' | 'es'

export function memoryUiLang(code?: string | null): MemoryUiLang {
  const c = String(code ?? '').toLowerCase()
  if (c.startsWith('pt')) return 'pt'
  if (c.startsWith('es')) return 'es'
  return c ? 'en' : 'pt'
}

/** Idioma do app pela ordem padrão. Nunca lança. */
export function currentMemoryUiLang(): MemoryUiLang {
  try {
    return memoryUiLang(voiceUiLangCode())
  } catch {
    return 'pt'
  }
}

/**
 * Idioma da tela que acompanha o app: na primeira visita (sem Ajustes → Idioma guardado neste aparelho) espera
 * a leitura de Ajustes/perfil (no máximo LANG_WAIT_MS) antes de pintar, para não abrir em inglês só porque o
 * navegador está em inglês; depois repinta se o idioma do app mudar.
 */
export const LANG_WAIT_MS = 1500

export function useMemoryUiLang(): { lang: MemoryUiLang; ready: boolean } {
  const st = useSyncExternalStore(subscribeSchedulerLang, getSchedulerLangSnapshot, getSchedulerLangSnapshot)
  const [ready, setReady] = useState(() => !!getSchedulerLangSnapshot().setting)
  useEffect(() => {
    let alive = true
    const done = () => { if (alive) setReady(true) }
    const timer = setTimeout(done, LANG_WAIT_MS)
    void syncSchedulerLang().finally(() => { clearTimeout(timer); done() })
    return () => { alive = false; clearTimeout(timer) }
  }, [])
  // st muda quando Ajustes/perfil chegam ou mudam: recalcula pela ordem do app
  const lang = useMemo(() => currentMemoryUiLang(), [st])
  return { lang, ready }
}

/** Valor guardado quando a pessoa escolhe "Outro" (sem idioma); a tela mostra no idioma dela. */
export const OTHER_SOURCE = 'other'

/** "Importada de …": nome do chat como veio; "Outro/Other/Otro" (qualquer idioma) vira o rótulo do idioma da tela. */
export function sourceLabel(source: string | null | undefined, t: Pick<MemoryUiText, 'otherChat'>): string | null {
  const s = String(source ?? '').trim()
  if (!s) return null
  if (/^(?:other|others|outro|outros|otro|otros|autre|andere|altro)$/i.test(s)) return t.otherChat
  return s
}

export interface MemoryUiText {
  back: string
  title: string
  intro: string
  step1: string
  step1Help: string
  copyPrompt: string
  copied: string
  step2: string
  step2Help: string
  pastePlaceholder: string
  from: string
  otherChat: string
  importBtn: string
  importing: string
  privacyLine: string
  libraryLine: string
  doneItems: string
  ignoredLines: string
  removedBits: string
  droppedItems: string
  nothingFound: string
  tooLong: string
  error: string
  notEnabled: string
  savedTitle: string
  savedHelp: string
  importedFrom: string
  updatedOn: string
  add: string
  removeItem: string
  saveChanges: string
  saving: string
  saved: string
  deleteBtn: string
  deleteConfirmTitle: string
  deleteConfirmText: string
  deleteConfirm: string
  cancel: string
  deleted: string
  takeTitle: string
  takeHelp: string
  copyMemory: string
  copyMemoryDone: string
  nothingToCopy: string
  replaceNote: string
  sections: Record<MemorySection, string>
  settingsLinkTitle: string
  settingsLinkText: string
}

export const MEMORY_UI: Record<MemoryUiLang, MemoryUiText> = {
  pt: {
    back: 'Perfil',
    title: 'Memória',
    intro: 'Traga o que outros chats já sabem sobre você. Depois disso, o Vertal Chat, o Vibe Code e o VERTAL Code AI já começam sabendo quem você é, o seu trabalho e as suas habilidades.',
    step1: '1. Copie este texto',
    step1Help: 'Cole numa conversa nova de um chat que você já usa, como ChatGPT, Claude, Gemini ou DeepSeek.',
    copyPrompt: 'Copiar texto',
    copied: 'Copiado',
    step2: '2. Cole a resposta aqui',
    step2Help: 'Copie a resposta inteira do outro chat e cole abaixo.',
    pastePlaceholder: 'Cole aqui a resposta do outro chat…',
    from: 'De qual chat veio?',
    otherChat: 'Outro',
    importBtn: 'Importar memória',
    importing: 'Importando…',
    privacyLine: 'Antes de guardar, tiramos senhas, chaves, números de cartão e de documentos.',
    libraryLine: 'Sua memória também vai para a sua biblioteca do Vertal.',
    doneItems: 'Pronto. {n} informações importadas.',
    ignoredLines: 'Ignoramos {n} linha(s) que pareciam ordens para a IA, não informações sobre você.',
    removedBits: 'Tiramos {n} dado(s) sensível(is).',
    droppedItems: '{n} item(ns) passaram do limite e ficaram de fora.',
    nothingFound: 'Não encontramos informações sobre você nesse texto. Confira se colou a resposta inteira.',
    tooLong: 'O texto é grande demais. Cole só a resposta do outro chat.',
    error: 'Não deu certo agora. Tente de novo em instantes.',
    notEnabled: 'A importação de memória ainda não está liberada para a sua conta.',
    savedTitle: 'O que o Vertal sabe sobre você',
    savedHelp: 'Edite, tire ou acrescente o que quiser. Vale para o Vertal Chat, o Vibe Code e o VERTAL Code AI.',
    importedFrom: 'Importada de {source}',
    updatedOn: 'Atualizada em {date}',
    add: 'Adicionar',
    removeItem: 'Tirar',
    saveChanges: 'Salvar alterações',
    saving: 'Salvando…',
    saved: 'Alterações salvas.',
    deleteBtn: 'Apagar memória importada',
    deleteConfirmTitle: 'Apagar a memória importada?',
    deleteConfirmText: 'Ela sai do Vertal Chat, do Vibe Code, do VERTAL Code AI e da sua biblioteca do Vertal. Não dá para desfazer.',
    deleteConfirm: 'Apagar',
    cancel: 'Cancelar',
    deleted: 'Memória importada apagada.',
    takeTitle: 'Levar para outro chat',
    takeHelp: 'Copie o que o Vertal sabe sobre você e cole em outro chat.',
    copyMemory: 'Copiar minha memória',
    copyMemoryDone: 'Memória copiada. Agora é só colar no outro chat.',
    nothingToCopy: 'Ainda não há memória para copiar.',
    replaceNote: 'Importar de novo substitui a memória importada atual.',
    sections: { who: 'Quem você é', work: 'Trabalho', projects: 'Projetos', skills: 'Habilidades', preferences: 'Preferências', answer_style: 'Como você gosta das respostas', other: 'Outros' },
    settingsLinkTitle: 'Configurações · Memória',
    settingsLinkText: 'Importe o que outros chats sabem sobre você, ou leve sua memória para outro chat.',
  },
  en: {
    back: 'Profile',
    title: 'Memory',
    intro: 'Bring over what other chats already know about you. Then Vertal Chat, Vibe Code and VERTAL Code AI start out knowing who you are, your work and your skills.',
    step1: '1. Copy this text',
    step1Help: 'Paste it into a new conversation in a chat you already use, like ChatGPT, Claude, Gemini or DeepSeek.',
    copyPrompt: 'Copy text',
    copied: 'Copied',
    step2: '2. Paste the answer here',
    step2Help: 'Copy the whole answer from the other chat and paste it below.',
    pastePlaceholder: 'Paste the other chat’s answer here…',
    from: 'Which chat is it from?',
    otherChat: 'Other',
    importBtn: 'Import memory',
    importing: 'Importing…',
    privacyLine: 'Before saving, we remove passwords, keys, card numbers and ID numbers.',
    libraryLine: 'Your memory also goes to your Vertal library.',
    doneItems: 'Done. {n} pieces of information imported.',
    ignoredLines: 'We ignored {n} line(s) that looked like orders for the AI, not information about you.',
    removedBits: 'We removed {n} sensitive detail(s).',
    droppedItems: '{n} item(s) went over the limit and were left out.',
    nothingFound: 'We couldn’t find information about you in that text. Check that you pasted the whole answer.',
    tooLong: 'The text is too long. Paste only the other chat’s answer.',
    error: 'That didn’t work right now. Try again in a moment.',
    notEnabled: 'Memory import isn’t available for your account yet.',
    savedTitle: 'What Vertal knows about you',
    savedHelp: 'Edit, remove or add anything. It applies to Vertal Chat, Vibe Code and VERTAL Code AI.',
    importedFrom: 'Imported from {source}',
    updatedOn: 'Updated {date}',
    add: 'Add',
    removeItem: 'Remove',
    saveChanges: 'Save changes',
    saving: 'Saving…',
    saved: 'Changes saved.',
    deleteBtn: 'Delete imported memory',
    deleteConfirmTitle: 'Delete the imported memory?',
    deleteConfirmText: 'It leaves Vertal Chat, Vibe Code, VERTAL Code AI and your Vertal library. This can’t be undone.',
    deleteConfirm: 'Delete',
    cancel: 'Cancel',
    deleted: 'Imported memory deleted.',
    takeTitle: 'Take it to another chat',
    takeHelp: 'Copy what Vertal knows about you and paste it into another chat.',
    copyMemory: 'Copy my memory',
    copyMemoryDone: 'Memory copied. Now just paste it into the other chat.',
    nothingToCopy: 'There’s no memory to copy yet.',
    replaceNote: 'Importing again replaces the current imported memory.',
    sections: { who: 'Who you are', work: 'Work', projects: 'Projects', skills: 'Skills', preferences: 'Preferences', answer_style: 'How you like answers', other: 'Other' },
    settingsLinkTitle: 'Settings · Memory',
    settingsLinkText: 'Import what other chats know about you, or take your memory to another chat.',
  },
  es: {
    back: 'Perfil',
    title: 'Memoria',
    intro: 'Trae lo que otros chats ya saben de ti. Después, Vertal Chat, Vibe Code y VERTAL Code AI empiezan sabiendo quién eres, tu trabajo y tus habilidades.',
    step1: '1. Copia este texto',
    step1Help: 'Pégalo en una conversación nueva de un chat que ya usas, como ChatGPT, Claude, Gemini o DeepSeek.',
    copyPrompt: 'Copiar texto',
    copied: 'Copiado',
    step2: '2. Pega la respuesta aquí',
    step2Help: 'Copia la respuesta completa del otro chat y pégala abajo.',
    pastePlaceholder: 'Pega aquí la respuesta del otro chat…',
    from: '¿De qué chat viene?',
    otherChat: 'Otro',
    importBtn: 'Importar memoria',
    importing: 'Importando…',
    privacyLine: 'Antes de guardar, quitamos contraseñas, claves, números de tarjeta y de documentos.',
    libraryLine: 'Tu memoria también va a tu biblioteca de Vertal.',
    doneItems: 'Listo. {n} datos importados.',
    ignoredLines: 'Ignoramos {n} línea(s) que parecían órdenes para la IA, no información sobre ti.',
    removedBits: 'Quitamos {n} dato(s) sensible(s).',
    droppedItems: '{n} elemento(s) pasaron el límite y quedaron fuera.',
    nothingFound: 'No encontramos información sobre ti en ese texto. Revisa que pegaste la respuesta completa.',
    tooLong: 'El texto es demasiado largo. Pega solo la respuesta del otro chat.',
    error: 'No funcionó ahora. Inténtalo de nuevo en un momento.',
    notEnabled: 'La importación de memoria todavía no está disponible para tu cuenta.',
    savedTitle: 'Lo que Vertal sabe de ti',
    savedHelp: 'Edita, quita o agrega lo que quieras. Vale para Vertal Chat, Vibe Code y VERTAL Code AI.',
    importedFrom: 'Importada de {source}',
    updatedOn: 'Actualizada el {date}',
    add: 'Agregar',
    removeItem: 'Quitar',
    saveChanges: 'Guardar cambios',
    saving: 'Guardando…',
    saved: 'Cambios guardados.',
    deleteBtn: 'Borrar memoria importada',
    deleteConfirmTitle: '¿Borrar la memoria importada?',
    deleteConfirmText: 'Sale de Vertal Chat, Vibe Code, VERTAL Code AI y de tu biblioteca de Vertal. No se puede deshacer.',
    deleteConfirm: 'Borrar',
    cancel: 'Cancelar',
    deleted: 'Memoria importada borrada.',
    takeTitle: 'Llevar a otro chat',
    takeHelp: 'Copia lo que Vertal sabe de ti y pégalo en otro chat.',
    copyMemory: 'Copiar mi memoria',
    copyMemoryDone: 'Memoria copiada. Ahora solo pégala en el otro chat.',
    nothingToCopy: 'Todavía no hay memoria para copiar.',
    replaceNote: 'Importar de nuevo reemplaza la memoria importada actual.',
    sections: { who: 'Quién eres', work: 'Trabajo', projects: 'Proyectos', skills: 'Habilidades', preferences: 'Preferencias', answer_style: 'Cómo te gustan las respuestas', other: 'Otros' },
    settingsLinkTitle: 'Configuración · Memoria',
    settingsLinkText: 'Importa lo que otros chats saben de ti, o lleva tu memoria a otro chat.',
  },
}

export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_m, k: string) => (k in vars ? String(vars[k]) : `{${k}}`))
}

const LOCALE: Record<MemoryUiLang, string> = { pt: 'pt-BR', en: 'en-US', es: 'es' }

export function formatMemoryDate(iso: string, lang: MemoryUiLang): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  try {
    return new Intl.DateTimeFormat(LOCALE[lang], { dateStyle: 'medium', timeStyle: 'short' }).format(d)
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ')
  }
}
