import { describe, it, expect, beforeAll } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { makeDb, as, OWNER, STRANGER, num } from './helpers'

let db: PGlite
const q = (sql: string, p: any[] = []) => as(db, OWNER, sql, p)
let ai92: string, diesel: string, gas: string, d1: string, d2: string, d3: string

async function sale(args: {
  date: string; product: string; liters: number; price: number; pay: { method: string; amount: number }[]
  name?: string; customer?: string | null; dispenser?: string | null; allowNeg?: boolean
}) {
  const r = await q(
    `select create_sale($1,$2,$3,$4,$5,$6::jsonb,$7,$8,null,null,null,$9) as id`,
    [args.date, args.product, args.dispenser ?? null, args.liters, args.price, JSON.stringify(args.pay),
     args.customer ?? null, args.name ?? null, args.allowNeg ?? false],
  )
  return r[0].id as string
}
const stock = async (id: string) => num((await q('select balance from inventory where product_id=$1', [id]))[0].balance)

beforeAll(async () => {
  db = await makeDb()
  const p = await q('select id, code from products')
  ai92 = p.find((x: any) => x.code === 'ai92').id
  diesel = p.find((x: any) => x.code === 'diesel').id
  gas = p.find((x: any) => x.code === 'gas').id
  const d = await q('select id, number from dispensers')
  d1 = d.find((x: any) => x.number === 1).id
  d2 = d.find((x: any) => x.number === 2).id
  d3 = d.find((x: any) => x.number === 3).id
})

describe('Бастапқы деректер', () => {
  it('3 жанармай, 3 колонка және қойма жолдары бар', async () => {
    expect((await q('select count(*)::int c from products where kind=\'fuel\''))[0].c).toBe(3)
    expect((await q('select count(*)::int c from dispensers'))[0].c).toBe(3)
    expect((await q('select count(*)::int c from inventory'))[0].c).toBe(3)
    const m = await q('select d.number, p.code from dispensers d join products p on p.id=d.product_id order by d.number')
    expect(m.map((x: any) => x.code)).toEqual(['ai92', 'diesel', 'gas'])
  })
  it('бірінші пайдаланушы ғана OWNER болады', async () => {
    const r = await db.query<any>('select id from profiles')
    expect(r.rows).toHaveLength(1)
    expect(r.rows[0].id).toBe(OWNER)
  })
})

describe('Қауіпсіздік', () => {
  it('бөтен адам ешқандай деректі көре алмайды', async () => {
    expect(await as(db, STRANGER, 'select * from products')).toHaveLength(0)
    expect(await as(db, STRANGER, 'select * from customer_balances')).toHaveLength(0)
  })
  it('бөтен адам RPC арқылы жаза алмайды', async () => {
    await expect(as(db, STRANGER, `select create_expense('x', 100, '2026-12-01', 'other')`)).rejects.toThrow(/Рұқсат жоқ/)
    await expect(as(db, null, `select create_expense('x', 100, '2026-12-01', 'other')`)).rejects.toThrow(/Рұқсат жоқ/)
  })
  it('иесі де қаржы кестелеріне тікелей жаза алмайды', async () => {
    await expect(q(`insert into sales (sale_date, product_id, liters, price, total) values ('2026-12-01', '${ai92}', 1, 1, 1)`)).rejects.toThrow()
    await expect(q(`update inventory set opening_qty = 999999`)).rejects.toThrow()
    await expect(q(`delete from audit_logs`)).rejects.toThrow()
  })
})

