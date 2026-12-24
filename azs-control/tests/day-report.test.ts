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

describe('Күндік есеп v2: үлесті бөлу, қайтару, жою', () => {
  it('Kaspi мен қарыз колонкаларға үлесіне қарай бөлінеді', async () => {
    await q(`select save_day_report('2026-12-20', $1::jsonb, 6000, 3000, null)`, [JSON.stringify([rd(0, 1130, 1140), rd(1, 550, 560), rd(2, 215.5, 225.5)])])
    // әр колонка 3000 ₸ → әрқайсысына: Kaspi 2000, қарыз 1000, нал 0
    const rows = await q(`select s.total, p.method, p.amount from sales s join sale_payments p on p.sale_id = s.id where s.sale_date='2026-12-20' order by p.method`)
    const by = (m: string) => rows.filter((x: any) => x.method === m).map((x: any) => num(x.amount))
    expect(by('card')).toEqual([2000, 2000, 2000])
    expect(by('debt')).toEqual([1000, 1000, 1000])
    expect(by('cash').length).toBe(0)
  })
  it('аты жазылған қарызды қайтадан жалпы қарызға қайтаруға болады', async () => {
    await q(`select assign_unnamed_debt('2026-12-20', $1::jsonb)`, [JSON.stringify([{ name: 'Жанар', amount: 2000 }])])
    expect(num((await q('select unnamed_debt_days() as d'))[0].d.find((x: any) => String(x.day).startsWith('2026-12-20')).amount)).toBe(1000)
    const id = (await q(`select d.id from customer_debts d join customers c on c.id=d.customer_id where c.full_name='Жанар'`))[0].id
    await q('select unassign_unnamed_debt($1)', [id])
    expect(num((await q('select unnamed_debt_days() as d'))[0].d.find((x: any) => String(x.day).startsWith('2026-12-20')).amount)).toBe(3000)
    expect(num((await q(`select balance from customer_balances where full_name='Жанар'`))[0].balance)).toBe(0)
  })
  it('күндік есепті жоюға болады: есептегіш, қойма, қарыз, касса қайтады', async () => {
    await q(`select assign_unnamed_debt('2026-12-20', $1::jsonb)`, [JSON.stringify([{ name: 'Жанар', amount: 500 }])])
    const stockBefore = num((await q('select balance from inventory where product_id=$1', [disp[0].product_id]))[0].balance)
    const n = (await q(`select delete_day_report('2026-12-20') as n`))[0].n
    expect(Number(n)).toBe(3)
    expect(num((await q('select meter_last from dispensers where id=$1', [disp[0].id]))[0].meter_last)).toBe(1120)
    expect(num((await q('select balance from inventory where product_id=$1', [disp[0].product_id]))[0].balance)).toBe(stockBefore + 10)
    expect((await q('select unnamed_debt_days() as d'))[0].d.filter((x: any) => String(x.day).startsWith('2026-12-20')).length).toBe(0)
    expect(num((await q(`select balance from customer_balances where full_name='Жанар'`))[0].balance)).toBe(0)
    // қайта жазуға болады
    await q(`select save_day_report('2026-12-20', $1::jsonb, 0, 0, null)`, [JSON.stringify([rd(0, 1120, 1140)])])
  })
})

describe('Бір күнде бірнеше ауысым есебі', () => {
  it('10:00 және 21:00 есептері бір күнде жеке сақталады, қайталанған уақытқа болмайды', async () => {
    await q(`select save_day_report('2026-12-22', $1::jsonb, 1000, 1500, '10:00')`, [JSON.stringify([rd(0, 1140, 1150), rd(1, 560, 570)])])
    await q(`select save_day_report('2026-12-22', $1::jsonb, 0, 500, '21:00')`, [JSON.stringify([rd(0, 1150, 1160), rd(2, 225.5, 235.5)])])
    await expect(q(`select save_day_report('2026-12-22', $1::jsonb, 0, 0, '21:00')`, [JSON.stringify([rd(0, 1160, 1170)])])).rejects.toThrow(/сақталып қойған/)
    const s = (await q(`select report_summary('2026-12-22','2026-12-22') as r`))[0].r
    expect(num(s.revenue)).toBe(12000) // 40 л × 300
    expect(num(s.debt_sales)).toBe(2000)
    expect(num(s.card)).toBe(1000)
    expect(num((await q('select unnamed_debt_days() as d'))[0].d.find((x: any) => String(x.day).startsWith('2026-12-22')).amount)).toBe(2000)
  })
  it('бір ауысымды жою: басқасы қалады, қарыз қайта құрылады, аттар қайтарылады', async () => {
    await q(`select assign_unnamed_debt('2026-12-22', $1::jsonb)`, [JSON.stringify([{ name: 'Дәурен', amount: 700 }])])
    const n = (await q(`select delete_shift_report('2026-12-22','10:00') as n`))[0].n
    expect(Number(n)).toBe(2)
    const s = (await q(`select report_summary('2026-12-22','2026-12-22') as r`))[0].r
    expect(num(s.revenue)).toBe(6000) // тек 21:00 есебі: 20 л
    expect(num(s.debt_sales)).toBe(500)
    expect(num((await q('select unnamed_debt_days() as d'))[0].d.find((x: any) => String(x.day).startsWith('2026-12-22')).amount)).toBe(500)
    expect(num((await q(`select balance from customer_balances where full_name='Дәурен'`))[0].balance)).toBe(0)
  })
})

