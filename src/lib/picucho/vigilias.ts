// Picucho · Vigílias: tarefas recorrentes que rodam na nuvem com o app fechado. Construídas em cima do Agendador
// do Vertal Chat (edge function vertal-chat-scheduler, mesma allowlist). Nada de envio: send_to vazio,
// allow_app_actions falso. Qualquer envio/compra continua passando por aprovação no chat.
import { callScheduler, type SchedulerTaskView } from '@/lib/chatScheduler/client'

export const VIGILIA_PREFIX = 'Picucho · '

export interface VigiliaTemplate { label: string; title: string; when: string; prompt: string }

export const VIGILIA_TEMPLATES: VigiliaTemplate[] = [
  { label: 'Preço de um produto', title: 'Preço', when: 'todo dia às 8h', prompt: 'Verifique o preço atual de [produto] nas lojas brasileiras conhecidas e me diga o menor preço, a loja e se caiu desde a última verificação. Não compre nada.' },
  { label: 'Imóveis novos', title: 'Imóveis', when: 'todo dia às 9h', prompt: 'Procure anúncios novos de [tipo de imóvel] em [bairro, cidade] até [valor]. Liste os 5 melhores com preço, área e link. Não contate ninguém.' },
  { label: 'Leads de um nicho', title: 'Leads', when: 'toda segunda às 8h', prompt: 'Encontre empresas de [nicho] em [cidade] sem site ou com site fraco. Liste nome, bairro e telefone público. Não envie mensagem a ninguém.' },
  { label: 'Notícias de um tema', title: 'Notícias', when: 'todo dia às 7h', prompt: 'Resuma as 5 notícias mais importantes das últimas 24 horas sobre [tema], com a fonte de cada uma.' },
]

export const isVigilia = (t: Pick<SchedulerTaskView, 'title'>) => t.title.startsWith(VIGILIA_PREFIX)

export function vigiliaSpec(input: { title: string; when: string; prompt: string; lang?: string | null }): Record<string, unknown> {
  return {
    kind: 'task',
    title: `${VIGILIA_PREFIX}${input.title.replace(VIGILIA_PREFIX, '').trim().slice(0, 60)}`,
    when: input.when.trim().slice(0, 120),
    prompt: `${input.prompt.trim().slice(0, 1800)}\n\n(Picucho: só pesquisar e relatar. Nunca enviar, publicar ou comprar nada sem aprovação.)`,
    send_to: [],
    allow_app_actions: false,
    ...(input.lang ? { lang: input.lang } : {}),
  }
}

export async function previewVigilia(input: { title: string; when: string; prompt: string; lang?: string | null }) {
  return callScheduler<{ summary?: string[]; warnings?: string[] }>('preview', { spec: vigiliaSpec(input), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })
}

export async function createVigilia(input: { title: string; when: string; prompt: string; lang?: string | null }) {
  return callScheduler<{ task?: SchedulerTaskView }>('create', { spec: vigiliaSpec(input), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })
}

export async function listVigilias(): Promise<{ ok: boolean; tasks: SchedulerTaskView[]; message?: string }> {
  const r = await callScheduler<{ tasks?: SchedulerTaskView[] }>('list')
  if (!r.ok) return { ok: false, tasks: [], message: r.message }
  return { ok: true, tasks: (r.data.tasks ?? []).filter(isVigilia) }
}
