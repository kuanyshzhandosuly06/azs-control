import { describe, it, expect, beforeAll } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { makeDb, as, OWNER, STRANGER, num } from './helpers'

let db: PGlite
const q = (sql: string, p: any[] = []) => as(db, OWNER, sql, p)
let ai92: string, diesel: string

const sale = async (date: string, product: string, liters: number, price: number, pay: { method: string; amount: number }[], name?: string, cust?: string) =>
  (await q(`select create_sale($1,$2,null,$3,$4,$5::jsonb,$6,$7,null,null,null,false) as id`, [date, product, liters, price, JSON.stringify(pay), cust ?? null, name ?? null]))[0].id as string

beforeAll(async () => {
  db = await makeDb()
  const p = await q('select id, code from products')
  ai92 = p.find((x: any) => x.code === 'ai92').id
  diesel = p.find((x: any) => x.code === 'diesel').id
  await q(`select set_opening_stock($1, 2000, 200)`, [ai92])
  await q(`select set_opening_stock($1, 1000, 300)`, [diesel])
})

describe('Қарыз мерзімі (FIFO)', () => {
  let cust: string
  it('ең ескі төленбеген қарыз күні: төлем алдымен ескі қарызды жабады', async () => {
    const s1 = await sale('2026-10-01', ai92, 40, 250, [{ method: 'debt', amount: 10000 }], 'Мерзім Тест')
    cust = (await q('select customer_id from sales where id=$1', [s1]))[0].customer_id
    await sale('2026-11-15', ai92, 40, 250, [{ method: 'debt', amount: 10000 }], undefined, cust)
    let b = (await q('select *, oldest_unpaid_date::text as oud from customer_balances where id=$1', [cust]))[0]
    expect(b.oud).toBe('2026-10-01')
    await q(`select create_debt_payment($1,'2026-11-20',10000,'cash')`, [cust])
    b = (await q('select *, oldest_unpaid_date::text as oud from customer_balances where id=$1', [cust]))[0]
    expect(num(b.balance)).toBe(10000)
    expect(b.oud).toBe('2026-11-15')
  })
  it('қарызы жоқ адамда ең ескі күн бос', async () => {
    await q(`select create_debt_payment($1,'2026-11-21',10000,'card')`, [cust])
    const b = (await q('select *, oldest_unpaid_date::text as oud from customer_balances where id=$1', [cust]))[0]
    expect(num(b.balance)).toBe(0)
    expect(b.oldest_unpaid_date).toBeNull()
  })
})

describe('Күнді жабу', () => {
  it('жабылған күнге сатылым, шығын, төлем енгізуге болмайды', async () => {
    await sale('2026-12-01', ai92, 10, 250, [{ method: 'cash', amount: 2500 }])
    await q(`select close_day('2026-12-01', 'Тексеру')`)
    await expect(sale('2026-12-01', ai92, 5, 250, [{ method: 'cash', amount: 1250 }])).rejects.toThrow(/жабылған/)
    await expect(q(`select create_expense('Жарық', 1000, '2026-12-01', 'electricity')`)).rejects.toThrow(/жабылған/)
    await expect(q(`select create_purchase('2026-12-01', $1, 10, 200)`, [ai92])).rejects.toThrow(/жабылған/)
  })
  it('жабылған күннің сатылымын өзгерту/жою мүмкін емес; басқа күн жұмыс істейді', async () => {
    const id = (await q(`select id from sales where sale_date='2026-12-01'`))[0].id
    await expect(q('select delete_sale($1)', [id])).rejects.toThrow(/жабылған/)
    await expect(sale('2026-12-02', ai92, 5, 250, [{ method: 'cash', amount: 1250 }])).resolves.toBeTruthy()
  })
  it('сатылымды жабылған күнге көшіру де тыйым', async () => {
    const id = await sale('2026-12-02', ai92, 5, 250, [{ method: 'cash', amount: 1250 }])
    await expect(q(`select update_sale($1,'2026-12-01',$2,null,5,250,'[{"method":"cash","amount":1250}]'::jsonb,null,null,null,null,null,false)`, [id, ai92])).rejects.toThrow()
  })
  it('қайта ашқан соң өзгертуге болады; болашақ күнді жабуға болмайды', async () => {
    await q(`select reopen_day('2026-12-01')`)
    await expect(sale('2026-12-01', ai92, 5, 250, [{ method: 'cash', amount: 1250 }])).resolves.toBeTruthy()
    await expect(q(`select close_day('2099-01-01')`)).rejects.toThrow(/Болашақ/)
  })
})

