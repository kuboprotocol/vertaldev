// CSV do histórico do Vertal Trade AI (RFC 4180, separador vírgula, UTF-8 com BOM para abrir certo no Excel).
// Proteção contra injeção de fórmula: célula que começa com = + - @ (ou tab/CR) ganha um apóstrofo na frente,
// exceto números de verdade (ex.: -12.5), que continuam números.

export interface CsvColumn<T> { key: string; header: string; get: (row: T) => unknown }

const NUMERIC = /^-?\d+(\.\d+)?(e-?\d+)?$/i

export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return ''
  let s = typeof v === 'number' ? (Number.isFinite(v) ? String(v) : '') : String(v)
  if (/^[=+\-@\t\r]/.test(s) && !NUMERIC.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv<T>(rows: T[], cols: CsvColumn<T>[]): string {
  const head = cols.map((c) => csvCell(c.header)).join(',')
  const body = rows.map((r) => cols.map((c) => csvCell(c.get(r))).join(','))
  return [head, ...body].join('\r\n') + '\r\n'
}

/** Baixa o CSV no navegador (sem servidor). */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export interface HistoryRowView {
  id: string; at: string; account: string; chain: string; side: string; asset: string; amount: string
  valueUsd: number | null; feeUsd: number; gasUsd: number | null; state: string; tx: string | null; source: string; label: string
}

export const HISTORY_COLUMNS: CsvColumn<HistoryRowView>[] = [
  { key: 'at', header: 'datetime_utc', get: (r) => r.at },
  { key: 'account', header: 'account', get: (r) => r.account },
  { key: 'label', header: 'label', get: (r) => r.label },
  { key: 'chain', header: 'network', get: (r) => r.chain },
  { key: 'side', header: 'side', get: (r) => r.side },
  { key: 'asset', header: 'asset', get: (r) => r.asset },
  { key: 'amount', header: 'amount', get: (r) => r.amount },
  { key: 'valueUsd', header: 'value_usd', get: (r) => r.valueUsd },
  { key: 'feeUsd', header: 'vertal_fee_usd', get: (r) => r.feeUsd },
  { key: 'gasUsd', header: 'gas_usd', get: (r) => r.gasUsd },
  { key: 'state', header: 'state', get: (r) => r.state },
  { key: 'tx', header: 'tx_hash', get: (r) => r.tx },
  { key: 'source', header: 'source', get: (r) => r.source },
  { key: 'id', header: 'id', get: (r) => r.id },
]
