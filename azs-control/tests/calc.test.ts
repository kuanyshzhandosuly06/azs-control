import { describe, it, expect } from 'vitest'
import { calcTotal, checkPayments, checkMeter, searchCustomers, sortCustomers, buildLedger, debtStatus, type DebtRow } from '../src/lib/calc'
import { fmtMoney, fmtLiters, fmtDate, parseDate, monthRange, pct, addDays, fmtNum } from '../src/lib/format'

const mk = (o: Partial<DebtRow>): DebtRow => ({
  id: Math.random().toString(), full_name: 'X', phone: null, car_number: null, total_debt: 0, total_paid: 0, balance: 0,
  liters: 0, last_debt_date: null, last_payment_date: null, ...o,
})

describe('format', () => {
  it('ақша ₸, литр л', () => {
    expect(fmtMoney(25000)).toBe('25 000 ₸')
    expect(fmtMoney(1234.5)).toBe('1 234,5 ₸')
    expect(fmtLiters(100)).toBe('100 л')
    expect(fmtNum(-1500)).toBe('−1 500')
    expect(fmtNum(-0.001, 2)).toBe('0')
  })
  it('күн форматы КК.АА.ЖЖЖЖ', () => {
    expect(fmtDate('2026-12-09')).toBe('09.12.2026')
    expect(fmtDate(null)).toBe('—')
    expect(parseDate('09.12.2026')).toBe('2026-12-09')
    expect(parseDate('31.02.2026')).toBeNull()
    expect(parseDate('2026-12-09')).toBeNull()
  })
  it('ай ауқымы, күн қосу, пайыз', () => {
    expect(monthRange('2026-02')).toEqual(['2026-02-01', '2026-02-28'])
    expect(monthRange('2028-02')[1]).toBe('2028-02-29')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(pct(150, 100)).toBe(50)
    expect(pct(5, 0)).toBeNull()
    expect(pct(0, 0)).toBe(0)
  })
})

describe('сатылым есебі', () => {
  it('100 л × 250 = 25 000', () => expect(calcTotal(100, 250)).toBe(25000))
  it('бөлшек литр дәл есептеледі', () => {
    expect(calcTotal(12.345, 250)).toBe(3086.25)
    expect(calcTotal(0.1 + 0.2, 100)).toBe(30)
  })
  it('төлемдер тексеруі', () => {
    expect(checkPayments(25000, [{ method: 'cash', amount: 10000 }, { method: 'card', amount: 5000 }, { method: 'debt', amount: 10000 }]).ok).toBe(true)
    expect(checkPayments(25000, [{ method: 'cash', amount: 20000 }]).ok).toBe(false)
    expect(checkPayments(25000, [{ method: 'cash', amount: 26000 }]).diff).toBe(-1000)
    expect(checkPayments(0, []).ok).toBe(false)
  })
})

describe('колонка есептегіші', () => {
  it('литр = соңғы − бастапқы', () => expect(checkMeter(1000, 1180.5).liters).toBe(180.5))
  it('азайып кетсе қате', () => expect(checkMeter(1200, 1100).error).toMatch(/кем/))
  it('соңғы жазылған көрсеткіштен өзгеше болса ескерту', () => {
    expect(checkMeter(1000, 1100, 1000).warning).toBeUndefined()
    expect(checkMeter(900, 1100, 1000).warning).toMatch(/Ескерту/)
    expect(checkMeter(1050, 1100, 1000).warning).toMatch(/Ескерту/)
  })
})

describe('қарыздарды іздеу', () => {
  const rows = [
    mk({ full_name: 'Нұрлан Серікұлы', phone: '+7 701 123 45 67', car_number: '123 ABC 02', balance: 55000, total_debt: 70000, last_debt_date: '2026-12-09' }),
    mk({ full_name: 'Нұрлан Ахметов', phone: '8 702 555 00 11', car_number: '777 KZ 01', balance: 10000, total_debt: 10000, last_debt_date: '2026-12-01' }),
    mk({ full_name: 'Әлия Бекова', phone: null, car_number: null, balance: 0, total_debt: 5000, total_paid: 5000, last_debt_date: '2026-11-20' }),
  ]
  it('«Нұрлан» деп жазғанда барлық Нұрландар шығады', () => expect(searchCustomers(rows, 'Нұрлан')).toHaveLength(2))
  it('кіші әріппен және атының бір бөлігімен', () => {
    expect(searchCustomers(rows, 'нұрл')).toHaveLength(2)
    expect(searchCustomers(rows, 'серік')).toHaveLength(1)
    expect(searchCustomers(rows, 'әлия')).toHaveLength(1)
  })
  it('телефон бойынша (форматқа тәуелсіз)', () => {
    expect(searchCustomers(rows, '701123')).toHaveLength(1)
    expect(searchCustomers(rows, '+7 702')).toHaveLength(1)
  })
  it('көлік нөмірі бойынша', () => {
    expect(searchCustomers(rows, '777kz')).toHaveLength(1)
    expect(searchCustomers(rows, '123 abc')).toHaveLength(1)
  })
  it('бос іздеу барлығын қайтарады, табылмаса бос', () => {
    expect(searchCustomers(rows, '')).toHaveLength(3)
    expect(searchCustomers(rows, 'Жоқ адам')).toHaveLength(0)
  })
  it('сұрыптау: көп қарыз / соңғы / аты', () => {
    expect(sortCustomers(rows, 'balance')[0].full_name).toBe('Нұрлан Серікұлы')
    expect(sortCustomers(rows, 'recent')[1].full_name).toBe('Нұрлан Ахметов')
    expect(sortCustomers(rows, 'name')[0].full_name).toBe('Әлия Бекова')
  })
  it('төлем жағдайы', () => {
    expect(debtStatus(rows[0]).label).toBe('Жартылай төленген')
    expect(debtStatus(rows[1]).label).toBe('Қарызы бар')
    expect(debtStatus(rows[2]).label).toBe('Толық төленген')
  })
})