describe('Ауысым: қарыз қайтарымы, артық ақша, сдача қоры', () => {
  let cust: string
  it('save_shift: цифрлар + Kaspi + қарыз + қайтарылған қарыз + артық ақша + сдача қоры бір әрекетпен', async () => {
    // алдымен қарызы бар клиент
    await q(`select create_manual_debt('Қайрат', 5000, '2026-12-23')`)
    cust = (await q(`select id from customers where full_name='Қайрат'`))[0].id
    const r = (await q(`select save_shift('2026-12-24', $1::jsonb, 1000, 500, '21:00', 3000, $2::jsonb, $3::jsonb) as r`,
      [JSON.stringify([rd(1, 570, 580)]), JSON.stringify([{ customer_id: cust, amount: 2000, method: 'cash' }]), JSON.stringify([{ name: 'Сдачалы', amount: 100, method: 'cash' }])]))[0].r
    expect(num(r.total)).toBe(3000)
    expect(num(r.repaid)).toBe(2000)
    expect(num(r.advances)).toBe(100)
    expect(num((await q(`select balance from customer_balances where id=$1`, [cust]))[0].balance)).toBe(3000)
    expect(num((await q(`select balance from customer_balances where full_name='Сдачалы'`))[0].balance)).toBe(-100)
    expect(num((await q(`select amount from shift_floats where shift_date='2026-12-24' and label='21:00'`))[0].amount)).toBe(3000)
    // қайтарылған қарыз сатылым емес
    const s = (await q(`select report_summary('2026-12-24','2026-12-24') as r`))[0].r
    expect(num(s.revenue)).toBe(3000)
    expect(num(s.debt_repaid)).toBe(2000)
  })
  it('ауысымды жойғанда қайтарым, артық ақша және сдача қоры да жойылады', async () => {
    await q(`select delete_shift_report('2026-12-24','21:00')`)
    expect(num((await q(`select balance from customer_balances where id=$1`, [cust]))[0].balance)).toBe(5000)
    expect((await q(`select count(*)::int c from customers where full_name='Сдачалы'`))[0].c).toBe(1)
    expect(num((await q(`select balance from customer_balances where full_name='Сдачалы'`))[0].balance)).toBe(0)
    expect((await q(`select count(*)::int c from shift_floats where shift_date='2026-12-24'`))[0].c).toBe(0)
  })
  it('көшірмеде сдача қоры бар; бөтен адам шақыра алмайды', async () => {
    await q(`select save_shift('2026-12-25', $1::jsonb, 0, 0, '10:00', 1500, '[]'::jsonb, '[]'::jsonb)`, [JSON.stringify([rd(1, 580, 590)])])
    const b = (await q('select export_backup() as b'))[0].b
    expect(b.shift_floats.length).toBe(1)
    await expect(as(db, STRANGER, `select save_shift('2026-12-26', '[]'::jsonb, 0, 0, null, 0, null, null)`)).rejects.toThrow()
  })
})

describe('Ортақ касса: қайтарылған қарыз мен артық ақша кассаға кіреді', () => {
  it('cash_balance сатылым + қайтарым + артық ақшаны қосады, сдача қоры қосылмайды', async () => {
    const before = (await q(`select cash_balance('2026-12-31') as r`))[0].r
    await q(`select create_manual_debt('Касса Тест', 4000, '2026-12-27')`)
    const c = (await q(`select id from customers where full_name='Касса Тест'`))[0].id
    await q(`select save_shift('2026-12-28', $1::jsonb, 0, 0, '09:00', 7000, $2::jsonb, $3::jsonb)`,
      [JSON.stringify([rd(1, 590, 600)]), JSON.stringify([{ customer_id: c, amount: 1500, method: 'cash' }]), JSON.stringify([{ name: 'Артық Касса', amount: 200, method: 'card' }])])
    const after = (await q(`select cash_balance('2026-12-31') as r`))[0].r
    expect(num(after.cash) - num(before.cash)).toBe(3000 + 1500)
    expect(num(after.card) - num(before.card)).toBe(200)
  })
})

