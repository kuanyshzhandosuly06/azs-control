import { describe, it, expect, beforeAll } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { makeDb, as, OWNER, STRANGER, num } from './helpers'

let db: PGlite
const q = (sql: string, p: any[] = []) => as(db, OWNER, sql, p)
let ai92: string, diesel: string, gas: string
const stock = async (id: string) => num((await q('select balance from inventory where product_id=$1', [id]))[0].balance)

beforeAll(async () => {
  db = await makeDb()
  const p = await q('select id, code from products')
  ai92 = p.find((x: any) => x.code === 'ai92').id; diesel = p.find((x: any) => x.code === 'diesel').id; gas = p.find((x: any) => x.code === 'gas').id
  await q(`select set_opening_stock($1, 1000, 200)`, [ai92]); await q(`select set_opening_stock($1, 1000, 300)`, [diesel]); await q(`select set_opening_stock($1, 1000, 80)`, [gas])
})

describe('Бір күнде бірнеше адамға қарыз', () => {
  it('6 адам бірден: сатылым, қойма және карточкалар дұрыс жаңарады; касса өзгермейді', async () => {
    const rows = [
      { name: 'Нұрлан', product_id: diesel, liters: 100, price: 400 },
      { name: 'Асхат', product_id: ai92, liters: 40, price: 250 },
      { name: 'Берік', product_id: gas, liters: 50, price: 100 },
      { name: 'Данияр', product_id: ai92, liters: 20, price: 250, phone: '+7 701 111 22 33' },
      { name: 'Ержан', product_id: diesel, liters: 10, price: 400 },
      { name: 'Нұрлан', product_id: ai92, liters: 10, price: 250 }, // сол адам тағы: бір карточка
    ]
    const n = (await q(`select create_debt_batch('2026-12-10', $1::jsonb) as n`, [JSON.stringify(rows)]))[0].n
    expect(n).toBe(6)
    expect((await q('select count(*)::int c from customers'))[0].c).toBe(5)
    const nur = (await q(`select * from customer_balances where full_name='Нұрлан'`))[0]
    expect(num(nur.balance)).toBe(40000 + 2500)
    expect(await stock(diesel)).toBe(890)
    expect(await stock(ai92)).toBe(930)
    expect((await q(`select count(*)::int c from cash_transactions where source_type='sale'`))[0].c).toBe(0)
    const rep = (await q(`select report_summary('2026-12-10','2026-12-10') as r`))[0].r
    expect(num(rep.debt_sales)).toBe(40000 + 10000 + 5000 + 5000 + 4000 + 2500)
  })
  it('біреуі қате болса, бәрі кері қайтады (ештеңе сақталмайды)', async () => {
    const before = (await q('select count(*)::int c from sales'))[0].c
    const rows = [{ name: 'Жаңа Адам', product_id: ai92, liters: 5, price: 250 }, { name: '', product_id: ai92, liters: 5, price: 250 }]
    await expect(q(`select create_debt_batch('2026-12-11', $1::jsonb)`, [JSON.stringify(rows)])).rejects.toThrow(/2 жол/)
    expect((await q('select count(*)::int c from sales'))[0].c).toBe(before)
    expect((await q(`select count(*)::int c from customers where full_name='Жаңа Адам'`))[0].c).toBe(0)
  })
  it('қойма жетпесе қате береді', async () => {
    await expect(q(`select create_debt_batch('2026-12-11', $1::jsonb)`, [JSON.stringify([{ name: 'Х', product_id: gas, liters: 99999, price: 100 }])])).rejects.toThrow()
  })
})

describe('Бұрынғы қарыз (тек сома)', () => {
  let cust: string, debtId: string
  it('сомасын ғана енгізу: қойма мен касса өзгермейді, сатылым болмайды', async () => {
    const d0 = await stock(ai92)
    debtId = (await q(`select create_manual_debt('Қасым', 120000, '2026-11-01') as id`))[0].id
    cust = (await q(`select id from customers where full_name='Қасым'`))[0].id
    const b = (await q('select * from customer_balances where id=$1', [cust]))[0]
    expect(num(b.balance)).toBe(120000)
    expect(await stock(ai92)).toBe(d0)
    const rep = (await q(`select report_summary('2026-11-01','2026-11-30') as r`))[0].r
    expect(num(rep.revenue)).toBe(0)
    expect(num(rep.debt_sales)).toBe(0)
    expect(num((await q(`select debt_as_of('2026-11-30') as d`))[0].d)).toBe(120000)
  })
  it('пакетте араласқан: сатылым да, бұрынғы қарыз да; төлем FIFO бойынша бұрынғыны жабады', async () => {
    await q(`select create_debt_batch('2026-12-12', $1::jsonb)`, [JSON.stringify([{ name: 'Қасым', customer_id: cust, product_id: ai92, liters: 10, price: 250 }, { name: 'Жомарт', amount: 30000, note: 'өткен жылдан' }])])
    await q(`select create_debt_payment($1,'2026-12-13',120000,'cash')`, [cust])
    const b = (await q(`select *, oldest_unpaid_date::text as oud from customer_balances where id=$1`, [cust]))[0]
    expect(num(b.balance)).toBe(2500)
    expect(b.oud).toBe('2026-12-12')
  })
  it('бұрынғы қарызды жоюға болады, бірақ төлем қарыздан артық болып қалса, болмайды', async () => {
    await expect(q('select delete_manual_debt($1)', [debtId])).rejects.toThrow(/төлеген/)
    const jom = (await q(`select id from customers where full_name='Жомарт'`))[0].id
    const jd = (await q('select id from customer_debts where customer_id=$1', [jom]))[0].id
    await q('select delete_manual_debt($1)', [jd])
    expect(num((await q('select balance from customer_balances where id=$1', [jom]))[0].balance)).toBe(0)
  })
  it('сатылымның қарызын осы функциямен жоюға болмайды', async () => {
    const id = (await q(`select id from customer_debts where sale_id is not null limit 1`))[0].id
    await expect(q('select delete_manual_debt($1)', [id])).rejects.toThrow(/табылмады/)
  })
  it('жабылған күнге бұрынғы қарыз енгізуге болмайды', async () => {
    await q(`select close_day('2026-12-14')`)
    await expect(q(`select create_manual_debt('Қасым', 100, '2026-12-14')`)).rejects.toThrow(/жабылған/)
  })
})

describe('Ортақ касса', () => {
  it('барлық колонканың түсімі бір кассада: түсім − шығыс', async () => {
    await q(`select create_sale('2026-12-15',$1,null,10,250,'[{"method":"cash","amount":1500},{"method":"card","amount":1000}]'::jsonb,null,null,null,null,null,false)`, [ai92])
    await q(`select create_sale('2026-12-15',$1,null,10,400,'[{"method":"cash","amount":4000}]'::jsonb,null,null,null,null,null,false)`, [diesel])
    await q(`select create_expense('Тасымал', 1000, '2026-12-15', 'transport')`)
    const c = (await q(`select cash_balance('2026-12-31') as c`))[0].c
    expect([num(c.cash), num(c.card)]).toEqual([1500 + 4000 + 120000 - 1000 - 0, 1000].map((x, i) => (i === 0 ? 1500 + 4000 + 120000 - 1000 : x)))
  })
  it('бөтен адам шақыра алмайды', async () => {
    await expect(as(db, STRANGER, `select create_debt_batch('2026-12-16','[]'::jsonb)`)).rejects.toThrow()
    await expect(as(db, STRANGER, `select create_manual_debt('x',1,'2026-12-16')`)).rejects.toThrow()
  })
})
