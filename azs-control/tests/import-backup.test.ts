import { describe, it, expect, beforeAll } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { makeDb, as, OWNER, STRANGER, num } from './helpers'

let db: PGlite
const q = (sql: string, p: any[] = []) => as(db, OWNER, sql, p)

beforeAll(async () => {
  db = await makeDb()
  const disp = await q('select id, product_id from dispensers order by number')
  for (const d of disp) { await q(`select set_opening_stock($1, 50000, 200)`, [d.product_id]); await q(`update products set sell_price = 300 where id = $1`, [d.product_id]) }
  await q(`select create_manual_debt('Импорт А', 3000, '2026-12-01')`)
  const rd = (i: number, s: number, e: number) => ({ dispenser_id: disp[i].id, start: s, end: e })
  await q(`select save_shift('2026-12-02', $1::jsonb, 1000, 500, '09:00', 2000, $2::jsonb, '[]'::jsonb)`,
    [JSON.stringify([rd(0, 100, 110), rd(1, 200, 210), rd(2, 300, 310)]), JSON.stringify([{ amount: 700, method: 'cash' }])])
  await q(`select set_shift_handover('2026-12-02','09:00', 5000, 0)`)
})

describe('Көшірмеден толық қалпына келтіру (import_backup)', () => {
  it('экспорт → таза базаға импорт: барлық деректер, қарыз және есептер сәйкес', async () => {
    const backup = (await q('select export_backup() as b'))[0].b
    const s1 = (await q(`select report_summary('2026-12-01','2026-12-31') as r`))[0].r
    const bal1 = (await q('select cash_balance(current_date + 400) as r'))[0].r
    const dbb = await makeDb()
    const r = (await as(dbb, OWNER, 'select import_backup($1::jsonb) as r', [JSON.stringify(backup)]))[0].r
    expect(r.rows).toBeGreaterThan(20)
    const s2 = (await as(dbb, OWNER, `select report_summary('2026-12-01','2026-12-31') as r`))[0].r
    expect(num(s2.revenue)).toBe(num(s1.revenue))
    expect(num(s2.debt_repaid)).toBe(num(s1.debt_repaid))
    const bal2 = (await as(dbb, OWNER, 'select cash_balance(current_date + 400) as r'))[0].r
    expect(num(bal2.cash)).toBe(num(bal1.cash)); expect(num(bal2.card)).toBe(num(bal1.card))
    expect((await as(dbb, OWNER, `select count(*)::int c from shift_handovers`))[0].c).toBe(1)
    expect((await as(dbb, OWNER, `select count(*)::int c from customers`))[0].c).toBe((await q('select count(*)::int c from customers'))[0].c)
    // триггерлер қайта қосылған: жаңа операция аудитке түседі
    const before = (await as(dbb, OWNER, 'select count(*)::int c from audit_logs'))[0].c
    await as(dbb, OWNER, `select create_manual_debt('Импорттан кейін', 100, '2026-12-05')`)
    expect((await as(dbb, OWNER, 'select count(*)::int c from audit_logs'))[0].c).toBeGreaterThan(before)
    // қойма қалдығы қозғалыстардан дұрыс есептелген
    const inv = (await as(dbb, OWNER, `select sum(balance) b from inventory`))[0].b
    expect(num(inv)).toBe(num((await q('select sum(balance) b from inventory'))[0].b))
  })
  it('бөтен адам шақыра алмайды, жарамсыз файл қабылданбайды', async () => {
    await expect(as(db, STRANGER, `select import_backup('{}'::jsonb)`)).rejects.toThrow()
    await expect(q(`select import_backup('{"a":1}'::jsonb)`)).rejects.toThrow()
    // қате болса, қазіргі деректер сақталады
    expect((await q('select count(*)::int c from sales'))[0].c).toBeGreaterThan(0)
  })
})

describe('Қауіпсіздік (0012): ішкі функциялар жабық, тіркелу жабық', () => {
  it('ішкі функцияларды authenticated шақыра алмайды', async () => {
    await expect(as(db, OWNER, `select _assert_owner()`)).rejects.toThrow()
    await expect(as(db, OWNER, `select _recalc_inventory(gen_random_uuid())`)).rejects.toThrow()
    await expect(as(db, STRANGER, `select _unnamed_customer()`)).rejects.toThrow()
  })
  it('бөтен адам қарыз туралы ақпаратты ала алмайды', async () => {
    await expect(as(db, STRANGER, `select unnamed_debt_days()`)).rejects.toThrow()
    await expect(as(db, STRANGER, `select customer_balance(gen_random_uuid())`)).rejects.toThrow()
    expect((await as(db, OWNER, `select unnamed_debt_days() as r`))[0].r).toBeTruthy()
  })
  it('жаңа тіркелген аккаунт күтуде: деректі көре алмайды, иесі растағанша', async () => {
    const NEW = '33333333-3333-3333-3333-333333333333'
    await db.exec(`insert into auth.users (id, email) values ('${NEW}', 'oper@azs.local')`)
    expect((await db.query<any>(`select role, login from profiles where id='${NEW}'`)).rows[0]).toMatchObject({ role: 'pending', login: 'oper' })
    await expect(as(db, NEW, `select unnamed_debt_days()`)).rejects.toThrow()
    await expect(as(db, NEW, `select list_users()`)).rejects.toThrow()
    expect((await as(db, NEW, `select count(*)::int c from products`))[0].c).toBe(0)
    await as(db, OWNER, `select set_user_role('${NEW}', 'staff')`)
    expect((await as(db, NEW, `select count(*)::int c from products`))[0].c).toBeGreaterThan(0)
    expect((await as(db, NEW, `select unnamed_debt_days() as r`))[0].r).toBeTruthy()
    await expect(as(db, NEW, `select list_users()`)).rejects.toThrow() // staff басқара алмайды
    await expect(as(db, NEW, `select import_backup('{}'::jsonb)`)).rejects.toThrow(/иесі/i)
    await expect(as(db, NEW, `select set_user_role('${OWNER}', 'pending')`)).rejects.toThrow()
    await expect(as(db, OWNER, `select set_user_role('${OWNER}', 'pending')`)).rejects.toThrow(/Иесінің/)
    expect((await as(db, OWNER, `select jsonb_array_length(list_users()) n`))[0].n).toBeGreaterThanOrEqual(2)
    await as(db, OWNER, `select set_user_role('${NEW}', 'pending')`)
    await expect(as(db, NEW, `select unnamed_debt_days()`)).rejects.toThrow()
    await as(db, OWNER, `select delete_user('${NEW}')`)
    expect((await db.query<any>(`select count(*)::int c from profiles where id='${NEW}'`)).rows[0].c).toBe(0)
  })
})