describe('Жанармай сатып алу және қойма', () => {
  it('бастапқы қалдық + келген көлем; орташа өзіндік құн', async () => {
    await q(`select set_opening_stock($1, 1000, 200)`, [ai92])
    expect(await stock(ai92)).toBe(1000)
    // 1000 л × 200 бар; 1000 л × 220 сатып аламыз -> орташа 210
    await q(`select create_purchase('2026-12-01', $1, 1000, 220, 'Жеткізуші', null)`, [ai92])
    expect(await stock(ai92)).toBe(2000)
    const p = (await q('select cost_price, purchase_price from products where id=$1', [ai92]))[0]
    expect(num(p.cost_price)).toBe(210)
    expect(num(p.purchase_price)).toBe(220)
    const inv = (await q('select * from inventory where product_id=$1', [ai92]))[0]
    expect([num(inv.opening_qty), num(inv.received_qty), num(inv.sold_qty), num(inv.adjustment_qty)]).toEqual([1000, 1000, 0, 0])
    const cash = await q(`select * from cash_transactions where source_type='purchase'`)
    expect(cash).toHaveLength(1)
    expect(num(cash[0].amount)).toBe(220000)
  })
  it('дизельге де қойма толтырамыз', async () => {
    await q(`select set_opening_stock($1, 500, 250)`, [diesel])
    await q(`select set_opening_stock($1, 300, 100)`, [gas])
  })
  it('түзету қалдықты азайтады: Соңғы = Бастапқы + Келген − Сатылған − Түзету', async () => {
    await q(`select adjust_inventory($1, 10, '2026-12-02', 'ағып кету')`, [gas])
    const inv = (await q('select * from inventory where product_id=$1', [gas]))[0]
    expect(num(inv.balance)).toBe(290)
    expect(num(inv.adjustment_qty)).toBe(10)
  })
})

describe('Сатылым', () => {
  let saleId: string
  it('100 л × 250 ₸ = 25 000 ₸; көп төлем түрі; қарыз клиенті автоматты ашылады', async () => {
    saleId = await sale({
      date: '2026-12-05', product: ai92, liters: 100, price: 250,
      pay: [{ method: 'cash', amount: 10000 }, { method: 'card', amount: 5000 }, { method: 'debt', amount: 10000 }],
      name: 'Нұрлан Серікұлы',
    })
    const s = (await q('select * from sales where id=$1', [saleId]))[0]
    expect(num(s.total)).toBe(25000)
    expect(s.dispenser_id).toBe(d1) // колонка автоматты таңдалды
    expect(num(s.cost_price)).toBe(210)
    expect(await stock(ai92)).toBe(1900)
    const tx = await q(`select method, amount from cash_transactions where source_type='sale' and ref_id=$1 order by method`, [saleId])
    expect(tx.map((t: any) => [t.method, num(t.amount)])).toEqual([['card', 5000], ['cash', 10000]])
    const debts = await q('select * from customer_debts')
    expect(debts).toHaveLength(1)
    expect(num(debts[0].amount)).toBe(10000)
    expect(num(debts[0].liters)).toBe(40)
  })
  it('төлем сомасы жалпы сомаға тең болмаса қате береді және ештеңе сақталмайды', async () => {
    await expect(sale({ date: '2026-12-05', product: ai92, liters: 10, price: 250, pay: [{ method: 'cash', amount: 2000 }] }))
      .rejects.toThrow(/тең болуы керек/)
    expect(await stock(ai92)).toBe(1900)
  })
  it('қарызға сатуда аты міндетті', async () => {
    await expect(sale({ date: '2026-12-05', product: ai92, liters: 10, price: 250, pay: [{ method: 'debt', amount: 2500 }] }))
      .rejects.toThrow(/аты-жөнін/)
  })
  it('қойма жеткіліксіз болса тоқтатады, бірақ ескертуден кейін рұқсат беруге болады', async () => {
    await expect(sale({ date: '2026-12-05', product: gas, liters: 400, price: 100, pay: [{ method: 'cash', amount: 40000 }] }))
      .rejects.toThrow(/жеткіліксіз/)
    expect(await stock(gas)).toBe(290)
  })
  it('колонка басқа жанармайға сәйкес келмесе қате', async () => {
    await expect(sale({ date: '2026-12-05', product: ai92, liters: 1, price: 250, dispenser: d2, pay: [{ method: 'cash', amount: 250 }] }))
      .rejects.toThrow(/сәйкес емес/)
  })
  it('сатылымды өзгерту: қойма, касса, қарыз қайта есептеледі', async () => {
    await q(`select update_sale($1,'2026-12-05',$2,null,50,250,$3::jsonb,null,'Нұрлан Серікұлы')`,
      [saleId, ai92, JSON.stringify([{ method: 'cash', amount: 12500 }])])
    expect(await stock(ai92)).toBe(1950)
    expect(await q('select * from customer_debts')).toHaveLength(0)
    const tx = await q(`select sum(amount) s from cash_transactions where source_type='sale' and ref_id=$1`, [saleId])
    expect(num(tx[0].s)).toBe(12500)
    expect((await q('select count(*)::int c from sales'))[0].c).toBe(1)
  })
  it('сатылымды жою: қойма қайтады, касса мен қарыз тазаланады', async () => {
    await q('select delete_sale($1)', [saleId])
    expect(await stock(ai92)).toBe(2000)
    expect((await q('select count(*)::int c from cash_transactions where source_type=\'sale\''))[0].c).toBe(0)
    expect((await q('select count(*)::int c from sale_payments'))[0].c).toBe(0)
  })
})

