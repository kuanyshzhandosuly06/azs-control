import { rankCustomers } from './fuzzy'
// Таза есептеу функциялары (тестіленеді)
import { round2, digits } from './format'
import type { PayMethod } from './labels'

/** Сатылым сомасы = Литр саны × Бір литр бағасы */
export const calcTotal = (liters: number, price: number) => round2((Number(liters) || 0) * (Number(price) || 0))

export type PaymentInput = { method: PayMethod; amount: number }

export type PaymentCheck = { ok: boolean; paid: number; diff: number; message?: string }

/** Төлемдер сомасы жалпы сомаға тең болуы керек */
export function checkPayments(total: number, payments: PaymentInput[]): PaymentCheck {
  const paid = round2(payments.reduce((a, p) => a + (Number(p.amount) || 0), 0))
  const diff = round2(total - paid)
  if (total <= 0) return { ok: false, paid, diff, message: 'Жалпы сома нөлден үлкен болуы керек' }
  if (payments.some((p) => (Number(p.amount) || 0) < 0)) return { ok: false, paid, diff, message: 'Төлем сомасы теріс болмауы керек' }
  if (diff > 0) return { ok: false, paid, diff, message: `Төленбеген сома: ${diff}` }
  if (diff < 0) return { ok: false, paid, diff, message: `Төлем жалпы сомадан ${-diff} артық` }
  return { ok: true, paid, diff }
}

export type MeterCheck = { error?: string; warning?: string; liters: number }

/** Есептегіш: Сатылған литр = Соңғы көрсеткіш − Бастапқы көрсеткіш */
export function checkMeter(start: number, end: number, lastKnown?: number | null): MeterCheck {
  const liters = round3(end - start)
  if (!isFinite(start) || !isFinite(end)) return { liters: 0, error: 'Көрсеткіштерді енгізіңіз' }
  if (start < 0 || end < 0) return { liters, error: 'Көрсеткіш теріс болмауы керек' }
  if (end < start) return { liters, error: `Қате: соңғы көрсеткіш (${end}) бастапқыдан (${start}) кем болып тұр. Есептегіш азая алмайды` }
  if (lastKnown != null && lastKnown > 0 && Math.abs(start - lastKnown) > 0.0005) {
    return {
      liters,
      warning: start < lastKnown
        ? `Ескерту: бастапқы көрсеткіш соңғы жазылған көрсеткіштен (${lastKnown}) кем`
        : `Ескерту: бастапқы көрсеткіш соңғы жазылған көрсеткіштен (${lastKnown}) жоғары — арада сатылым өтіп кеткен болуы мүмкін`,
    }
  }
  return { liters }
}
const round3 = (n: number) => Math.round(n * 1000) / 1000

// ---------- Қарыздар ----------
export type DebtRow = {
  id: string; full_name: string; phone: string | null; car_number: string | null
  total_debt: number; total_paid: number; balance: number; liters: number
  last_debt_date: string | null; last_payment_date: string | null
  oldest_unpaid_date?: string | null
}

/** Ең ескі төленбеген қарызға неше күн болды (қарызы жоқ болса null) */
export function debtAgeDays(r: Pick<DebtRow, 'balance' | 'oldest_unpaid_date'>, today: string): number | null {
  if (r.balance <= 0 || !r.oldest_unpaid_date) return null
  const d = (a: string) => Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))
  return Math.max(0, Math.round((d(today) - d(r.oldest_unpaid_date.slice(0, 10))) / 86400000))
}


export type DebtSort = 'balance' | 'recent' | 'name'

export function debtStatus(r: Pick<DebtRow, 'balance' | 'total_debt'>): { label: string; tone: 'red' | 'green' | 'gray' } {
  if (r.balance < 0) return { label: 'Артық ақшасы бар', tone: 'green' }
  if (r.total_debt <= 0) return { label: 'Қарызы жоқ', tone: 'gray' }
  if (r.balance <= 0) return { label: 'Толық төленген', tone: 'green' }
  if (r.balance < r.total_debt) return { label: 'Жартылай төленген', tone: 'red' }
  return { label: 'Қарызы бар', tone: 'red' }
}

/** Қазақстан нөмірі: +7 701… және 8 701… бірдей қабылданады */
const phoneKey = (p: string | null | undefined) => {
  const d = digits(p)
  return d.length === 11 && (d[0] === '7' || d[0] === '8') ? d.slice(1) : d
}

const norm = (s: string) => s.toLocaleLowerCase('kk').replace(/ё/g, 'е').trim()

/** Іздеу: аты-жөні (бөлігі), телефон, көлік нөмірі */
export function searchCustomers(rows: DebtRow[], query: string): DebtRow[] {
  const strict = strictSearch(rows, query)
  return strict.length > 0 || !query.trim() ? strict : rankCustomers(rows, query, 50)
}

function strictSearch(rows: DebtRow[], query: string): DebtRow[] {
  const q = norm(query)
  if (!q) return rows
  const qd = digits(query)
  const qc = q.replace(/\s+/g, '')
  const tokens = q.split(/\s+/).filter(Boolean)
  return rows.filter((r) => {
    const name = norm(r.full_name)
    if (tokens.every((t) => name.includes(t))) return true
    if (qd.length >= 2) {
      const pk = phoneKey(r.phone)
      if (pk.includes(qd) || (qd.length >= 3 && /^[78]/.test(qd) && pk.includes(qd.slice(1)))) return true
    }
    if (qc.length >= 2 && norm(r.car_number ?? '').replace(/\s+/g, '').includes(qc)) return true
    return false
  })
}

export function sortCustomers(rows: DebtRow[], by: DebtSort): DebtRow[] {
  const a = [...rows]
  if (by === 'balance') a.sort((x, y) => y.balance - x.balance || x.full_name.localeCompare(y.full_name, 'kk'))
  else if (by === 'recent') a.sort((x, y) => (y.last_debt_date ?? '').localeCompare(x.last_debt_date ?? '') || y.balance - x.balance)
  else a.sort((x, y) => x.full_name.localeCompare(y.full_name, 'kk'))
  return a
}

export type LedgerEntry = {
  date: string; kind: 'debt' | 'payment'; productName?: string; liters?: number
  amount: number; method?: string; note?: string | null; id: string; running: number; createdAt?: string; manual?: boolean
}

/** Адамның қарыз тарихы: хронологиялық, жүргізілген қалдықпен */
export function buildLedger(
  debts: { id: string; debt_date: string; product_name: string; liters: number; amount: number; created_at?: string; manual?: boolean }[],
  payments: { id: string; paid_at: string; amount: number; method: string; note?: string | null; created_at?: string }[],
): LedgerEntry[] {
  const all: Omit<LedgerEntry, 'running'>[] = [
    ...debts.map((d) => ({ id: d.id, date: d.debt_date, kind: 'debt' as const, productName: d.product_name, liters: d.liters, amount: d.amount, createdAt: d.created_at, manual: d.manual })),
    ...payments.map((p) => ({ id: p.id, date: p.paid_at, kind: 'payment' as const, amount: p.amount, method: p.method, note: p.note, createdAt: p.created_at })),
  ]
  all.sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || (a.kind === 'debt' ? -1 : 1))
  let run = 0
  return all.map((e) => {
    run = round2(run + (e.kind === 'debt' ? e.amount : -e.amount))
    return { ...e, running: run }
  })
}