describe('Ауысымдар', () => {
  let sid: string
  it('ауысым ашу: бір уақытта тек бір ашық ауысым', async () => {
    sid = (await q(`select start_shift('Асхат', 5000) as id`))[0].id
    await expect(q(`select start_shift('Басқа', 0)`)).rejects.toThrow(/Ашық ауысым/)
  })
  it('жабу: күтілген касса = бастапқы + қолма-қол кіріс − шығыс; айырма есептеледі', async () => {
    await sale('2026-12-03', ai92, 20, 250, [{ method: 'cash', amount: 3000 }, { method: 'card', amount: 2000 }])
    await q(`select create_expense('Тасымал', 1000, '2026-12-03', 'transport')`)
    const r = (await q(`select end_shift($1, 6500, 'тест') as r`, [sid]))[0].r
    expect(num(r.expected)).toBe(5000 + 3000 - 1000)
    expect(num(r.difference)).toBe(-500)
    expect(num(r.sales_total)).toBe(5000)
    expect(num(r.sales_liters)).toBe(20)
    const row = (await q('select * from shifts where id=$1', [sid]))[0]
    expect(num(row.difference)).toBe(-500)
    expect(row.ended_at).not.toBeNull()
  })
  it('жабылған ауысымды қайта жабуға болмайды', async () => {
    await expect(q(`select end_shift($1, 1, null)`, [sid])).rejects.toThrow(/табылмады/)
  })
})

describe('Қойма өлшемі', () => {
  it('нақты өлшем мен жүйе қалдығының айырмасы', async () => {
    const sys = num((await q(`select balance from stock_as_of('2026-12-10') where product_id=$1`, [diesel]))[0].balance)
    expect(sys).toBe(1000)
    const id = (await q(`select add_stock_check($1,'2026-12-10',985,'өлшеуіш') as id`, [diesel]))[0].id
    const r = (await q('select * from stock_checks where id=$1', [id]))[0]
    expect([num(r.system_qty), num(r.measured_qty), num(r.diff_qty)]).toEqual([1000, 985, -15])
  })
  it('теріс өлшем қабылданбайды', async () => {
    await expect(q(`select add_stock_check($1,'2026-12-10',-1)`, [diesel])).rejects.toThrow()
  })
})

describe('Қойма болжамы', () => {
  it('орташа тәуліктік сатылым және қанша күнге жететіні', async () => {
    const f = await q(`select * from stock_forecast('2026-12-14')`)
    const d = f.find((x: any) => x.product_id === ai92)
    expect(num(d.avg_daily)).toBeGreaterThan(0)
    expect(num(d.days_left)).toBeGreaterThan(0)
    const g = f.find((x: any) => x.product_id === diesel)
    expect(num(g.avg_daily)).toBe(0)
    expect(g.days_left).toBeNull()
  })
})

describe('Баптаулар және қауіпсіздік', () => {
  it('әдепкі баптаулар бар; иесі өзгерте алады', async () => {
    const r = await q(`select key, value from app_settings order by key`)
    expect(r.map((x: any) => x.key)).toEqual(['lock_minutes', 'monthly_goal', 'overdue_days'])
    await q(`update app_settings set value='5000000'::jsonb where key='monthly_goal'`)
    expect(num((await q(`select value from app_settings where key='monthly_goal'`))[0].value)).toBe(5000000)
  })
  it('бөтен адам жаңа кестелерді көре алмайды және RPC шақыра алмайды', async () => {
    const o = (t: string) => as(db, STRANGER, `select * from ${t}`)
    for (const t of ['shifts', 'day_closures', 'stock_checks', 'app_settings']) expect(await o(t)).toHaveLength(0)
    await expect(as(db, STRANGER, `select close_day('2026-12-01')`)).rejects.toThrow()
    await expect(as(db, STRANGER, `select start_shift('x',0)`)).rejects.toThrow()
  })
  it('иесі жаңа қаржы кестелеріне тікелей жаза алмайды', async () => {
    await expect(q(`insert into day_closures(day) values ('2026-12-20')`)).rejects.toThrow()
    await expect(q(`insert into shifts(operator) values ('x')`)).rejects.toThrow()
    await expect(q(`insert into stock_checks(check_date, product_id, measured_qty, system_qty) values ('2026-12-01',$1,1,1)`, [ai92])).rejects.toThrow()
  })
  it('көшірмеде жаңа кестелер бар', async () => {
    const b = (await q(`select export_backup() as b`))[0].b
    for (const k of ['app_settings', 'shifts', 'day_closures', 'stock_checks']) expect(Array.isArray(b[k])).toBe(true)
  })
})
