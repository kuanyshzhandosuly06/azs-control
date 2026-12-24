'use client'
import { useState } from 'react'
import { Card, Field, Loading, ErrorBox, Alert, Confirm, Modal } from '@/components/ui'
import { DateInput } from '@/components/DateInput'
import { useAction, useData } from '@/lib/hooks'
import { getCustomerBalances, getDispensers, getProducts, getSeries, rpc } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import RepayModal from '@/components/RepayModal'
import NamePicker from '@/components/NamePicker'
import AdvanceModal from '@/components/AdvanceModal'
import { fmtDate, fmtLiters, fmtMoney, round2, todayISO } from '@/lib/format'

const num = (s: string | undefined) => (s == null || s.trim() === '' ? NaN : Number(s.replace(',', '.')))
const addDays = (iso: string, d: number) => { const t = new Date(iso + 'T12:00:00'); t.setDate(t.getDate() + d); return t.toISOString().slice(0, 10) }
const nf = (x: number) => x.toLocaleString('ru-RU', { maximumFractionDigits: 3 })
type Line = { start?: string; end: string; price?: string }
type Named = { id: string; name: string; amount: number }
type Shift = { label: string; liters: number; total: number; cash: number; card: number; debt: number; float?: number; handed?: number }
const nowHHMM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
type Pay = { id: string; name: string; amount: number; method: 'cash' | 'card' | null; advance: boolean; note: string; un: boolean }
type PRow = { name: string; id: string; amount: string; method: 'cash' | 'card' }
const blankP = (): PRow => ({ name: '', id: '', amount: '', method: 'cash' })

