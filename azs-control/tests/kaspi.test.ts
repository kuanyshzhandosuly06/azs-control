import { describe, it, expect } from 'vitest'
import { as, makeDb, OWNER, STRANGER } from './helpers'
import { detectColumns, findHeader, parseAmount, parseDateTime, toRows } from '../src/lib/kaspi'

describe('Kaspi есебін оқу', () => {
  it('бағандарды табады (орысша/қазақша тақырып)', () => {
    expect(detectColumns(['Дата и время', 'Номер операции', 'Сумма', 'Статус', 'Описание'])).toEqual({ date: 0, amount: 2, status: 3, ref: 1, note: 4 })
    expect(findHeader([['Есеп'], [], ['Күні', 'Сома']])).toBe(2)
  })
  it('сома мен күнді оқиды', () => {
    expect(parseAmount('12 500,50 ₸')).toBe(12500.5)
    expect(parseAmount('1,250.75')).toBe(1250.75)
    expect(parseAmount('abc')).toBeNaN()
    expect(parseDateTime('24.12.2026 14:05:09')).toBe('2026-12-24 14:05:09')
    expect(parseDateTime('2026-12-24T09:30')).toBe('2026-12-24 09:30:00')
    expect(parseDateTime(new Date(2026, 11, 24, 8, 1, 2))).toBe('2026-12-24 08:01:02')
    expect(parseDateTime('жоқ')).toBeNull()
  })
  it('қайтарылған/қате жолдарды және қайталанған бірдей төлемдерді дұрыс өңдейді', () => {
    const col = { date: 0, amount: 1, status: 2, ref: -1, note: -1 }
    const r = toRows([['24.12.2026 10:00', '5000', 'Успешно'], ['24.12.2026 10:00', '5000', 'Успешно'], ['24.12.2026 10:05', '3000', 'Отменен'], ['xxx', '100', '']], col)
    expect(r.rows.length).toBe(2); expect(r.skipped).toBe(2)
    expect(new Set(r.rows.map((x) => x.key)).size).toBe(2)
    expect(toRows([['24.12.2026 10:00', '5000', 'Успешно'], ['24.12.2026 10:00', '5000', 'Успешно']], col).rows.map((x) => x.key)).toEqual(r.rows.map((x) => x.key))
  })
})

describe('import_kaspi', () => {
  it('қосады, қайталамайды, тек иесі', async () => {
    const db = await makeDb()
    await db.exec(`update profiles set role='owner' where id='${OWNER}'`)
    const rows = [{ key: 'r:1', paid_at: '2026-12-24 10:00:00', amount: 5000, ref: '1' }, { key: 'r:2', paid_at: '2026-12-24 11:00:00', amount: 2500.5, ref: '2' }]
    const a = (await as(db, OWNER, `select import_kaspi($1::jsonb) as r`, [JSON.stringify(rows)]))[0].r
    expect(a).toEqual({ added: 2, skipped: 0 })
    const b = (await as(db, OWNER, `select import_kaspi($1::jsonb) as r`, [JSON.stringify(rows)]))[0].r
    expect(b).toEqual({ added: 0, skipped: 2 })
    expect(Number((await as(db, OWNER, `select sum(amount) s from kaspi_payments where pay_date='2026-12-24'`))[0].s)).toBe(7500.5)
    await expect(as(db, STRANGER, `select import_kaspi('[]'::jsonb)`)).rejects.toThrow()
    expect((await as(db, STRANGER, `select count(*)::int c from kaspi_payments`))[0].c).toBe(0)
    await expect(as(db, OWNER, `select import_kaspi('{}'::jsonb)`)).rejects.toThrow()
    expect((await as(db, OWNER, `select delete_kaspi_day('2026-12-24') n`))[0].n).toBe(2)
  })
})