describe('Қарыздар және қарыз қайтару', () => {
  let cust: string
  it('сол аты бар клиент қайталанбайды: бұрынғы карточка қолданылады', async () => {
    const a = await sale({ date: '2026-12-05', product: diesel, liters: 1, price: 400, pay: [{ method: 'debt', amount: 400 }], name: 'Асылбек' })
    const b = await sale({ date: '2026-12-05', product: diesel, liters: 1, price: 400, pay: [{ method: 'debt', amount: 400 }], name: ' асылбек ' })
    const ca = (await q('select customer_id from sales where id=$1', [a]))[0].customer_id
    const cb = (await q('select customer_id from sales where id=$1', [b]))[0].customer_id
    expect(ca).toBe(cb)
    await q('select delete_sale($1)', [a]); await q('select delete_sale($1)', [b])
    await q('delete from customers where id=$1', [ca])
  })
  it('бір адамның бірнеше қарызы бір карточкаға қосылады (Нұрлан мысалы: 55 000 ₸)', async () => {
    // Нұрлан: 5.12 — 40 000 солярка, 6.12 — 20 000 бензин, 8.12 — 15 000 төледі, 9.12 — 10 000 газ
    const s1 = await sale({ date: '2026-12-05', product: diesel, liters: 100, price: 400, pay: [{ method: 'debt', amount: 40000 }], name: 'Нұрлан Серікұлы' })
    cust = (await q('select customer_id from sales where id=$1', [s1]))[0].customer_id
    await sale({ date: '2026-12-06', product: ai92, liters: 80, price: 250, pay: [{ method: 'debt', amount: 20000 }], customer: cust })
    await q(`select create_debt_payment($1,'2026-12-08',15000,'cash')`, [cust])
    await sale({ date: '2026-12-09', product: gas, liters: 100, price: 100, pay: [{ method: 'debt', amount: 10000 }], customer: cust })
    const b = (await q('select * from customer_balances where id=$1', [cust]))[0]
    expect(num(b.total_debt)).toBe(70000)
    expect(num(b.total_paid)).toBe(15000)
    expect(num(b.balance)).toBe(55000)
    expect((await q('select count(*)::int c from customers'))[0].c).toBe(1)
  })
  it('жартылай төлем қалған қарызды азайтады; төлем сатылым болып есептелмейді', async () => {
    const before = (await q(`select report_summary('2026-12-01','2026-12-31') as r`))[0].r
    await q(`select create_debt_payment($1,'2026-12-09',30000,'card')`, [cust])
    const after = (await q(`select report_summary('2026-12-01','2026-12-31') as r`))[0].r
    expect(num((await q('select balance from customer_balances where id=$1', [cust]))[0].balance)).toBe(25000)
    expect(num(after.revenue)).toBe(num(before.revenue))
    expect(num(after.net_profit)).toBe(num(before.net_profit))
    expect(num(after.debt_repaid)).toBe(45000)
    expect(num(after.debt_repaid_card)).toBe(30000)
  })
  it('қарыздан артық төлеуге болмайды; толық төлеуден кейін тарих сақталады', async () => {
    await expect(q(`select create_debt_payment($1,'2026-12-09',25001,'cash')`, [cust])).rejects.toThrow(/артық/)
    await q(`select create_debt_payment($1,'2026-12-09',25000,'cash')`, [cust])
    const b = (await q('select * from customer_balances where id=$1', [cust]))[0]
    expect(num(b.balance)).toBe(0)
    expect((await q('select count(*)::int c from customer_debts where customer_id=$1', [cust]))[0].c).toBe(3)
    expect((await q('select count(*)::int c from debt_payments where customer_id=$1', [cust]))[0].c).toBe(3)
  })
  it('төленген қарызы бар сатылымды жоюға болмайды', async () => {
    const s = (await q(`select id from sales where customer_id=$1 order by sale_date limit 1`, [cust]))[0].id
    await expect(q('select delete_sale($1)', [s])).rejects.toThrow(/артық болып кетеді/)
    expect((await q('select count(*)::int c from sales where id=$1', [s]))[0].c).toBe(1)
  })
  it('төлемді жойып, қарызды қалпына келтіруге болады', async () => {
    const p = (await q(`select id from debt_payments where customer_id=$1 order by created_at desc limit 1`, [cust]))[0].id
    await q('select delete_debt_payment($1)', [p])
    expect(num((await q('select balance from customer_balances where id=$1', [cust]))[0].balance)).toBe(25000)
  })
})