/** Ауысым: «+ Жаңа ауысым» → әр колонканың цифры → литр → сома → Kaspi Gold / қарыз / қолма-қол. Сақталған ауысымдар цифрларымен тізімде */
export default function DayReport() {
  const [date, setDate] = useState(todayISO())
  const [lines, setLines] = useState<Record<string, Line>>({})
  const [card, setCard] = useState('')
  const [debt, setDebt] = useState('')
  const [nm, setNm] = useState('')
  const [amt, setAmt] = useState('')
  const [time, setTime] = useState(nowHHMM())
  const [delShift, setDelShift] = useState<string | null>(null)
  const [repay, setRepay] = useState(false)
  const [open, setOpen] = useState(false)
  const [repTotal, setRepTotal] = useState('')
  const [asg, setAsg] = useState<null | { kind: 'debt' | 'repay'; payId?: string; avail: number; title: string; rows: PRow[] }>(null)
  const [floatAmt, setFloatAmt] = useState('')
  const [handAmt, setHandAmt] = useState('')
  const [hand, setHand] = useState<null | { label: string; value: string }>(null)
  const [adv, setAdv] = useState(false)
  const { busy, run } = useAction()

  const { data, error, loading, reload } = useData(async () => {
    const from = addDays(date, -400)
    const [dispensers, products, rd, series, unnamed, named, customers, pays, shiftSales, floatsR, handR] = await Promise.all([
      getDispensers(), getProducts(),
      sb().from('dispenser_readings').select('*').gte('reading_date', from).order('reading_date', { ascending: true }).order('created_at', { ascending: true }),
      getSeries(from, addDays(date, 0), 'day'),
      rpc<{ day: string; amount: number }[]>('unnamed_debt_days').catch(() => []),
      sb().from('customer_debts').select('id, amount, debt_date, note, customers(full_name)').eq('debt_date', date).eq('note', 'Күндік есептен бөлінді'),
      getCustomerBalances(),
      sb().from('debt_payments').select('id, amount, method, is_advance, paid_at, note, customer_id, customers(full_name)').eq('paid_at', date),
      sb().from('sales').select('id, note, liters, total, sale_payments(method, amount)').eq('sale_date', date),
      sb().from('shift_floats').select('label, amount').eq('shift_date', date),
      sb().from('shift_handovers').select('label, cash').eq('shift_date', date),
    ])
    if (rd.error) throw new Error(rd.error.message)
    const readings = (rd.data as any[]).map((r) => ({ dispenser_id: r.dispenser_id as string, note: (r.note ?? '') as string, date: String(r.reading_date).slice(0, 10), start: Number(r.start_reading), end: Number(r.end_reading), liters: Number(r.liters) }))
    const namedRows: Named[] = ((named.data as any[]) ?? []).map((r) => ({ id: r.id, name: r.customers?.full_name ?? '', amount: Number(r.amount) }))
    const payRows: Pay[] = ((pays.data as any[]) ?? []).map((r) => ({ id: r.id, name: r.customers?.full_name ?? '', amount: Number(r.amount), method: r.method, advance: !!r.is_advance, note: r.note ?? '', un: r.customer_id == null }))
    const byLabel = new Map<string, Shift>()
    for (const r of ((shiftSales.data as any[]) ?? [])) {
      const note: string = r.note ?? ''
      if (!note.startsWith('Күндік есеп')) continue
      const label = note.includes(' · ') ? note.split(' · ')[1] : ''
      const x = byLabel.get(label) ?? { label, liters: 0, total: 0, cash: 0, card: 0, debt: 0 }
      x.liters += Number(r.liters); x.total += Number(r.total)
      for (const pm of (r.sale_payments ?? []) as any[]) { const a = Number(pm.amount); if (pm.method === 'cash') x.cash += a; else if (pm.method === 'card') x.card += a; else x.debt += a }
      byLabel.set(label, x)
    }
    for (const f of ((floatsR.data as any[]) ?? [])) { const x = byLabel.get(f.label ?? ''); if (x) x.float = Number(f.amount) }
    for (const h of ((handR.data as any[]) ?? [])) { const x = byLabel.get(h.label ?? ''); if (x) x.handed = Number(h.cash) }
    const shifts = Array.from(byLabel.values()).sort((a, b) => a.label.localeCompare(b.label))
    return { dispensers: dispensers.filter((d) => d.is_active), products, readings, series, unnamed, namedRows, customers, payRows, shifts }
  }, [date])
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error ?? 'Қате'} retry={reload} />
  const { dispensers, products, readings, series, unnamed, namedRows, customers, payRows, shifts } = data

  const rows = dispensers.map((d) => {
    const p = products.find((x) => x.id === d.product_id)
    const prev = [...readings].reverse().find((r) => r.dispenser_id === d.id && r.date <= date)
    const startDefault = prev ? String(prev.end) : Number(d.meter_start) > 0 ? String(d.meter_start) : ''
    const l = lines[d.id] ?? { end: '' }
    const sRaw = l.start ?? startDefault
    const pRaw = l.price ?? (p?.sell_price ? String(p.sell_price) : '')
    const s = num(sRaw), e = num(l.end), price = num(pRaw)
    const swapped = Number.isFinite(s) && Number.isFinite(e) && e < s
    const lo = swapped ? e : s, hi = swapped ? s : e
    const liters = Number.isFinite(lo) && Number.isFinite(hi) ? Math.round((hi - lo) * 1000) / 1000 : NaN
    const sum = Number.isFinite(liters) && liters > 0 && Number.isFinite(price) ? round2(liters * price) : 0
    return { d, p, l, sRaw, pRaw, s, e, lo, hi, swapped, price, liters, sum }
  })
  const touched = rows.filter((r) => r.l.end.trim() !== '')
  const allEntered = rows.length > 0 && touched.length === rows.length
  const total = round2(touched.reduce((a, r) => a + r.sum, 0))
  const liters = touched.reduce((a, r) => a + (Number.isFinite(r.liters) ? r.liters : 0), 0)
  const cardN = Number.isFinite(num(card)) ? num(card) : 0
  const debtN = Number.isFinite(num(debt)) ? num(debt) : 0
  const cash = round2(total - cardN - debtN)
  const errs: string[] = []
  touched.forEach((r) => {
    if (!Number.isFinite(r.s)) errs.push(`${r.d.name}: алдыңғы цифрды енгізіңіз`)
    else if (r.liters > 5000) errs.push(`${r.d.name}: айырма ${fmtLiters(r.liters)} — өте көп, цифрларды тексеріңіз`)
    else if (r.liters > 0 && !(r.price > 0)) errs.push(`${r.d.name}: бір литр бағасын енгізіңіз`)
  })
  const warns: string[] = []
  products.filter((p) => p.kind === 'fuel' && rows.some((r) => r.p?.id === p.id && r.l.end.trim() !== '') && !(Number(p.cost_price) > 0)).forEach((p) => warns.push(`${p.name}: өзіндік құны 0. Пайда шынынан артық көрінеді, жанармай сатып алуды жазыңыз`))
  const latest = readings.reduce((m, r) => (r.date > m ? r.date : m), '')
  if (latest && latest > date) warns.push(`Таңдалған күннен кейін де есеп бар (${fmtDate(latest)}). Ескі күнге ауысым қоссаңыз, кейінгі ауысымның алдыңғы цифры өзгермейді, оны өзіңіз тексеріңіз`)
  if (shifts.some((x) => x.label === (time || ''))) warns.push('Бұл уақытпен ауысым сақталып қойған. Уақытты өзгертіңіз')
  touched.forEach((r) => {
    if (r.liters === 0) warns.push(`${r.d.name}: литр 0, цифр өзгермеген. Колонкадан сатылым болмады ма?`)
    const hist = readings.filter((q) => q.dispenser_id === r.d.id && q.liters > 0).slice(-10)
    if (hist.length >= 3 && r.liters > 0) {
      const avg = hist.reduce((a, q) => a + q.liters, 0) / hist.length
      if (r.liters > avg * 3) warns.push(`${r.d.name}: ${nf(r.liters)} л. Әдеттегіден (орта ${nf(Math.round(avg))} л) 3 еседен көп, цифрды тексеріңіз`)
      else if (r.liters < avg / 4) warns.push(`${r.d.name}: ${nf(r.liters)} л. Әдеттегіден (орта ${nf(Math.round(avg))} л) өте аз, цифрды тексеріңіз`)
    }
  })
  if (total > 0 && cash < 0) errs.push('Kaspi Gold мен қарыздың қосындысы жалпы сомадан артық болмауы керек')

  const upd = (id: string, patch: Partial<Line>) => setLines({ ...lines, [id]: { ...(lines[id] ?? { end: '' }), ...patch } })

  // Қарыз аттары (таңдалған күн үшін)
  const un = unnamed.find((u) => String(u.day).slice(0, 10) === date)
  const unnamedLeft = un ? Number(un.amount) : 0
  const namedSum = round2(namedRows.reduce((a, r) => a + r.amount, 0))
  const dayDebt = round2(unnamedLeft + namedSum)
  const known = customers.filter((c) => c.full_name !== 'Аты жазылмаған қарыз')
  const amtN = Number.isFinite(num(amt)) ? num(amt) : 0

  const shiftNote = (label: string) => 'Ауысым' + (label ? ' ' + label : '')
  const extras = (label: string) => {
    const mine = payRows.filter((x) => x.note === shiftNote(label))
    const sum = (adv: boolean, m: 'cash' | 'card') => round2(mine.filter((x) => x.advance === adv && x.method === m).reduce((a, x) => a + x.amount, 0))
    const un = mine.filter((x) => x.un)
    const unk = mine.filter((x) => !x.advance && x.method == null).reduce((a, x) => a + x.amount, 0)
    return { repUnknown: unk, repCash: sum(false, 'cash'), repCard: sum(false, 'card'), advCash: sum(true, 'cash'), advCard: sum(true, 'card'), unRep: un.reduce((a, x) => a + x.amount, 0), unPay: un[0] }
  }
  const debtors = customers.filter((c) => c.balance > 0 && c.full_name !== 'Аты жазылмаған қарыз')
  const pickName = (list: PRow[], set: (r: PRow[]) => void, i: number, name: string, pool: typeof customers) => {
    const hit = pool.filter((c) => c.full_name.trim().toLowerCase() === name.trim().toLowerCase())
    set(list.map((r, k) => (k === i ? { ...r, name, id: hit.length === 1 ? hit[0].id : '' } : r)))
  }
  const setP = (list: PRow[], set: (r: PRow[]) => void, i: number, patch: Partial<PRow>) => set(list.map((r, k) => (k === i ? { ...r, ...patch } : r)))
  const repAmt = (r: PRow) => (Number.isFinite(num(r.amount)) ? num(r.amount) : 0)
  const repTotalN = Number.isFinite(num(repTotal)) && num(repTotal) > 0 ? num(repTotal) : 0
  const repOk = repTotal.trim() === '' || repTotalN > 0
  const floatN = Number.isFinite(num(floatAmt)) ? num(floatAmt) : 0
  const handCash = round2(Math.max(cash, 0))
  const handCard = round2(cardN)
  const canSave = touched.length > 0 && total > 0 && errs.length === 0 && repOk
  const dayTotals = shifts.reduce((a, x) => ({ liters: a.liters + x.liters, total: a.total + x.total, cash: a.cash + x.cash, card: a.card + x.card, debt: a.debt + x.debt }), { liters: 0, total: 0, cash: 0, card: 0, debt: 0 })

  return (
    <>
      <Card title="Ауысымдар">
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="flex items-end gap-1">
            <button type="button" className="btn-ghost btn-sm" aria-label="Алдыңғы күн" onClick={() => setDate(addDays(date, -1))}>←</button>
            <div className="w-44"><Field label="Күні"><DateInput className="inp" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field></div>
            <button type="button" className="btn-ghost btn-sm" aria-label="Келесі күн" onClick={() => setDate(addDays(date, 1))}>→</button>
          </div>
          <button className="btn-primary" onClick={() => { setTime(nowHHMM()); setOpen(true) }}>+ Жаңа ауысым</button>
          {shifts.length > 0 && <button type="button" className="btn-ghost" onClick={() => window.print()}>Басып шығару / PDF</button>}
        </div>

        {shifts.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">Бұл күні ауысым есебі жоқ. Ауысым ауысқанда «+ Жаңа ауысым» батырмасын басып, үш колонканың цифрын енгізіңіз.</p>
        ) : (
          <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-500">Бұл күннің сақталған есептері (ауысымдар)</div>
            {shifts.map((x, i) => (
              <div key={x.label} className="rounded-xl border border-slate-200 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-extrabold text-navy-800">{i + 1}-ауысым{x.label ? <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-sm font-semibold text-accent-dark">{x.label}</span> : null}</div>
                  <button className="btn-ghost btn-sm text-loss" aria-label={`${x.label || 'Есепті'} жою`} onClick={() => setDelShift(x.label)}>Жою</button>
                </div>
                <div className="mt-2 overflow-x-auto">
                  <table className="tbl text-sm">
                    <thead><tr><th>Колонка</th><th className="num">Алдыңғы цифр</th><th className="num">Қазіргі цифр</th><th className="num">Литр</th></tr></thead>
                    <tbody>
                      {dispensers.map((d) => {
                        const r = readings.find((q) => q.dispenser_id === d.id && q.date === date && q.note === x.label)
                        return <tr key={d.id}><td className="font-medium">{d.name} <span className="text-xs text-slate-500">{products.find((p) => p.id === d.product_id)?.name}</span></td><td className="num">{r ? nf(r.start) : '—'}</td><td className="num font-semibold">{r ? nf(r.end) : '—'}</td><td className="num">{r ? nf(r.liters) : '—'}</td></tr>
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                  <div className="rounded-lg bg-slate-50 p-2"><div className="text-xs text-slate-500">Ауысым ақшасы</div><b className="tabular-nums text-navy-800">{fmtMoney(x.total)}</b></div>
                  <div className="rounded-lg bg-slate-50 p-2"><div className="text-xs text-slate-500">Kaspi Gold</div><b className="tabular-nums">{fmtMoney(x.card)}</b></div>
                  <div className="rounded-lg bg-profit-soft p-2"><div className="text-xs text-slate-500">Қолма-қол</div><b className="tabular-nums text-profit">{fmtMoney(x.cash)}</b></div>
                  <button type="button" disabled={unnamedLeft <= 0 || x.debt <= 0} aria-label="Қарызға аттарын тіркеу" onClick={() => setAsg({ kind: 'debt', avail: unnamedLeft, title: 'Қарыз алғандардың аттарын тіркеу', rows: [blankP()] })} className="rounded-lg bg-loss-soft p-2 enabled:hover:ring-2 enabled:hover:ring-loss"><div className="text-xs text-slate-500">Қарыз {unnamedLeft > 0 && x.debt > 0 ? '· басып тіркеу' : ''}</div><b className="tabular-nums text-loss">{fmtMoney(x.debt)}</b></button>
                </div>
                {(() => {
                  const e = extras(x.label)
                  const hasX = e.repCash + e.repCard + e.repUnknown + e.advCash + e.advCard > 0 || (x.float ?? 0) > 0
                  if (!hasX) return null
                  return (
                    <div className="mt-2 rounded-lg border border-slate-200 p-2 text-sm">
                      <div className="grid gap-1 sm:grid-cols-3">
                        <div>Қайтарылған қарыз: {e.unPay ? <button type="button" aria-label="Қайтарылған қарызға аттарын тіркеу" className="font-bold text-accent-dark underline" onClick={() => setAsg({ kind: 'repay', payId: e.unPay!.id, avail: e.unPay!.amount, title: 'Қарызын қайтарғандарды тіркеу', rows: [blankP()] })}>{fmtMoney(e.repCash + e.repCard + e.repUnknown)} · аты жазылмаған {fmtMoney(e.unRep)}, басып тіркеу</button> : <b>{fmtMoney(e.repCash + e.repCard + e.repUnknown)}</b>}</div>
                        <div>Артық ақша (сдача): <b>{fmtMoney(e.advCash + e.advCard)}</b></div>
                        <div>Операторға берілген сдача қоры: <b>{fmtMoney(x.float ?? 0)}</b></div>
                      </div>
                      <div className="mt-1 text-slate-600">Қолма-қол тапсыру: <b className="text-navy-800">{fmtMoney(x.cash + e.repCash + e.advCash)}</b> + сдача қоры <b>{fmtMoney(x.float ?? 0)}</b> = <b className="text-profit">{fmtMoney(x.cash + e.repCash + e.advCash + (x.float ?? 0))}</b> · Kaspi жалпы: <b>{fmtMoney(x.card + e.repCard + e.advCard)}</b></div>
                    </div>
                  )
                })()}
                {(() => {
                  const e = extras(x.label)
                  const expect = round2(x.cash + e.repCash + (x.float ?? 0))
                  const diff = x.handed == null ? null : round2(x.handed - expect)
                  return (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                      <span>Тапсырылуы керек: <b className="tabular-nums">{fmtMoney(expect)}</b></span>
                      {diff == null ? <span className="text-slate-500">· нақты тапсырылған жазылмаған</span> : <span>· нақты тапсырылды: <b className="tabular-nums">{fmtMoney(x.handed!)}</b> · <b className={diff === 0 ? 'text-profit' : 'text-loss'}>{diff === 0 ? 'дәл келеді' : diff < 0 ? `жетіспейді ${fmtMoney(-diff)}` : `артық ${fmtMoney(diff)}`}</b></span>}
                      <button type="button" className="btn-ghost btn-sm" onClick={() => setHand({ label: x.label, value: x.handed == null ? '' : String(x.handed) })}>{x.handed == null ? 'Тапсырылған ақшаны жазу' : 'Өзгерту'}</button>
                    </div>
                  )
                })()}
              </div>
            ))}
            {shifts.length > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-navy-800 p-3 text-white">
                <span className="font-bold">Күн бойынша барлығы ({shifts.length} ауысым)</span>
                <span className="tabular-nums text-sm">{fmtLiters(dayTotals.liters)} · <b>{fmtMoney(dayTotals.total)}</b> · Kaspi {fmtMoney(dayTotals.card)} · қолма-қол {fmtMoney(dayTotals.cash)} · қарыз {fmtMoney(dayTotals.debt)}</span>
              </div>
            )}
          </div>
        )}
      </Card>

      <Modal open={!!hand} title="Нақты тапсырылған қолма-қол" onClose={() => setHand(null)}>
        {hand && (
          <div>
            <input inputMode="decimal" autoFocus aria-label="Тапсырылған қолма-қол сомасы" className="inp" placeholder="0" value={hand.value} onChange={(ev) => setHand({ ...hand, value: ev.target.value })} />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => setHand(null)}>Бас тарту</button>
              <button className="btn-primary" disabled={busy || (hand.value.trim() !== '' && !(num(hand.value) >= 0))} onClick={async () => {
                const v = hand.value.trim() === '' ? null : num(hand.value)
                const res = await run(() => rpc('set_shift_handover', { p_date: date, p_label: hand.label || null, p_cash: v, p_card: v == null ? null : 0 }), 'Сақталды')
                if (res !== undefined) { setHand(null); reload() }
              }}>Сақтау</button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!asg} title={asg?.title ?? ''} onClose={() => setAsg(null)}>
        {asg && (() => {
          const pool = asg.kind === 'repay' ? debtors : known
          const used = asg.rows.filter((r) => r.name.trim() || r.amount.trim())
          const sum = round2(used.reduce((a, r) => a + repAmt(r), 0))
          const bad = (r: PRow) => { const c = pool.find((x) => x.id === r.id); return !c || repAmt(r) <= 0 || (asg.kind === 'repay' && repAmt(r) > c.balance) }
          const valid = used.length > 0 && sum <= asg.avail + 0.001 && used.every((r) => asg.kind === 'debt' ? r.name.trim() && repAmt(r) > 0 : !bad(r))
          const setRows = (rows: PRow[]) => setAsg({ ...asg, rows })
          return (
            <div>
              <div className="mb-3 rounded-xl bg-slate-50 p-3 text-sm">Аты жазылмаған сома: <b className="tabular-nums">{fmtMoney(asg.avail)}</b> · тіркелгені: <b className="tabular-nums">{fmtMoney(sum)}</b> · қалғаны: <b className={sum > asg.avail ? 'text-loss' : 'text-navy-800'}>{fmtMoney(round2(asg.avail - sum))}</b></div>
              {asg.rows.map((r, i) => {
                const c = pool.find((x) => x.id === r.id)
                return (
                  <div key={i} className="mb-2 grid grid-cols-6 gap-2">
                    <NamePicker mode={asg.kind === 'repay' ? 'existing' : 'any'} pool={pool} className="col-span-3" ariaLabel="Тіркелетін адам" value={r.name} id={r.id} onChange={(n, cid) => setP(asg.rows, setRows, i, { name: n, id: cid })} />
                    <input inputMode="decimal" className="inp col-span-2" placeholder="Сома" aria-label="Тіркелетін сома" value={r.amount} onChange={(ev) => setP(asg.rows, setRows, i, { amount: ev.target.value })} />
                    <button type="button" className="btn-ghost btn-sm text-loss" aria-label="Жолды алып тастау" onClick={() => setRows(asg.rows.filter((_, k) => k !== i))}>✕</button>
                    {asg.kind === 'repay' && (
                      <select className="inp col-span-3" aria-label="Төлем түрі" value={r.method} onChange={(ev) => setP(asg.rows, setRows, i, { method: ev.target.value as 'cash' | 'card' })}>
                        <option value="cash">Қолма-қол</option><option value="card">Kaspi</option>
                      </select>
                    )}
                    {asg.kind === 'repay' && c && repAmt(r) > c.balance && <div className="col-span-6 text-xs text-loss">Қарызы {fmtMoney(c.balance)}-дан артық болмауы керек</div>}
                  </div>
                )
              })}
              <button type="button" className="btn-ghost btn-sm" onClick={() => setRows([...asg.rows, blankP()])}>+ Тағы адам</button>
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" className="btn-ghost" onClick={() => setAsg(null)}>Бас тарту</button>
                <button className="btn-primary" disabled={busy || !valid} onClick={async () => {
                  const rows = used.map((r) => ({ customer_id: r.id || null, name: r.name.trim(), amount: repAmt(r), method: r.method }))
                  const res = await run(() => asg.kind === 'repay' ? rpc('assign_unnamed_repayment', { p_id: asg.payId, p_rows: rows }) : rpc('assign_unnamed_debt', { p_date: date, p_rows: rows }), 'Аттары тіркелді')
                  if (res !== undefined) { setAsg(null); reload() }
                }}>Тіркеу</button>
              </div>
            </div>
          )
        })()}
      </Modal>

      <Modal open={open} wide title="Жаңа ауысым" onClose={() => setOpen(false)}>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="w-44"><Field label="Күні"><DateInput className="inp" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field></div>
          <div className="w-32"><Field label="Ауысым уақыты"><input type="time" aria-label="Ауысым уақыты" className="inp" value={time} onChange={(e) => setTime(e.target.value)} /></Field></div>
        </div>

        <div className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">1. Колонкалар бойынша (цифрлар)</div>
        <p className="mb-2 text-xs text-slate-500">Алдыңғы ауысымның соңғы цифры өзі қойылады. Тек қазіргі цифрды жазасыз. Бірінші рет қолданғанда ғана алдыңғы цифрды өзіңіз жазасыз.</p>
        <div className="grid gap-3 md:grid-cols-3">
          {rows.map(({ d, p, l, sRaw, pRaw, s, e, liters: lt, sum }) => (
            <div key={d.id} className="rounded-xl border border-slate-200 p-3">
              <div className="font-extrabold text-navy-800">{d.name} <span className="text-sm font-semibold text-accent-dark">{p?.name}</span></div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="text-xs text-slate-500">Алдыңғы ауысым цифры
                  <input inputMode="decimal" aria-label={`${d.name} кешегі цифр`} placeholder="алдыңғы" className="inp mt-1 text-center" value={sRaw} onChange={(ev) => upd(d.id, { start: ev.target.value })} /></label>
                <label className="text-xs text-slate-500">Қазіргі цифр
                  <input inputMode="decimal" aria-label={`${d.name} бүгінгі цифр`} placeholder="қазіргі" className="inp mt-1 text-center font-bold" value={l.end} onChange={(ev) => upd(d.id, { end: ev.target.value })} /></label>
              </div>
              {Number.isFinite(s) && Number.isFinite(e) && <div className="mt-2 rounded-lg bg-slate-50 p-2 text-center text-xs tabular-nums text-slate-600">{nf(Math.max(s, e))} − {nf(Math.min(s, e))} = <b className="text-navy-800">{nf(lt)} л</b>{e < s && <span className="ml-1 text-slate-400">(үлкен цифрдан кішісі алынды)</span>}</div>}
              <div className="mt-2 grid grid-cols-3 items-end gap-2 text-center">
                <div><div className="text-xs text-slate-500">Литр</div><b className="tabular-nums">{Number.isFinite(lt) && l.end.trim() ? nf(lt) : '—'}</b></div>
                <label className="text-xs text-slate-500">Бағасы
                  <input inputMode="decimal" aria-label={`${d.name} бағасы`} className="inp mt-1 text-center" value={pRaw} onChange={(ev) => upd(d.id, { price: ev.target.value })} /></label>
                <div><div className="text-xs text-slate-500">Сома</div><b className="tabular-nums text-navy-800">{sum > 0 ? fmtMoney(sum) : '—'}</b></div>
              </div>
            </div>
          ))}
        </div>

        <div className="mb-1 mt-5 text-xs font-bold uppercase tracking-wide text-slate-500">2. Ауысым ақшасы (барлық колонка қосылған)</div>
        <div className="rounded-xl bg-navy-800 p-4 text-white"><div className="text-3xl font-extrabold tabular-nums">{fmtMoney(total)}</div><div className="text-sm text-slate-300">Ортақ касса · {nf(liters)} л</div></div>

        <div className="mb-1 mt-5 text-xs font-bold uppercase tracking-wide text-slate-500">3. Қаншасы Kaspi, қолма-қол, қарыз</div>
        {!allEntered && <div className="mb-2 rounded-lg bg-accent-soft p-2 text-xs text-slate-700">Алдымен барлық колонканың қазіргі цифрын енгізіңіз. Колонкадан сатылым болмаса, қазіргі цифрға алдыңғыны жазыңыз. Сосын Kaspi мен қарыз ашылады.</div>}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-3"><div className="text-xs font-semibold uppercase text-slate-500">Kaspi Gold</div>
            <input inputMode="decimal" aria-label="Kaspi Gold сомасы" disabled={!allEntered} placeholder="0" className="inp mt-1 text-lg font-bold" value={card} onChange={(ev) => setCard(ev.target.value)} /></div>
          <div className="rounded-xl bg-profit-soft p-3"><div className="text-xs font-semibold uppercase text-slate-500">Қолма-қол (қалғаны)</div><div className={`text-xl font-extrabold tabular-nums ${cash < 0 ? 'text-loss' : 'text-profit'}`}>{fmtMoney(cash)}</div></div>
          <div className="rounded-xl bg-loss-soft p-3"><div className="text-xs font-semibold uppercase text-slate-500">Қарыз (аттары кейін)</div>
            <input inputMode="decimal" aria-label="Қарыз сомасы" disabled={!allEntered} placeholder="0" className="inp mt-1 text-lg font-bold" value={debt} onChange={(ev) => setDebt(ev.target.value)} /></div>
        </div>
        <datalist id="sh-debtors">{debtors.map((c) => <option key={c.id} value={c.full_name} />)}</datalist>

        <div className="mb-1 mt-5 text-xs font-bold uppercase tracking-wide text-slate-500">4. Ауысымда қайтарылған қарыз (жалпы сома)</div>
        <input inputMode="decimal" className="inp max-w-xs" placeholder="0" aria-label="Қайтарылған қарыздың жалпы сомасы" value={repTotal} onChange={(ev) => setRepTotal(ev.target.value)} />
        <p className="mt-1 text-xs text-slate-500">Жалпы соманы ғана жазыңыз. Кім қайтарғанын және нал не Kaspi екенін ауысымды сақтаған соң, сомасының үстін басып тіркейсіз. Тіркегенге дейін ол кассаның нал/Kaspi бөлінісіне кірмейді.</p>

        <div className="mb-1 mt-5 text-xs font-bold uppercase tracking-wide text-slate-500">5. Операторға сдача беру үшін берілген ақша</div>
        <input inputMode="decimal" aria-label="Сдача үшін берілген ақша" className="inp max-w-xs" placeholder="0" value={floatAmt} onChange={(ev) => setFloatAmt(ev.target.value)} />
        <p className="mt-1 text-xs text-slate-500">Клиенттерге сдача қайтару үшін операторға қосымша берілген ақша. Бұл сатылым емес, тек ауысым соңында қайтарылуы керек сома ретінде есептеледі.</p>

        <div className="mb-1 mt-5 text-xs font-bold uppercase tracking-wide text-slate-500">6. Оператор нақты тапсырған қолма-қол (міндетті емес)</div>
        <input inputMode="decimal" aria-label="Нақты тапсырылған қолма-қол" className="inp max-w-xs" placeholder="0" value={handAmt} onChange={(ev) => setHandAmt(ev.target.value)} />
        {handAmt.trim() !== '' && Number.isFinite(num(handAmt)) && <p className={`mt-1 text-sm font-semibold ${round2(num(handAmt) - (handCash + floatN)) === 0 ? 'text-profit' : 'text-loss'}`}>{round2(num(handAmt) - (handCash + floatN)) === 0 ? 'Сома дәл келеді' : round2(num(handAmt) - (handCash + floatN)) < 0 ? `Жетіспейді: ${fmtMoney(Math.abs(round2(num(handAmt) - (handCash + floatN))))}` : `Артық: ${fmtMoney(round2(num(handAmt) - (handCash + floatN)))}`}</p>}

        <div className="mt-5 rounded-xl bg-navy-800 p-4 text-white">
          <div className="text-xs uppercase tracking-wide text-slate-300">Ауысым соңында оператор тапсыруы керек</div>
          <div className="mt-1 grid gap-2 sm:grid-cols-3">
            <div><div className="text-xs text-slate-300">Қолма-қол (сатылым + қайтарылған қарыз)</div><div className="text-xl font-extrabold tabular-nums">{fmtMoney(handCash)}</div></div>
            <div><div className="text-xs text-slate-300">+ Берілген сдача қоры</div><div className="text-xl font-extrabold tabular-nums">{fmtMoney(floatN)}</div></div>
            <div><div className="text-xs text-slate-300">Барлығы қолма-қол · Kaspi жалпы {fmtMoney(handCard)}</div><div className="text-xl font-extrabold tabular-nums text-profit">{fmtMoney(handCash + floatN)}</div></div>
          </div>
        </div>
        {errs.length > 0 && <div className="mt-3 space-y-1">{errs.map((x) => <Alert key={x} tone="warn">{x}</Alert>)}</div>}
        {errs.length === 0 && warns.length > 0 && <div className="mt-3 space-y-1">{warns.map((x) => <div key={x} className="rounded-lg bg-accent-soft p-2 text-sm text-slate-700">⚠ {x}</div>)}</div>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Бас тарту</button>
          <button className="btn-primary" disabled={busy || !canSave} onClick={async () => {
            const payload = touched.map((r) => ({ dispenser_id: r.d.id, start: r.lo, end: r.hi, price: r.price > 0 ? r.price : null }))
            const repay = repTotalN > 0 ? [{ amount: repTotalN }] : []
            const res = await run(() => rpc('save_shift', { p_date: date, p_readings: payload, p_card: cardN, p_debt: debtN, p_label: time || null, p_float: floatN, p_repay: repay, p_advance: [] }), 'Ауысым есебі сақталды')
            if (res !== undefined && handAmt.trim() !== '' && Number.isFinite(num(handAmt))) await rpc('set_shift_handover', { p_date: date, p_label: time || null, p_cash: num(handAmt), p_card: 0 }).catch(() => {})
            if (res !== undefined) window.dispatchEvent(new Event('azs-saved'))
            if (res !== undefined) { setHandAmt(''); setLines({}); setCard(''); setDebt(''); setRepTotal(''); setFloatAmt(''); setOpen(false); reload() }
          }}>{busy ? 'Күтіңіз…' : 'Ауысымды сақтау'}</button>
        </div>
      </Modal>

      {dayDebt > 0 && (
        <div className="mt-4">
          <Card title={`4. Қарыз алған адамдардың аты-жөні (кейін жазылады) — ${fmtDate(date)}`}>
            <div className="mb-3 grid grid-cols-3 gap-2 text-sm">
              <div className="rounded-xl bg-slate-50 p-3"><div className="text-xs text-slate-500">Күннің жалпы қарызы</div><b className="text-lg text-loss">{fmtMoney(dayDebt)}</b></div>
              <div className="rounded-xl bg-slate-50 p-3"><div className="text-xs text-slate-500">Аты жазылған</div><b className="text-lg">{fmtMoney(namedSum)}</b></div>
              <div className="rounded-xl bg-accent-soft p-3"><div className="text-xs text-slate-500">Аты жазылмаған (қалды)</div><b className="text-lg">{fmtMoney(unnamedLeft)}</b></div>
            </div>
            {namedRows.length > 0 && (
              <ul className="mb-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
                {namedRows.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2"><span className="font-medium">{r.name}</span><span className="flex items-center gap-2"><b className="tabular-nums">{fmtMoney(r.amount)}</b>
                    <button className="btn-ghost btn-sm text-loss" aria-label="Жолды алып тастау" onClick={async () => { const x = await run(() => rpc('unassign_unnamed_debt', { p_id: r.id }), 'Жалпы қарызға қайтарылды'); if (x !== undefined) reload() }}>✕</button></span></li>
                ))}
              </ul>
            )}
            {unnamedLeft > 0 ? (
              <form className="grid grid-cols-5 gap-2" onSubmit={async (e) => {
                e.preventDefault()
                const hit = known.filter((c) => c.full_name.trim().toLowerCase() === nm.trim().toLowerCase())
                const x = await run(() => rpc('assign_unnamed_debt', { p_date: date, p_rows: [{ name: nm.trim(), customer_id: hit.length === 1 ? hit[0].id : null, amount: amtN }] }), 'Қарыз жазылды')
                if (x !== undefined) { setNm(''); setAmt(''); reload() }
              }}>
                <datalist id="dr-names">{known.map((c) => <option key={c.id} value={c.full_name} />)}</datalist>
                <input className="inp col-span-3" list="dr-names" placeholder="Кім алды (аты-жөні)" aria-label="Қарыз алған адам" value={nm} onChange={(e) => setNm(e.target.value)} />
                <input inputMode="decimal" className="inp col-span-1" placeholder="Сома" aria-label="Қарыз сомасы адамға" value={amt} onChange={(e) => setAmt(e.target.value)} />
                <button className="btn-primary" disabled={busy || !nm.trim() || amtN <= 0 || amtN > unnamedLeft}>Қосу</button>
              </form>
            ) : <Alert tone="ok">Күннің барлық қарызы аттарымен жазылды.</Alert>}
            {unnamedLeft > 0 && <p className="mt-2 text-xs text-slate-500">Бір-бірден қосыңыз: адамның аты мен сомасы. Қалғанын кейін жаза беруге болады.</p>}
          </Card>
        </div>
      )}

      <div className="mt-4">
        <Card title={`5. Қарыз қайтарылды және артық ақша — ${fmtDate(date)}`}>
          {(() => {
            const sp = series.find((x) => x.bucket === date)
            const sCash = sp ? sp.cash : 0, sCard = sp ? sp.card : 0
            const sum = (f: (x: Pay) => boolean, m: 'cash' | 'card') => round2(payRows.filter((x) => f(x) && x.method === m).reduce((a, x) => a + x.amount, 0))
            const rCash = sum((x) => !x.advance, 'cash'), rCard = sum((x) => !x.advance, 'card')
            const rUnk = round2(payRows.filter((x) => !x.advance && x.method == null).reduce((t, x) => t + x.amount, 0))
            const aCash = sum((x) => x.advance, 'cash'), aCard = sum((x) => x.advance, 'card')
            const allCash = round2(sCash + rCash + aCash), allCard = round2(sCard + rCard + aCard)
            return (
              <>
                {payRows.length > 0 ? (
                  <ul className="mb-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {payRows.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                        <span><span className="font-medium">{r.name}</span> <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-semibold ${r.advance ? 'bg-profit-soft text-profit' : 'bg-slate-100 text-slate-600'}`}>{r.advance ? 'артық ақша' : 'қарыз қайтарды'}</span></span>
                        <span className="tabular-nums"><b>{fmtMoney(r.amount)}</b> <span className="text-xs text-slate-500">{r.method === 'card' ? 'Kaspi Gold' : r.method === 'cash' ? 'қолма-қол' : 'түрі тіркелгенде белгіленеді'}</span></span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mb-3 text-sm text-slate-500">Бұл күні қарыз қайтарылмаған, артық ақша қалдырылмаған.</p>}
                <div className="mb-3 flex flex-wrap gap-2">
                  <button className="btn-ghost" onClick={() => setRepay(true)}>+ Қарыз қайтарды</button>
                  <button className="btn-ghost" onClick={() => setAdv(true)}>+ Сдача / артық ақша</button>
                </div>
                <div className="rounded-xl bg-navy-800 p-4 text-white">
                  <div className="text-xs uppercase tracking-wide text-slate-300">Күнгі кассаға түскен барлық ақша</div>
                  <div className="mt-1 grid grid-cols-3 gap-2 text-center sm:text-left">
                    <div><div className="text-xs text-slate-300">Қолма-қол</div><div className="text-xl font-extrabold tabular-nums">{fmtMoney(allCash)}</div></div>
                    <div><div className="text-xs text-slate-300">Kaspi Gold</div><div className="text-xl font-extrabold tabular-nums">{fmtMoney(allCard)}</div></div>
                    <div><div className="text-xs text-slate-300">Барлығы</div><div className="text-xl font-extrabold tabular-nums">{fmtMoney(allCash + allCard)}</div></div>
                  </div>
                  <div className="mt-2 text-xs text-slate-300">Сатылымнан: қолма-қол {fmtMoney(sCash)}, Kaspi {fmtMoney(sCard)} · Қарыз қайтарылды: {fmtMoney(rCash + rCard)}{rUnk > 0 && ` (+ ${fmtMoney(rUnk)} аты тіркелмеген, кассаға тіркегенде кіреді)`} · Артық ақша: {fmtMoney(aCash + aCard)}</div>
                </div>
              </>
            )
          })()}
        </Card>
      </div>
      {repay && <RepayModal customers={customers} date={date} onClose={() => setRepay(false)} onDone={() => { setRepay(false); reload() }} />}
      {adv && <AdvanceModal customers={customers} date={date} onClose={() => setAdv(false)} onDone={() => { setAdv(false); reload() }} />}

      <Confirm open={delShift !== null} busy={busy} title="Ауысым есебін жою" text={`${fmtDate(date)} күнгі ${delShift ? delShift : 'есеп'} есебі жойылады: сатылымдар, есептегіш көрсеткіштері. Күннің қарыз аттары жалпы қарызға қайтады, қойма мен касса қайта есептеледі.`} onNo={() => setDelShift(null)}
        onYes={async () => { const x = await run(() => rpc('delete_shift_report', { p_date: date, p_label: delShift || null }), 'Есеп жойылды'); setDelShift(null); if (x !== undefined) reload() }} />
    </>
  )
}
