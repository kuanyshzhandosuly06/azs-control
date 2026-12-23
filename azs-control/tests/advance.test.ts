import { describe, it, expect, beforeAll } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { makeDb, as, OWNER, STRANGER, num } from './helpers'

let db: PGlite
const q = (sql: string, p: any[] = []) => as(db, OWNER, sql, p)
let ai92: string
const bal = async (id: string) => num((await q('select balance from customer_balances where id=$1', [id]))[0].balance)
const debtSale = (date: string, liters: number, price: number, name: string, cust?: string) =>
  q(`select create_sale($1,$2,null,$3,$4,$5::jsonb,$6,$7,null,null,null,false) as id`, [date, ai92, liters, price, JSON.stringify([{ method: 'debt', amount: liters * price }]), cust ?? null, name])

beforeAll(async () => {
  db = await makeDb()
  ai92 = (await q(`select id from products where code='ai92'`))[0].id
  await q(`select set_opening_stock($1, 5000, 200)`, [ai92])
})

describe('Сдача / артық төленген ақша', () => {
  let cust: string, advId: string
  it('қарызы жоқ клиентке артық ақша қабылдау: карточка ашылады, касса артады, сатылым болмайды', async () => {
    advId = (await q(`select create_customer_advance('Айдар Сдача', 500, '2026-12-10', 'cash') as id`))[0].id
    cust = (await q(`select id from customers where full_name='Айдар Сдача'`))[0].id
    expect(await bal(cust)).toBe(-500)
    const cash = (await q(`select cash_balance('2026-12-31') as c`))[0].c
    expect(num(cash.cash)).toBe(500)
    const rep = (await q(`select report_summary('2026-12-10','2026-12-10') as r`))[0].r
    expect(num(rep.revenue)).toBe(0)
    expect(num(rep.advances)).toBe(500)
    expect(num(rep.debt_repaid)).toBe(0)
    expect(num((await q(`select credit_as_of('2026-12-31') as c`))[0].c)).toBe(500)
    expect(num((await q(`select debt_as_of('2026-12-31') as c`))[0].c)).toBe(0)
  })
  it('келесі қарызға сатылым артық ақшаны автоматты азайтады', async () => {
    await debtSale('2026-12-11', 40, 250, 'Айдар Сдача', cust) // 10 000
    expect(await bal(cust)).toBe(9500)
    expect(num((await q(`select debt_as_of('2026-12-31') as c`))[0].c)).toBe(9500)
    expect(num((await q(`select credit_as_of('2026-12-31') as c`))[0].c)).toBe(0)
  })
  it('қалған қарыздан артық кәдімгі төлем қабылданбайды (артық ақша басқа әрекетпен)', async () => {
    await expect(q(`select create_debt_payment($1,'2026-12-12',9501,'cash')`, [cust])).rejects.toThrow(/артық/)
    await q(`select create_debt_payment($1,'2026-12-12',9500,'cash')`, [cust])
    expect(await bal(cust)).toBe(0)
  })
  it('бір адамның артық ақшасы басқа адамның қарызын жаппайды', async () => {
    const other = (await debtSale('2026-12-12', 20, 250, 'Басқа Адам'))[0].id
    expect(other).toBeTruthy()
    await q(`select create_customer_advance('Үшінші', 3000, '2026-12-12', 'card')`)
    expect(num((await q(`select debt_as_of('2026-12-31') as c`))[0].c)).toBe(5000)
    expect(num((await q(`select credit_as_of('2026-12-31') as c`))[0].c)).toBe(3000)
  })
  it('артық ақшаны жойғанда кассадан да алынады', async () => {
    const before = num((await q(`select cash_balance('2026-12-31') as c`))[0].c.cash)
    await q('select delete_debt_payment($1)', [advId])
    expect(num((await q(`select cash_balance('2026-12-31') as c`))[0].c.cash)).toBe(before - 500)
    expect(await bal(cust)).toBe(500) // 10 000 қарыз − 9 500 төлем
  })
  it('сатылымды жойғанда артық ақша қалса, қате болмайды (алдын ала төлем қалады)', async () => {
    const c2 = (await q(`select id from customers where full_name='Үшінші'`))[0].id
    const s = (await debtSale('2026-12-13', 10, 250, 'Үшінші', c2))[0].id
    expect(await bal(c2)).toBe(-500)
    await q('select delete_sale($1)', [s])
    expect(await bal(c2)).toBe(-3000)
  })
  it('нақты төлемдер қарыздан артық болып кетсе (сатылымды жою), әлі де қате береді', async () => {
    const c3 = (await debtSale('2026-12-14', 10, 250, 'Төртінші'))[0].id
    const cust3 = (await q(`select customer_id from sales where id=$1`, [c3]))[0].customer_id
    await q(`select create_debt_payment($1,'2026-12-14',2500,'cash')`, [cust3])
    await expect(q('select delete_sale($1)', [c3])).rejects.toThrow(/артық болып кетеді/)
  })
  it('бөтен адам шақыра алмайды; теріс сома қабылданбайды', async () => {
    await expect(as(db, STRANGER, `select create_customer_advance('x',1,'2026-12-10')`)).rejects.toThrow()
    await expect(q(`select create_customer_advance('x',0,'2026-12-10')`)).rejects.toThrow()
    await expect(q(`select create_customer_advance('',100,'2026-12-10')`)).rejects.toThrow(/аты/)
  })
  it('жабылған күнге артық ақша енгізуге болмайды', async () => {
    await q(`select close_day('2026-12-15')`)
    await expect(q(`select create_customer_advance('Айдар Сдача',100,'2026-12-15')`)).rejects.toThrow(/жабылған/)
  })
})
