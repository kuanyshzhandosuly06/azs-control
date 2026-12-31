// Kaspi Бизнес есебін (Excel/CSV) оқу: бағандарды өзі табады, қолмен де таңдауға болады.
export type Col = { date: number; amount: number; status: number; ref: number; note: number }
export type ParsedSheet = { head: string[]; rows: (string | number | Date | null)[][]; col: Col }
export type KaspiRow = { key: string; paid_at: string; amount: number; ref: string; note: string }

const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
const RE = {
  date: /дата|күні|уақыт|время|date|time/,
  amount: /сумма|сома|amount|итого|тенге|₸/,
  status: /статус|күй|status/,
  ref: /номер|нөмір|№|id|чек|ref|операци|транзакц/,
  note: /наименование|описание|назначение|комментар|тип|вид|сипаттама|клиент|покупатель/,
}
const OK_BAD = /отмен|возврат|ошибк|cancel|refund|fail|reject|қайтар|бас тарт|қате/

export function detectColumns(head: string[]): Col {
  const find = (re: RegExp, skip: number[] = []) => head.findIndex((h, i) => !skip.includes(i) && re.test(norm(h)))
  const date = find(RE.date)
  const amount = find(RE.amount, [date])
  const status = find(RE.status, [date, amount])
  const ref = find(RE.ref, [date, amount, status])
  const note = find(RE.note, [date, amount, status, ref])
  return { date, amount, status, ref, note }
}

/** Тақырып жолын табу: бағандардың кемінде екеуі танылған алғашқы жол */
export function findHeader(aoa: unknown[][]): number {
  for (let i = 0; i < Math.min(aoa.length, 30); i++) {
    const c = detectColumns((aoa[i] ?? []).map((x) => String(x ?? '')))
    if (c.date >= 0 && c.amount >= 0) return i
  }
  return -1
}

export function parseAmount(v: unknown): number {
  if (typeof v === 'number') return v
  const s = String(v ?? '').replace(/[\s\u00a0₸тТ]/g, '').replace(/[^\d,.\-]/g, '')
  if (!s) return NaN
  const t = s.includes(',') && s.includes('.') ? s.replace(/,/g, '') : s.replace(',', '.')
  return Number(t)
}

const p2 = (n: number) => String(n).padStart(2, '0')
/** → 'YYYY-MM-DD HH:MM:SS' немесе null */
export function parseDateTime(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) return `${v.getFullYear()}-${p2(v.getMonth() + 1)}-${p2(v.getDate())} ${p2(v.getHours())}:${p2(v.getMinutes())}:${p2(v.getSeconds())}`
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const ms = Math.round((v - 25569) * 86400 * 1000)
    const d = new Date(ms)
    return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`
  }
  const s = String(v ?? '').trim()
  let m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/)
  if (m) return `${m[3]}-${p2(+m[2])}-${p2(+m[1])} ${p2(+(m[4] ?? 0))}:${m[5] ?? '00'}:${m[6] ?? '00'}`
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/)
  if (m) return `${m[1]}-${m[2]}-${m[3]} ${p2(+(m[4] ?? 0))}:${m[5] ?? '00'}:${m[6] ?? '00'}`
  return null
}

export function toRows(rows: ParsedSheet['rows'], col: Col): { rows: KaspiRow[]; skipped: number } {
  const out: KaspiRow[] = []
  const seen = new Map<string, number>()
  let skipped = 0
  for (const r of rows) {
    const at = col.date >= 0 ? parseDateTime(r[col.date]) : null
    const amount = col.amount >= 0 ? parseAmount(r[col.amount]) : NaN
    const status = col.status >= 0 ? norm(r[col.status]) : ''
    if (!at || !Number.isFinite(amount) || amount <= 0 || OK_BAD.test(status)) { skipped++; continue }
    const ref = col.ref >= 0 ? String(r[col.ref] ?? '').trim() : ''
    const base = ref ? `r:${ref}` : `t:${at}|${amount}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    out.push({ key: ref ? base : `${base}|${n}`, paid_at: at, amount: Math.round(amount * 100) / 100, ref, note: col.note >= 0 ? String(r[col.note] ?? '').trim() : '' })
  }
  return { rows: out, skipped }
}

export async function readSheet(file: File): Promise<ParsedSheet> {
  const XLSX = await import('xlsx')
  const buf = await file.arrayBuffer()
  const wb = XLSX.read(buf, { type: 'array', cellDates: true })
  const ws = wb.Sheets[wb.SheetNames[0]]
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null }) as unknown[][]
  const h = findHeader(aoa)
  const hi = h >= 0 ? h : 0
  const head = (aoa[hi] ?? []).map((x) => String(x ?? ''))
  const rows = aoa.slice(hi + 1).filter((r) => r.some((x) => x !== null && x !== '')) as ParsedSheet['rows']
  return { head, rows, col: detectColumns(head) }
}
