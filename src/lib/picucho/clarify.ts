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
  return cards.slice(-2)
}

/** Texto enviado ao clicar: responde à pergunta com a opção (e diz qual pergunta, se houver mais de uma). */
export function choiceReply(card: ClarifyCard, choice: ClarifyChoice, total: number): string {
  return total > 1 ? `${card.question.replace(/\?$/, '')}: ${choice.send}` : choice.send
}
