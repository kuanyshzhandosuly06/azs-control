// Есеп бөлімдерін құрастыру: экранға да, Excel/PDF-ке де бір дерек пайдаланылады
import { fmtDate, fmtLiters, fmtMoney, fmtNum, pct } from './format'
import { EXPENSE_CATEGORIES } from './labels'
import type { Summary, SeriesPoint, Product } from './types'

export type Cell = string | { n: number; k: 'money' | 'liters' | 'pct' | 'int'; tone?: 'profit' | 'loss' }
export type Section = { title: string; head: string[]; rows: Cell[][]; foot?: Cell[] }

export const M = (n: number, tone?: 'profit' | 'loss'): Cell => ({ n, k: 'money', tone })
export const L = (n: number): Cell => ({ n, k: 'liters' })
export const P = (n: number): Cell => ({ n, k: 'pct' })
export const I = (n: number): Cell => ({ n, k: 'int' })

export function cellText(c: Cell): string {
  if (typeof c === 'string') return c
  if (c.k === 'money') return fmtMoney(c.n)
  if (c.k === 'liters') return fmtLiters(c.n)
  if (c.k === 'pct') return (c.n > 0 ? '+' : '') + fmtNum(c.n, 1) + '%'
  return fmtNum(c.n, 0)
}

/** Жанармай/май түрлері бойынша сатылым: бензин, солярка, газ, автомай */
export function revenueByKind(s: Summary) {
  const by = (code: string) => s.by_product.find((p) => p.code === code)
  const oil = s.by_product.filter((p) => p.kind === 'oil')
  return {
    ai92: { liters: by('ai92')?.liters ?? 0, revenue: by('ai92')?.revenue ?? 0 },
    diesel: { liters: by('diesel')?.liters ?? 0, revenue: by('diesel')?.revenue ?? 0 },
    gas: { liters: by('gas')?.liters ?? 0, revenue: by('gas')?.revenue ?? 0 },
    oil: { liters: oil.reduce((a, p) => a + p.liters, 0), revenue: oil.reduce((a, p) => a + p.revenue, 0) },
  }
}

const tone = (v: number) => (v < 0 ? 'loss' : 'profit') as 'loss' | 'profit'

export function dailySections(date: string, s: Summary, stock: Record<string, number>, products: Product[], totalDebt: number): Section[] {
  const k = revenueByKind(s)
  return [
    {
      title: `Күндік есеп — ${fmtDate(date)}`,
      head: ['Көрсеткіш', 'Мәні'],
      rows: [
        ['Жалпы сатылым', M(s.revenue)],
        ['Бензин (АИ-92) сатылымы', M(k.ai92.revenue)],
        ['Солярка (дизель) сатылымы', M(k.diesel.revenue)],
        ['Газ сатылымы', M(k.gas.revenue)],
        ['Автомай сатылымы', M(k.oil.revenue)],
        ['Сатылған литр', L(s.liters)],
        ['Қолма-қол ақша', M(s.cash)],
        ['Kaspi / карта түсімі', M(s.card)],
        ['Қарызға сатылым', M(s.debt_sales)],
        ['Қарыз қайтарымы (сатылым емес)', M(s.debt_repaid)],
        ['Сдача / артық қалдырылған ақша (сатылым емес)', M(s.advances ?? 0)],
        ['Жалпы шығын', M(s.expenses)],
        ['Жалпы пайда', M(s.gross_profit, tone(s.gross_profit))],
        ['Таза пайда', M(s.net_profit, tone(s.net_profit))],
        ['Барлық адамдардың қарызы (күн соңына)', M(totalDebt)],
      ],
    },
    {
      title: 'Колонкалар бойынша',
      head: ['Колонка', 'Жанармай', 'Литр', 'Сатылым'],
      rows: s.by_dispenser.map((d) => [d.name, s.by_product.find((p) => p.product_id === d.product_id)?.name ?? '', L(d.liters), M(d.revenue)]),
    },
    {
      title: 'Қоймадағы соңғы қалдық (күн соңына)',
      head: ['Өнім', 'Қалдық'],
      rows: products.filter((p) => p.is_active).map((p) => [p.name, L(stock[p.id] ?? 0)]),
    },
  ]
}