describe('Колонка есептегіші', () => {
  it('Сатылған литр = Соңғы − Бастапқы', async () => {
    await q(`select add_meter_reading($1,'2026-12-05',1000,1180.5)`, [d1])
    const r = (await q('select liters from dispenser_readings where dispenser_id=$1', [d1]))[0]
    expect(num(r.liters)).toBe(180.5)
    expect(num((await q('select meter_last from dispensers where id=$1', [d1]))[0].meter_last)).toBe(1180.5)
  })
  it('азайып кеткен көрсеткіш қабылданбайды', async () => {
    await expect(q(`select add_meter_reading($1,'2026-12-06',1180,1100)`, [d1])).rejects.toThrow(/кем болмауы/)
  })
  it('көрсеткішті жойғанда соңғы мән қайтады', async () => {
    const id = (await q('select add_meter_reading($1,\'2026-12-06\',1180.5,1300) as id', [d1]))[0].id
    expect(num((await q('select meter_last from dispensers where id=$1', [d1]))[0].meter_last)).toBe(1300)
    await q('select delete_meter_reading($1)', [id])
    expect(num((await q('select meter_last from dispensers where id=$1', [d1]))[0].meter_last)).toBe(1180.5)
  })
})

describe('Шығын, кіріс және есептер', () => {
  it('шығын мен басқа кіріс касса қозғалысын жасайды; өңдеу/жою дұрыс', async () => {
    const e = (await q(`select create_expense('Жалақы', 50000, '2026-12-07', 'salary', 'оператор', 'cash') as id`))[0].id
    await q(`select create_income('Дүкен жалдау', 20000, '2026-12-07', 'cash')`)
    await q(`select update_expense($1,'Жалақы (түзетілген)', 60000, '2026-12-07', 'salary', null, 'cash')`, [e])
    const t = await q(`select amount from cash_transactions where source_type='expense' and ref_id=$1`, [e])
    expect(t).toHaveLength(1)
    expect(num(t[0].amount)).toBe(60000)
    const e2 = (await q(`select create_expense('Электр', 5000, '2026-12-08', 'electricity') as id`))[0].id
    await q('select delete_expense($1)', [e2])
    expect((await q(`select count(*)::int c from cash_transactions where ref_id=$1`, [e2]))[0].c).toBe(0)
  })

  it('Таза пайда дұрыс формуламен: жанармай сатып алу екі рет есептелмейді', async () => {
    const r = (await q(`select report_summary('2026-12-01','2026-12-31') as r`))[0].r
    // Сатылымдар: дизель 100л×400 (кост 250) 40000, бензин 80×250 (кост 210) 20000, газ 100×100 (кост 100) 10000
    expect(num(r.revenue)).toBe(70000)
    expect(num(r.liters)).toBe(280)
    expect(num(r.cogs)).toBe(100 * 250 + 80 * 210 + 100 * 100) // 25000+16800+10000 = 51800
    expect(num(r.gross_profit)).toBe(70000 - 51800)
    expect(num(r.other_income)).toBe(20000)
    expect(num(r.expenses)).toBe(60000)
    // Жанармай сатып алу (220 000) таза пайдаға қосылмайды:
    expect(num(r.purchases_total)).toBe(220000)
    expect(num(r.net_profit)).toBe(70000 - 51800 + 20000 - 60000)
    expect(num(r.debt_sales)).toBe(70000)
    expect(num(r.cash) + num(r.card) + num(r.debt_sales)).toBe(num(r.revenue))
    expect(r.expenses_by_category.salary).toBe(60000)
  })

  it('өнім және колонка бойынша бөлінген есеп', async () => {
    const r = (await q(`select report_summary('2026-12-01','2026-12-31') as r`))[0].r
    const by = Object.fromEntries(r.by_product.map((p: any) => [p.code, p]))
    expect(by.ai92.liters).toBe(80)
    expect(by.diesel.revenue).toBe(40000)
    expect(by.gas.profit).toBe(0)
    const d = Object.fromEntries(r.by_dispenser.map((x: any) => [x.number, x]))
    expect(d[1].revenue).toBe(20000)
    expect(d[2].revenue).toBe(40000)
    expect(d[3].revenue).toBe(10000)
    expect(d[1].meter_liters).toBe(180.5)
  })

  it('күндік / айлық қатарлар дұрыс және жиынтығы есепке тең', async () => {
    const days = await q(`select * from report_series('2026-12-01','2026-12-31','day')`)
    expect(days).toHaveLength(31)
    const sum = days.reduce((a: number, d: any) => a + num(d.revenue), 0)
    expect(sum).toBe(70000)
    const d5 = days.find((d: any) => new Date(d.bucket).toISOString().slice(0, 10) === '2026-12-05')
    expect(num(d5.revenue)).toBe(40000)
    const months = await q(`select * from report_series('2026-01-01','2026-12-31','month')`)
    expect(months).toHaveLength(12)
    expect(num(months[11].revenue)).toBe(70000)
    expect(num(months[0].revenue)).toBe(0)
  })

  it('күн соңындағы қойма қалдығы', async () => {
    const at = async (d: string) => Object.fromEntries((await q('select * from stock_as_of($1)', [d])).map((x: any) => [x.product_id, num(x.balance)]))
    expect((await at('2026-11-30'))[ai92]).toBe(1000)   // тек бастапқы
    expect((await at('2026-12-01'))[ai92]).toBe(2000)   // + келген
    expect((await at('2026-12-31'))[ai92]).toBe(1920)   // − 80 сатылған
    expect((await at('2026-12-31'))[gas]).toBe(300 - 10 - 100)
  })

  it('аудит журналы өзгерістерді сақтайды', async () => {
    const r = await q(`select count(*)::int c from audit_logs where table_name='sales'`)
    expect(r[0].c).toBeGreaterThan(0)
  })

  it('резервтік көшірме барлық кестені береді', async () => {
    const b = (await q('select export_backup() as b'))[0].b
    expect(b.sales.length).toBeGreaterThan(0)
    expect(b.customers).toHaveLength(1)
    await expect(as(db, STRANGER, 'select export_backup()')).rejects.toThrow(/Рұқсат жоқ/)
  })
})