describe('қарыз тарихы (карточка)', () => {
  it('Нұрлан мысалы: қалған қарыз 55 000 ₸', () => {
    const l = buildLedger(
      [
        { id: 'a', debt_date: '2026-12-05', product_name: 'Дизель', liters: 100, amount: 40000 },
        { id: 'b', debt_date: '2026-12-06', product_name: 'АИ-92', liters: 80, amount: 20000 },
        { id: 'd', debt_date: '2026-12-09', product_name: 'Газ', liters: 100, amount: 10000 },
      ],
      [{ id: 'c', paid_at: '2026-12-08', amount: 15000, method: 'cash' }],
    )
    expect(l.map((x) => x.running)).toEqual([40000, 60000, 45000, 55000])
    expect(l[l.length - 1].running).toBe(55000)
  })
  it('100 000 − 30 000 = 70 000', () => {
    const l = buildLedger([{ id: 'a', debt_date: '2026-12-01', product_name: 'x', liters: 1, amount: 100000 }], [{ id: 'p', paid_at: '2026-12-02', amount: 30000, method: 'card' }])
    expect(l[1].running).toBe(70000)
  })
})

import { dailySections, periodSections, revenueByKind, cellText, comparisonSection, monthlySeriesSection } from '../src/lib/reports'
import type { Summary, Product } from '../src/lib/types'

const summary = (o: Partial<Summary> = {}): Summary => ({
  revenue: 70000, liters: 280, cogs: 51800, cash: 0, card: 0, debt_sales: 70000, gross_profit: 18200, other_income: 20000,
  expenses: 60000, expenses_by_category: { salary: 60000 }, net_profit: -21800, purchases_total: 220000, purchases_liters: 1000,
  debt_repaid: 45000, debt_repaid_cash: 15000, debt_repaid_card: 30000,
  by_product: [
    { product_id: 'a', code: 'ai92', name: 'АИ-92 бензині', kind: 'fuel', liters: 80, revenue: 20000, cogs: 16800, profit: 3200, purchased_liters: 0, purchased_total: 0 },
    { product_id: 'b', code: 'diesel', name: 'Дизель отыны', kind: 'fuel', liters: 100, revenue: 40000, cogs: 25000, profit: 15000, purchased_liters: 0, purchased_total: 0 },
    { product_id: 'c', code: 'gas', name: 'Автокөлік газы', kind: 'fuel', liters: 100, revenue: 10000, cogs: 10000, profit: 0, purchased_liters: 0, purchased_total: 0 },
    { product_id: 'o', code: 'oil-1', name: 'Mobil 5W-40', kind: 'oil', liters: 4, revenue: 8000, cogs: 6000, profit: 2000, purchased_liters: 0, purchased_total: 0 },
  ],
  by_dispenser: [{ dispenser_id: 'd1', number: 1, name: '1-колонка', product_id: 'a', liters: 80, revenue: 20000, cogs: 16800, profit: 3200, meter_liters: 80 }],
  ...o,
})

describe('есеп бөлімдері', () => {
  it('түрлер бойынша сатылым: бензин, солярка, газ, автомай', () => {
    const k = revenueByKind(summary())
    expect([k.ai92.revenue, k.diesel.revenue, k.gas.revenue, k.oil.revenue]).toEqual([20000, 40000, 10000, 8000])
  })
  it('күндік есепте барлық талап етілген жолдар бар', () => {
    const prods = [{ id: 'a', name: 'АИ-92 бензині', is_active: true }] as Product[]
    const secs = dailySections('2026-12-09', summary(), { a: 1900 }, prods, 55000)
    const labels = secs[0].rows.map((r) => r[0])
    for (const need of ['Жалпы сатылым', 'Бензин (АИ-92) сатылымы', 'Солярка (дизель) сатылымы', 'Газ сатылымы', 'Автомай сатылымы', 'Қолма-қол ақша', 'Kaspi / карта түсімі', 'Қарызға сатылым', 'Жалпы шығын', 'Жалпы пайда', 'Таза пайда'])
      expect(labels).toContain(need)
    expect(secs[0].title).toContain('09.12.2026')
    expect(cellText(secs[2].rows[0][1])).toContain('1 900')
  })
  it('таза пайда теріс болса қызыл реңк', () => {
    const secs = periodSections('Ай', summary())
    const net = secs[0].rows.find((r) => r[0] === 'Таза пайда')![1] as any
    expect(net.tone).toBe('loss')
  })
  it('жылмен салыстыру пайызы', () => {
    const sec = comparisonSection('2026', '2025', summary({ revenue: 150 }), summary({ revenue: 100 }))
    expect(cellText(sec.rows[0][3])).toBe('+50%')
  })
  it('айлық кесте жиыны қатарлар сомасына тең', () => {
    const pts = [1, 2, 3].map((i) => ({ bucket: `2026-0${i}-01`, revenue: i * 100, cogs: i * 60, liters: i, cash: 0, card: 0, debt_sales: 0, expenses: i * 10, other_income: 0, debt_repaid: 0 }))
    const sec = monthlySeriesSection('t', pts, ['а', 'б', 'в'])
    expect((sec.foot![2] as any).n).toBe(600)
    expect((sec.foot![5] as any).n).toBe(600 - 360 - 60)
  })
})