export function periodSections(title: string, s: Summary): Section[] {
  const k = revenueByKind(s)
  const income = s.revenue + s.other_income
  return [
    {
      title,
      head: ['Көрсеткіш', 'Мәні'],
      rows: [
        ['Жалпы түсім (сатылым)', M(s.revenue)],
        ['Бензин (АИ-92) сатылымы', M(k.ai92.revenue)],
        ['Солярка (дизель) сатылымы', M(k.diesel.revenue)],
        ['Газ сатылымы', M(k.gas.revenue)],
        ['Автомай сатылымы', M(k.oil.revenue)],
        ['Сатылған литр', L(s.liters)],
        ['Қолма-қол ақша', M(s.cash)],
        ['Kaspi / карта', M(s.card)],
        ['Қарызға сатылым', M(s.debt_sales)],
        ['Қарыз қайтарымы (сатылым емес)', M(s.debt_repaid)],
        ['Сдача / артық қалдырылған ақша (сатылым емес)', M(s.advances ?? 0)],
        ['Кірістер (сатылым + басқа кіріс)', M(income)],
        ['Шығындар', M(s.expenses)],
        ['Сатылған өнімнің өзіндік құны', M(s.cogs)],
        ['Жалпы пайда', M(s.gross_profit, tone(s.gross_profit))],
        ['Таза пайда', M(s.net_profit, tone(s.net_profit))],
      ],
    },
    {
      title: 'Жанармай және май түрлері бойынша',
      head: ['Өнім', 'Литр', 'Сатылым', 'Өзіндік құн', 'Пайда'],
      rows: s.by_product.filter((p) => p.liters > 0 || p.revenue > 0 || p.kind === 'fuel').map((p) => [p.name, L(p.liters), M(p.revenue), M(p.cogs), M(p.profit, tone(p.profit))]),
    },
    {
      title: 'Әр колонканың нәтижесі',
      head: ['Колонка', 'Литр', 'Сатылым', 'Пайда'],
      rows: s.by_dispenser.map((d) => [d.name, L(d.liters), M(d.revenue), M(d.profit, tone(d.profit))]),
    },
    {
      title: 'Шығындар санаттар бойынша',
      head: ['Санат', 'Сома'],
      rows: Object.entries(s.expenses_by_category).map(([c, v]) => [EXPENSE_CATEGORIES[c] ?? c, M(v)]),
      foot: ['Барлығы', M(s.expenses)],
    },
  ]
}

export function monthlySeriesSection(title: string, series: SeriesPoint[], labels: string[]): Section {
  const rows = series.map((p, i) => {
    const gross = p.revenue - p.cogs
    const net = gross + p.other_income - p.expenses
    return [labels[i], L(p.liters), M(p.revenue), M(gross, tone(gross)), M(p.expenses), M(net, tone(net))] as Cell[]
  })
  const t = series.reduce((a, p) => ({ l: a.l + p.liters, r: a.r + p.revenue, g: a.g + p.revenue - p.cogs, e: a.e + p.expenses, o: a.o + p.other_income }), { l: 0, r: 0, g: 0, e: 0, o: 0 })
  return {
    title,
    head: ['Кезең', 'Литр', 'Сатылым', 'Жалпы пайда', 'Шығын', 'Таза пайда'],
    rows,
    foot: ['Барлығы', L(t.l), M(t.r), M(t.g, tone(t.g)), M(t.e), M(t.g + t.o - t.e, tone(t.g + t.o - t.e))],
  }
}

export function comparisonSection(curLabel: string, prevLabel: string, cur: Summary, prev: Summary): Section {
  const row = (name: string, a: number, b: number): Cell[] => {
    const d = pct(a, b)
    return [name, M(a), M(b), d == null ? '—' : P(d)]
  }
  return {
    title: `Алдыңғы жылмен салыстыру: ${curLabel} және ${prevLabel}`,
    head: ['Көрсеткіш', curLabel, prevLabel, 'Өзгеріс'],
    rows: [
      row('Жалпы сатылым', cur.revenue, prev.revenue),
      row('Жалпы пайда', cur.gross_profit, prev.gross_profit),
      row('Шығындар', cur.expenses, prev.expenses),
      row('Таза пайда', cur.net_profit, prev.net_profit),
      [ 'Сатылған литр', L(cur.liters), L(prev.liters), (() => { const d = pct(cur.liters, prev.liters); return d == null ? '—' : P(d) })() ],
    ],
  }
}
