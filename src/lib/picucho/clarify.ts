// Cartões de escolha (estilo /grillme): lê a última resposta do Vertal Chat e, quando ela termina com uma
// pergunta seguida de opções em lista, devolve as opções para virarem botões. Só leitura do texto:
// não muda prompt nem servidor. A opção recomendada é a marcada pelo chat ("recomendo", "sugiro", "(padrão)")
// ou, sem marca, a primeira.
export interface ClarifyChoice { label: string; send: string; recommended: boolean }
export interface ClarifyCard { question: string; choices: ClarifyChoice[] }

const BULLET = /^\s*(?:[-•*–]|\d{1,2}[.)]|[a-dA-D][.)]|\(?[a-dA-D]\))\s+(.+?)\s*$/
const REC = /\b(recomend\w*|sugiro|sugest[ãa]o|sugerid[ao]|padr[ãa]o|default|recommended|suggested|recomendad[ao])\b|⭐|\(rec\.?\)/i

function cleanLabel(s: string): string {
  return s
    .replace(/\*\*|__|`/g, '')
    .replace(/\s*[—–-]\s*(recomend\w*|sugiro|sugest[ãa]o|padr[ãa]o|recommended|suggested)\b.*$/i, '')
    .replace(/\s*\((recomend\w*|sugest[ãa]o|sugerid[ao]|padr[ãa]o|recommended|suggested|default)[^)]*\)\s*/gi, ' ')
    .replace(/[:;.]\s*$/, '')
    .trim()
}

export function parseClarify(text: string, maxChoices = 5): ClarifyCard[] {
  if (!text || text.length > 6000) return []
  const lines = text.split(/\r?\n/)
  const cards: ClarifyCard[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i].trim().replace(/\*\*/g, '')
    if (line.endsWith('?') || (/\?\s*$/.test(line.replace(/[:*]+$/, '')))) {
      const opts: string[] = []
      let j = i + 1
      while (j < lines.length && !lines[j].trim()) j++
      while (j < lines.length) {
        const m = BULLET.exec(lines[j])
        if (!m) break
        opts.push(m[1])
        j++
      }
      if (opts.length >= 2 && opts.length <= 8) {
        const raw = opts.slice(0, maxChoices)
        const recIdx = raw.findIndex((o) => REC.test(o))
        const choices = raw
          .map((o, k) => ({ label: cleanLabel(o).slice(0, 120), send: cleanLabel(o).slice(0, 300), recommended: recIdx >= 0 ? k === recIdx : k === 0 }))
          .filter((c) => c.label.length > 0)
        if (choices.length >= 2) cards.push({ question: line.replace(/^#+\s*/, '').slice(0, 200), choices })
        i = j
        continue
      }
    }
    i++
  }
  if (!cards.length) cards.push(...inlineCards(lines))
  return cards.slice(-2)
}

// PICUCHO_INLINE_CHOICES (09/12): o chat costuma perguntar "A ou B?" numa linha só, sem lista; antes não virava cartão.
const LEAD = /^(?:(?:voc[eê]|vc|tu)\s+)?(?:prefere|quer|deseja|pretende|vai|seria|ser[aá]|[eé]|s[aã]o|usar|com|em|no|na|de|por|pelo|pela|via|tipo)\s+/i

const VERB = /^(prefere|preferem|quer|querem|deseja|pretende|vai|vão|é|são|seria|será|fica|ficam|gosta|escolhe|usa|faz|prefer|want|is|are)$/i

function inlineCards(lines: string[]): ClarifyCard[] {
  const out: ClarifyCard[] = []
  const tail = lines.map((l) => l.trim().replace(/\*\*/g, '')).filter(Boolean).slice(-4)
  for (const line of tail) {
    const sentences = line.split(/(?<=[.!?])\s+/).filter((x) => x.trim().endsWith('?'))
    for (const q of sentences) {
      const body = q.trim().replace(/\?+$/, '')
      if (!/\s(ou|or|o)\s/i.test(body) || body.length > 220) continue
      const seg = body.split(/[:—–]/).pop() ?? body
      const parts = seg.split(/\s+(?:ou|or)\s+/i)
      if (parts.length < 2 || parts.length > 4) continue
      const last = parts[parts.length - 1].trim()
      if (!last || last.length > 60) continue
      const firstParts = parts.slice(0, -1).flatMap((p, i) => (i === 0 ? p.split(/,\s*/) : [p]))
      const headWords = firstParts[0].trim().split(/\s+/)
      const verbAt = headWords.reduce((at, w, i) => (VERB.test(w) ? i : at), -1)
      firstParts[0] = verbAt >= 0 && headWords.length - verbAt - 1 >= 1
        ? headWords.slice(verbAt + 1).slice(0, 6).join(' ')
        : headWords.slice(-Math.min(6, Math.max(2, last.split(/\s+/).length + 1))).join(' ')
      const opts = [...(firstParts.length > 1 ? [firstParts[0], ...firstParts.slice(1)] : [firstParts[0]]), last]
        .map((o) => cleanLabel(o.replace(LEAD, '')))
        .filter((o) => o.length > 1 && o.length <= 80)
      if (opts.length < 2 || opts.length > 4) continue
      const recIdx = opts.findIndex((o) => REC.test(o))
      out.push({ question: q.trim().slice(0, 200), choices: opts.map((o, k) => ({ label: o, send: o, recommended: recIdx === k })) })
    }
  }
  return out
}

/** Texto enviado ao clicar: responde à pergunta com a opção (e diz qual pergunta, se houver mais de uma). */
export function choiceReply(card: ClarifyCard, choice: ClarifyChoice, total: number): string {
  return total > 1 ? `${card.question.replace(/\?$/, '')}: ${choice.send}` : choice.send
}
