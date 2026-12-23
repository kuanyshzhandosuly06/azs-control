import { describe, it, expect, beforeAll } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { makeDb, as, OWNER, STRANGER, num } from './helpers'

let db: PGlite
const q = (sql: string, p: any[] = []) => as(db, OWNER, sql, p)
let disp: { id: string; product_id: string; number: number }[]
const rd = (i: number, start: number, end: number, price?: number) => ({ dispenser_id: disp[i].id, start, end, ...(price ? { price } : {}) })

beforeAll(async () => {
  db = await makeDb()
  disp = await q('select id, product_id, number from dispensers order by number')
  for (const d of disp) {
    await q(`select set_opening_stock($1, 100000, 200)`, [d.product_id])
    await q(`update products set sell_price = 300 where id = $1`, [d.product_id]) // owner-only ішкі баптау
  }
})

describe('Колонка көрсеткіштері бойынша күндік есеп', () => {
  it('литр = бүгін − кеше, сома = литр × баға; Kaspi мен қарыз бөлінеді, қалғаны қолма-қол', async () => {
    const r = (await q(`select save_day_report('2026-12-10', $1::jsonb, 20000, 10000, null) as r`,
      [JSON.stringify([rd(0, 1000, 1100), rd(1, 500, 540), rd(2, 200, 215.5)])]))[0].r
    // 100*300 + 40*300 + 15.5*300 = 30000 + 12000 + 4650 = 46650
    expect(num(r.total)).toBe(46650)
    expect(num(r.liters)).toBe(155.5)
    expect(num(r.card)).toBe(20000)
    expect(num(r.debt)).toBe(10000)
    expect(num(r.cash)).toBe(16650)
    const s = (await q(`select report_summary('2026-12-10','2026-12-10') as r`))[0].r
    expect(num(s.revenue)).toBe(46650)
    expect(num(s.card)).toBe(20000)
    expect(num(s.cash)).toBe(16650)
    expect(num(s.debt_sales)).toBe(10000)
  })
  it('есептегіш жаңарады, қойма азаяды', async () => {
    expect(num((await q('select meter_last from dispensers where id=$1', [disp[0].id]))[0].meter_last)).toBe(1100)
    const inv = num((await q('select balance from inventory where product_id=$1', [disp[2].product_id]))[0].balance)
    expect(inv).toBe(100000 - 15.5)
  })
  it('қарыз «Аты жазылмаған қарыз» карточкасында тұрады', async () => {
    const days = (await q('select unnamed_debt_days() as d'))[0].d
    expect(days.length).toBe(1)
    expect(num(days[0].amount)).toBe(10000)
    expect(String(days[0].day).slice(0, 10)).toBe('2026-12-10')
  })
  it('қарызды аттарымен біртіндеп бөлуге болады; жалпы қарыз өзгермейді', async () => {
    await q(`select assign_unnamed_debt('2026-12-10', $1::jsonb)`, [JSON.stringify([{ name: 'Бақыт', amount: 4000 }, { name: 'Сәкен', amount: 1500 }])])
    expect(num((await q('select unnamed_debt_days() as d'))[0].d[0].amount)).toBe(4500)
    await q(`select assign_unnamed_debt('2026-12-10', $1::jsonb)`, [JSON.stringify([{ name: 'Бақыт', amount: 1000 }, { name: 'Нұрлан', amount: 3500 }])])
    expect((await q('select unnamed_debt_days() as d'))[0].d.length).toBe(0)
    const b = await q(`select full_name, balance from customer_balances where full_name in ('Бақыт','Сәкен','Нұрлан') order by full_name`)
    expect(b.map((x: any) => [x.full_name, num(x.balance)])).toEqual([['Бақыт', 5000], ['Нұрлан', 3500], ['Сәкен', 1500]])
    expect(num((await q(`select debt_as_of('2026-12-31') as c`))[0].c)).toBe(10000)
  })
  it('бөлінетін сома қалған жалпы қарыздан артық болмауы керек', async () => {
    await q(`select save_day_report('2026-12-11', $1::jsonb, 0, 3000, null)`, [JSON.stringify([rd(0, 1100, 1120)])])
    await expect(q(`select assign_unnamed_debt('2026-12-11', $1::jsonb)`, [JSON.stringify([{ name: 'Бақыт', amount: 3001 }])])).rejects.toThrow(/артық/)
    await expect(q(`select assign_unnamed_debt('2026-12-10', $1::jsonb)`, [JSON.stringify([{ name: 'Бақыт', amount: 1 }])])).rejects.toThrow(/артық/)
  })
  it('қате болса ештеңе сақталмайды (бүгінгі көрсеткіш кешегіден кем; Kaspi+қарыз жалпыдан артық)', async () => {
    const before = num((await q('select count(*)::int c from sales'))[0].c)
    await expect(q(`select save_day_report('2026-12-12', $1::jsonb, 0, 0, null)`, [JSON.stringify([rd(0, 1120, 1130), rd(1, 540, 530)])])).rejects.toThrow(/кем болмауы/)
    await expect(q(`select save_day_report('2026-12-12', $1::jsonb, 2000, 2000, null)`, [JSON.stringify([rd(0, 1120, 1130)])])).rejects.toThrow(/артық болмауы/)
    await expect(q(`select save_day_report('2026-12-12', $1::jsonb, 0, 0, null)`, [JSON.stringify([rd(0, 1120, 1120)])])).rejects.toThrow(/Литр нөл/)
    expect(num((await q('select count(*)::int c from sales'))[0].c)).toBe(before)
    expect(num((await q('select meter_last from dispensers where id=$1', [disp[0].id]))[0].meter_last)).toBe(1120)
  })
  it('баға қолмен өзгертілсе, соны қолданады; қарызсыз күн жұмыс істейді', async () => {
    const r = (await q(`select save_day_report('2026-12-13', $1::jsonb, 0, 0, null) as r`, [JSON.stringify([rd(1, 540, 550, 350)])]))[0].r
    expect(num(r.total)).toBe(3500)
    expect(num(r.cash)).toBe(3500)
  })
  it('жабылған күнге жазуға болмайды; бөтен адам шақыра алмайды', async () => {
    await q(`select close_day('2026-12-14')`)
    await expect(q(`select save_day_report('2026-12-14', $1::jsonb, 0, 0, null)`, [JSON.stringify([rd(1, 550, 560)])])).rejects.toThrow(/жабылған/)
    await expect(as(db, STRANGER, `select save_day_report('2026-12-15', $1::jsonb, 0, 0, null)`, [JSON.stringify([rd(1, 550, 560)])])).rejects.toThrow()
  })
})
