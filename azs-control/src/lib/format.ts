// Форматтау: ақша (₸), литр (л), күн (КК.АА.ЖЖЖЖ)

const NBSP = ' '

export const MONTHS = ['Қаңтар', 'Ақпан', 'Наурыз', 'Сәуір', 'Мамыр', 'Маусым', 'Шілде', 'Тамыз', 'Қыркүйек', 'Қазан', 'Қараша', 'Желтоқсан']
export const MONTHS_SHORT = ['Қаң', 'Ақп', 'Нау', 'Сәу', 'Мам', 'Мау', 'Шіл', 'Там', 'Қыр', 'Қаз', 'Қар', 'Жел']

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

export function fmtNum(n: number | null | undefined, maxDigits = 2): string {
  const v = Number(n ?? 0)
  if (!isFinite(v)) return '0'
  const neg = v < 0
  let s = Math.abs(v).toFixed(maxDigits)
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '')
  const [i, f] = s.split('.')
  const grouped = i.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)
  return (neg && Number(s) !== 0 ? '−' : '') + grouped + (f ? ',' + f : '')
}

export const fmtMoney = (n: number | null | undefined) => fmtNum(n, 2) + NBSP + '₸'
export const fmtLiters = (n: number | null | undefined) => fmtNum(n, 3) + NBSP + 'л'

/** '2026-12-09' → '09.12.2026' */
export function fmtDate(d: string | Date | null | undefined): string {
  if (!d) return '—'
  if (d instanceof Date) return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`
  const [y, m, day] = d.slice(0, 10).split('-')
  return `${day}.${m}.${y}`
}

/** '09.12.2026' → '2026-12-09' (қате болса null) */
export function parseDate(s: string): string | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s.trim())
  if (!m) return null
  const [, d, mo, y] = m
  const dt = new Date(Number(y), Number(mo) - 1, Number(d))
  if (dt.getFullYear() !== Number(y) || dt.getMonth() !== Number(mo) - 1 || dt.getDate() !== Number(d)) return null
  return `${y}-${mo}-${d}`
}

const pad = (n: number) => String(n).padStart(2, '0')

export function toISO(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
export const todayISO = () => toISO(new Date())
export const thisMonth = () => todayISO().slice(0, 7)
export const thisYear = () => new Date().getFullYear()

/** '2026-12' → ['2026-12-01','2026-12-31'] */
export function monthRange(ym: string): [string, string] {
  const [y, m] = ym.split('-').map(Number)
  const last = new Date(y, m, 0).getDate()
  return [`${y}-${pad(m)}-01`, `${y}-${pad(m)}-${pad(last)}`]
}
export const yearRange = (y: number): [string, string] => [`${y}-01-01`, `${y}-12-31`]

export function monthTitle(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return `${MONTHS[m - 1]} ${y}`
}

export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return toISO(new Date(y, m - 1, d + n))
}

export function pct(cur: number, prev: number): number | null {
  if (!prev) return cur ? null : 0
  return ((cur - prev) / Math.abs(prev)) * 100
}

export function digits(s: string | null | undefined): string {
  return (s ?? '').replace(/\D/g, '')
}