describe('Аты жазылмаған қайтарылған қарыз', () => {
  it('жалпы сома: түрі жоқ, кассаға түспейді; адамға тіркегенде нал/Kaspi белгіленіп, кассаға кіреді', async () => {
    await q(`select create_manual_debt('Бөлу А', 3000, '2026-12-27')`)
    await q(`select create_manual_debt('Бөлу Б', 2000, '2026-12-27')`)
    const before = (await q(`select cash_balance('2026-12-31') as r`))[0].r
    await q(`select save_shift('2026-12-29', $1::jsonb, 0, 0, '10:00', 0, $2::jsonb, '[]'::jsonb)`,
      [JSON.stringify([rd(0, 600, 610)]), JSON.stringify([{ amount: 4000 }])])
    const mid = (await q(`select cash_balance('2026-12-31') as r`))[0].r
    expect(num(mid.cash) - num(before.cash)).toBe(3000) // тек сатылымның қолма-қолы, қайтарым әлі кассада жоқ
    const un = await q(`select method, amount from debt_payments where customer_id is null and paid_at='2026-12-29'`)
    expect(un[0].method).toBeNull(); expect(num(un[0].amount)).toBe(4000)
    const s = (await q(`select report_summary('2026-12-29','2026-12-29') as r`))[0].r
    expect(num(s.debt_repaid)).toBe(4000) // есепте жалпы сома есептеледі
    const pid = (await q(`select id from debt_payments where customer_id is null and paid_at='2026-12-29'`))[0].id
    const a = (await q(`select id from customers where full_name='Бөлу А'`))[0].id
    // түрі көрсетілмесе қабылданбайды
    await expect(q(`select assign_unnamed_repayment($1, $2::jsonb)`, [pid, JSON.stringify([{ customer_id: a, amount: 3000 }])])).rejects.toThrow()
    await expect(q(`select assign_unnamed_repayment($1, $2::jsonb)`, [pid, JSON.stringify([{ customer_id: a, amount: 3500, method: 'cash' }])])).rejects.toThrow()
    await q(`select assign_unnamed_repayment($1, $2::jsonb)`, [pid, JSON.stringify([{ customer_id: a, amount: 3000, method: 'cash' }, { name: 'Бөлу Б', amount: 500, method: 'card' }])])
    expect(num((await q(`select balance from customer_balances where full_name='Бөлу А'`))[0].balance)).toBe(0)
    expect(num((await q(`select balance from customer_balances where full_name='Бөлу Б'`))[0].balance)).toBe(1500)
    const left = await q(`select method, amount from debt_payments where customer_id is null and paid_at='2026-12-29'`)
    expect(left.length).toBe(1); expect(num(left[0].amount)).toBe(500); expect(left[0].method).toBeNull()
    const after = (await q(`select cash_balance('2026-12-31') as r`))[0].r
    expect(num(after.cash) - num(mid.cash)).toBe(3000) // нал бөлігі кассаға кірді
    expect(num(after.card) - num(mid.card)).toBe(500) // Kaspi бөлігі Kaspi кассасына
  })
  it('ауысымды жойғанда аты жазылмаған және бөлінген қайтарымдар да жойылады', async () => {
    await q(`select delete_shift_report('2026-12-29','10:00')`)
    expect((await q(`select count(*)::int c from debt_payments where paid_at='2026-12-29'`))[0].c).toBe(0)
    expect(num((await q(`select balance from customer_balances where full_name='Бөлу А'`))[0].balance)).toBe(3000)
  })
})

describe('Нақты тапсырылған ақша', () => {
  it('set_shift_handover жазады, жаңартады, өшіреді; ауысымды жойғанда кетеді', async () => {
    await q(`select save_shift('2026-12-30', $1::jsonb, 0, 0, '08:00', 0, '[]'::jsonb, '[]'::jsonb)`, [JSON.stringify([rd(1, 610, 620)])])
    await q(`select set_shift_handover('2026-12-30','08:00', 2900, 0)`)
    await q(`select set_shift_handover('2026-12-30','08:00', 3000, 100)`)
    const r = await q(`select cash, card from shift_handovers where shift_date='2026-12-30'`)
    expect(r.length).toBe(1); expect(num(r[0].cash)).toBe(3000); expect(num(r[0].card)).toBe(100)
    await expect(q(`select set_shift_handover('2026-12-30','08:00', -1, 0)`)).rejects.toThrow()
    expect(((await q('select export_backup() as b'))[0].b).shift_handovers.length).toBe(1)
    await q(`select delete_shift_report('2026-12-30','08:00')`)
    expect((await q(`select count(*)::int c from shift_handovers`))[0].c).toBe(0)
  })
})
