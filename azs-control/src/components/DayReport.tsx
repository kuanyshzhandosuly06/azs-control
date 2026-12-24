'use client'
import { useEffect, useState } from 'react'
import { Card, Field, Loading, ErrorBox, Alert, Confirm } from '@/components/ui'
import { DateInput } from '@/components/DateInput'
import { useAction, useData } from '@/lib/hooks'
import { getCustomerBalances, getDispensers, getProducts, getSeries, rpc } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import RepayModal from '@/components/RepayModal'
import AdvanceModal from '@/components/AdvanceModal'
import { fmtDate, fmtLiters, fmtMoney, round2, todayISO } from '@/lib/format'

const num = (s: string | undefined) => (s == null || s.trim() === '' ? NaN : Number(s.replace(',', '.')))
const addDays = (iso: string, d: number) => { const t = new Date(iso + 'T12:00:00'); t.setDate(t.getDate() + d); return t.toISOString().slice(0, 10) }
const nf = (x: number) => x.toLocaleString('ru-RU', { maximumFractionDigits: 3 })
type Line = { start?: string; end: string; price?: string }
type Named = { id: string; name: string; amount: number }
type Shift = { label: string; liters: number; total: number; cash: number; card: number; debt: number }
const nowHHMM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
type Pay = { id: string; name: string; amount: number; method: 'cash' | 'card'; advance: boolean }

/** Тетрадь сияқты күндік есеп: әр колонканың кешегі/бүгінгі цифры → литр → сома → Kaspi Gold / қарыз / қолма-қол */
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
  const [view, setViewState] = useState<'table' | 'cards'>('cards')
  useEffect(() => { try { const v = localStorage.getItem('azs_dr_view'); if (v === 'cards' || v === 'table') setViewState(v) } catch {} }, [])
  const [wide, setWide] = useState(true)
  useEffect(() => { const mq = window.matchMedia('(min-width: 900px)'); const f = () => setWide(mq.matches); f(); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f) }, [])
  const setView = (v: 'table' | 'cards') => { setViewState(v); try { localStorage.setItem('azs_dr_view', v) } catch {} }
  const [adv, setAdv] = useState(false)
  const { busy, run } = useAction()

  const { data, error, loading, reload } = useData(async () => {
    const from = addDays(date, -40)
    const [dispensers, products, rd, series, unnamed, named, customers, pays, shiftSales] = await Promise.all([
      getDispensers(), getProducts(),
      sb().from('dispenser_readings').select('*').gte('reading_date', from).order('reading_date', { ascending: true }).order('created_at', { ascending: true }),
      getSeries(from, addDays(date, 0), 'day'),
      rpc<{ day: string; amount: number }[]>('unnamed_debt_days').catch(() => []),
      sb().from('customer_debts').select('id, amount, debt_date, note, customers(full_name)').eq('debt_date', date).eq('note', 'Күндік есептен бөлінді'),
      getCustomerBalances(),
      sb().from('debt_payments').select('id, amount, method, is_advance, paid_at, customers(full_name)').eq('paid_at', date),
      sb().from('sales').select('id, note, liters, total, sale_payments(method, amount)').eq('sale_date', date),
    ])
    if (rd.error) throw new Error(rd.error.message)
    const readings = (rd.data as any[]).map((r) => ({ dispenser_id: r.dispenser_id as string, date: String(r.reading_date).slice(0, 10), start: Number(r.start_reading), end: Number(r.end_reading), liters: Number(r.liters) }))
    const namedRows: Named[] = ((named.data as any[]) ?? []).map((r) => ({ id: r.id, name: r.customers?.full_name ?? '', amount: Number(r.amount) }))
    const payRows: Pay[] = ((pays.data as any[]) ?? []).map((r) => ({ id: r.id, name: r.customers?.full_name ?? '', amount: Number(r.amount), method: r.method, advance: !!r.is_advance }))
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
    const shifts = Array.from(byLabel.values()).sort((a, b) => a.label.localeCompare(b.label))
    return { dispensers: dispensers.filter((d) => d.is_active), products, readings, series, unnamed, namedRows, customers, payRows, shifts }
  }, [date])
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error ?? 'Қате'} retry={reload} />
  const { dispensers, products, readings, series, unnamed, namedRows, customers, payRows, shifts } = data

  const dayReadings = readings.filter((r) => r.date === date)
  const alreadySaved = false // бір күнде бірнеше ауысым есебі болады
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
    if (!Number.isFinite(r.s)) errs.push(`${r.d.name}: кешегі цифрды енгізіңіз`)
    else if (r.liters > 5000) errs.push(`${r.d.name}: айырма ${fmtLiters(r.liters)} — өте көп, цифрларды тексеріңіз`)
    else if (r.liters > 0 && !(r.price > 0)) errs.push(`${r.d.name}: бір литр бағасын енгізіңіз`)
  })
  if (total > 0 && cash < 0) errs.push('Kaspi Gold мен қарыздың қосындысы жалпы сомадан артық болмауы керек')
  const canSave = !alreadySaved && touched.length > 0 && total > 0 && errs.length === 0

  const upd = (id: string, patch: Partial<Line>) => setLines({ ...lines, [id]: { ...(lines[id] ?? { end: '' }), ...patch } })

  // Тарих: күндер бойынша (тетрадьтағыдай)
  const dates = Array.from(new Set(readings.map((r) => r.date))).filter((x) => x < date).slice(-6)
  const hist = dates.map((day) => {
    const sp = series.find((x) => x.bucket === day)
    return { day, sp, per: dispensers.map((d) => { const r = [...readings].reverse().find((x) => x.dispenser_id === d.id && x.date === day); return r ? { end: r.end, liters: readings.filter((x) => x.dispenser_id === d.id && x.date === day).reduce((a, x) => a + x.liters, 0) } : null }) }
  })

  // Қарыз аттары (таңдалған күн үшін)
  const un = unnamed.find((u) => String(u.day).slice(0, 10) === date)
  const unnamedLeft = un ? Number(un.amount) : 0
  const namedSum = round2(namedRows.reduce((a, r) => a + r.amount, 0))
  const dayDebt = round2(unnamedLeft + namedSum)
  const known = customers.filter((c) => c.full_name !== 'Аты жазылмаған қарыз')
  const amtN = Number.isFinite(num(amt)) ? num(amt) : 0

  return (
    <>
      <Card title="Күндік есеп">
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="w-44"><Field label="Күні"><DateInput className="inp" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field></div>
          <div className="hidden overflow-hidden rounded-xl border border-slate-200 text-sm font-semibold min-[900px]:flex"><button type="button" className={`px-3 py-2 ${view === 'table' ? 'bg-navy-800 text-white' : 'bg-white text-slate-600'}`} onClick={() => setView('table')}>Кесте (тетрадь)</button><button type="button" className={`px-3 py-2 ${view === 'cards' ? 'bg-navy-800 text-white' : 'bg-white text-slate-600'}`} onClick={() => setView('cards')}>Карточкалар</button></div>
          <div className="w-32"><Field label="Ауысым уақыты"><input type="time" aria-label="Ауысым уақыты" className="inp" value={time} onChange={(e) => setTime(e.target.value)} /></Field></div>
        </div>

        {shifts.length > 0 && (
          <div className="mb-4 rounded-xl border border-slate-200">
            <div className="border-b border-slate-100 px-3 py-2 text-xs font-bold uppercase tracking-wide text-slate-500">Бұл күннің сақталған есептері (ауысымдар)</div>
            <ul className="divide-y divide-slate-100">
              {shifts.map((x) => (
                <li key={x.label} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="font-bold text-navy-800">{x.label ? x.label : 'Уақыт көрсетілмеген'}</span>
                  <span className="tabular-nums text-slate-600">{fmtLiters(x.liters)} · <b className="text-navy-800">{fmtMoney(x.total)}</b> · Kaspi {fmtMoney(x.card)} · нал {fmtMoney(x.cash)} · қарыз <span className="text-loss">{fmtMoney(x.debt)}</span></span>
                  <button className="btn-ghost btn-sm text-loss" aria-label={`${x.label || 'Есепті'} жою`} onClick={() => setDelShift(x.label)}>Жою</button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {view === 'table' && wide ? (
          <>
        <div className="overflow-x-auto">
          <table className="tbl text-center">
            <thead>
              <tr>
                <th rowSpan={2} className="text-left">Күні</th>
                {dispensers.map((d) => <th key={d.id} colSpan={2}>{d.name}<div className="text-xs font-semibold text-accent-dark">{products.find((p) => p.id === d.product_id)?.name}</div></th>)}
                <th rowSpan={2} className="num">Ортақ касса</th><th rowSpan={2} className="num">Kaspi Gold</th><th rowSpan={2} className="num">Қарыз</th><th rowSpan={2} className="num">Қолма-қол</th>
              </tr>
              <tr>{dispensers.map((d) => <><th key={d.id + 'a'} className="text-xs">Цифр</th><th key={d.id + 'b'} className="text-xs">Литр</th></>)}</tr>
            </thead>
            <tbody>
              {hist.map((h) => (
                <tr key={h.day} className="text-slate-600">
                  <td className="whitespace-nowrap text-left">{fmtDate(h.day)}</td>
                  {h.per.map((x, i) => <><td key={i + 'a'} className="tabular-nums">{x ? fmtLiters(x.end).replace(' л', '') : '—'}</td><td key={i + 'b'} className="tabular-nums">{x ? fmtLiters(x.liters).replace(' л', '') : '—'}</td></>)}
                  <td className="num font-semibold">{h.sp ? fmtMoney(h.sp.revenue) : '—'}</td><td className="num">{h.sp ? fmtMoney(h.sp.card) : '—'}</td><td className="num text-loss">{h.sp ? fmtMoney(h.sp.debt_sales) : '—'}</td><td className="num">{h.sp ? fmtMoney(h.sp.cash) : '—'}</td>
                </tr>
              ))}
              {alreadySaved ? (
                <tr className="bg-profit-soft font-semibold">
                  <td className="whitespace-nowrap text-left">{fmtDate(date)}</td>
                  {dispensers.map((d) => { const rs = dayReadings.filter((r) => r.dispenser_id === d.id); const end = rs.length ? rs[rs.length - 1].end : null; return <><td key={d.id + 'a'} className="tabular-nums">{end == null ? '—' : fmtLiters(end).replace(' л', '')}</td><td key={d.id + 'b'} className="tabular-nums">{fmtLiters(rs.reduce((a, r) => a + r.liters, 0)).replace(' л', '')}</td></> })}
                  {(() => { const sp = series.find((x) => x.bucket === date); return <><td className="num">{sp ? fmtMoney(sp.revenue) : '—'}</td><td className="num">{sp ? fmtMoney(sp.card) : '—'}</td><td className="num text-loss">{sp ? fmtMoney(sp.debt_sales) : '—'}</td><td className="num">{sp ? fmtMoney(sp.cash) : '—'}</td></> })()}
                </tr>
              ) : (
                <tr className="bg-accent-soft/60 align-top">
                  <td className="whitespace-nowrap text-left font-bold">{fmtDate(date)}</td>
                  {rows.map(({ d, p, l, sRaw, pRaw, liters: lt, sum }) => (
                    <><td key={d.id + 'a'} className="min-w-[8.5rem]">
                      <input inputMode="decimal" aria-label={`${d.name} кешегі цифр`} className="inp mb-1 !py-1 text-center text-xs text-slate-500" value={sRaw} onChange={(e) => upd(d.id, { start: e.target.value })} />
                      <input inputMode="decimal" aria-label={`${d.name} бүгінгі цифр`} placeholder="бүгін" className="inp !py-1.5 text-center font-bold" value={l.end} onChange={(e) => upd(d.id, { end: e.target.value })} />
                    </td>
                    <td key={d.id + 'b'} className="min-w-[6rem]">
                      <div className="font-bold tabular-nums">{Number.isFinite(lt) && l.end.trim() ? fmtLiters(lt).replace(' л', '') : '—'}</div>
                      <input inputMode="decimal" aria-label={`${d.name} бағасы`} className="inp mt-1 !py-1 text-center text-xs" title="Бір литр бағасы" value={pRaw} onChange={(e) => upd(d.id, { price: e.target.value })} />
                      <div className="mt-1 text-xs tabular-nums text-slate-600">{sum > 0 ? fmtMoney(sum) : ''}</div>
                    </td></>
                  ))}
                  <td className="num min-w-[7rem] text-lg font-extrabold">{fmtMoney(total)}</td>
                  <td className="min-w-[7rem]"><input inputMode="decimal" aria-label="Kaspi Gold сомасы" disabled={!allEntered} placeholder="0" className="inp text-right" value={card} onChange={(e) => setCard(e.target.value)} /></td>
                  <td className="min-w-[7rem]"><input inputMode="decimal" aria-label="Қарыз сомасы" disabled={!allEntered} placeholder="0" className="inp text-right" value={debt} onChange={(e) => setDebt(e.target.value)} /></td>
                  <td className={`num min-w-[7rem] text-lg font-extrabold ${cash < 0 ? 'text-loss' : 'text-profit'}`}>{fmtMoney(cash)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {!alreadySaved && (
          <div className="mt-4 grid gap-3 lg:grid-cols-5">
            <div className="rounded-xl bg-navy-800 p-4 text-white lg:col-span-2"><div className="text-xs uppercase tracking-wide text-slate-300">Ортақ касса (барлық колонка)</div><div className="text-3xl font-extrabold tabular-nums">{fmtMoney(total)}</div><div className="text-sm text-slate-300">{fmtLiters(liters)}</div></div>
            <div className="rounded-xl bg-slate-50 p-4"><div className="text-xs font-semibold uppercase text-slate-500">Kaspi Gold</div><div className="text-xl font-extrabold tabular-nums">{fmtMoney(cardN)}</div></div>
            <div className="rounded-xl bg-loss-soft p-4"><div className="text-xs font-semibold uppercase text-slate-500">Қарыз</div><div className="text-xl font-extrabold tabular-nums text-loss">{fmtMoney(debtN)}</div></div>
            <div className="rounded-xl bg-profit-soft p-4"><div className="text-xs font-semibold uppercase text-slate-500">Қолма-қол</div><div className={`text-xl font-extrabold tabular-nums ${cash < 0 ? 'text-loss' : 'text-profit'}`}>{fmtMoney(cash)}</div></div>
          </div>
        )}
          </>
        ) : (
          <>
        {/* 1. Әр колонканың есебі — бір бетте, астыға-астыға */}
        <div className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">1. Колонкалар бойынша</div>
        <div className="grid gap-3 md:grid-cols-3">
          {alreadySaved
            ? dispensers.map((d) => {
                const rs = dayReadings.filter((r) => r.dispenser_id === d.id)
                const end = rs.length ? rs[rs.length - 1].end : null
                const startV = rs.length ? rs[0].start : null
                const lt = rs.reduce((a, r) => a + r.liters, 0)
                return (
                  <div key={d.id} className="rounded-xl border border-slate-200 bg-profit-soft/50 p-3">
                    <div className="font-extrabold text-navy-800">{d.name} <span className="text-sm font-semibold text-accent-dark">{products.find((p) => p.id === d.product_id)?.name}</span></div>
                    <div className="mt-2 grid grid-cols-3 gap-2 text-center text-sm">
                      <div><div className="text-xs text-slate-500">Кеше</div><b className="tabular-nums">{startV == null ? '—' : fmtLiters(startV).replace(' л', '')}</b></div>
                      <div><div className="text-xs text-slate-500">Бүгін</div><b className="tabular-nums">{end == null ? '—' : fmtLiters(end).replace(' л', '')}</b></div>
                      <div><div className="text-xs text-slate-500">Литр</div><b className="tabular-nums">{fmtLiters(lt).replace(' л', '')}</b></div>
                    </div>
                  </div>
                )
              })
            : rows.map(({ d, p, l, sRaw, pRaw, s, e, liters: lt, sum }) => (
                <div key={d.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="font-extrabold text-navy-800">{d.name} <span className="text-sm font-semibold text-accent-dark">{p?.name}</span></div>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <label className="text-xs text-slate-500">Кешегі цифр
                      <input inputMode="decimal" aria-label={`${d.name} кешегі цифр`} placeholder="кешегі" className="inp mt-1 text-center" value={sRaw} onChange={(e) => upd(d.id, { start: e.target.value })} /></label>
                    <label className="text-xs text-slate-500">Бүгінгі цифр
                      <input inputMode="decimal" aria-label={`${d.name} бүгінгі цифр`} placeholder="бүгін" className="inp mt-1 text-center font-bold" value={l.end} onChange={(e) => upd(d.id, { end: e.target.value })} /></label>
                  </div>
                  {Number.isFinite(s) && Number.isFinite(e) && <div className="mt-2 rounded-lg bg-slate-50 p-2 text-center text-xs tabular-nums text-slate-600">{nf(Math.max(s, e))} − {nf(Math.min(s, e))} = <b className="text-navy-800">{nf(lt)} л</b>{e < s && <span className="ml-1 text-slate-400">(үлкен цифрдан кішісі алынды)</span>}</div>}
                  <div className="mt-2 grid grid-cols-3 items-end gap-2 text-center">
                    <div><div className="text-xs text-slate-500">Литр</div><b className="tabular-nums">{Number.isFinite(lt) && l.end.trim() ? fmtLiters(lt).replace(' л', '') : '—'}</b></div>
                    <label className="text-xs text-slate-500">Бағасы
                      <input inputMode="decimal" aria-label={`${d.name} бағасы`} className="inp mt-1 text-center" value={pRaw} onChange={(e) => upd(d.id, { price: e.target.value })} /></label>
                    <div><div className="text-xs text-slate-500">Сома</div><b className="tabular-nums text-navy-800">{sum > 0 ? fmtMoney(sum) : '—'}</b></div>
                  </div>
                </div>
              ))}
        </div>

        {/* 2. Толық ақша */}
        {(() => {
          const sp = alreadySaved ? series.find((x) => x.bucket === date) : null
          const T = sp ? sp.revenue : total
          const K = sp ? sp.card : cardN
          const D = sp ? sp.debt_sales : debtN
          const C = sp ? sp.cash : cash
          const L = alreadySaved ? dayReadings.reduce((a, r) => a + r.liters, 0) : liters
          return (
            <>
              <div className="mb-1 mt-5 text-xs font-bold uppercase tracking-wide text-slate-500">2. Толық ақша (барлық колонка қосылған)</div>
              <div className="rounded-xl bg-navy-800 p-4 text-white"><div className="text-3xl font-extrabold tabular-nums">{fmtMoney(T)}</div><div className="text-sm text-slate-300">Ортақ касса · {fmtLiters(L)}</div></div>

              <div className="mb-1 mt-5 text-xs font-bold uppercase tracking-wide text-slate-500">3. Қаншасы Kaspi, қолма-қол, қарыз</div>
              {!alreadySaved && !allEntered && <div className="mb-2 rounded-lg bg-accent-soft p-2 text-xs text-slate-700">Алдымен барлық колонканың бүгінгі цифрын енгізіңіз. Колонкадан сатылым болмаса, бүгінгі цифрға кешегіні жазыңыз. Сосын Kaspi мен қарыз ашылады.</div>}
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-slate-50 p-3"><div className="text-xs font-semibold uppercase text-slate-500">Kaspi Gold</div>
                  {alreadySaved ? <div className="text-xl font-extrabold tabular-nums">{fmtMoney(K)}</div> : <input inputMode="decimal" aria-label="Kaspi Gold сомасы" disabled={!allEntered} placeholder="0" className="inp mt-1 text-lg font-bold" value={card} onChange={(e) => setCard(e.target.value)} />}</div>
                <div className="rounded-xl bg-profit-soft p-3"><div className="text-xs font-semibold uppercase text-slate-500">Қолма-қол {alreadySaved ? '' : '(қалғаны)'}</div><div className={`text-xl font-extrabold tabular-nums ${C < 0 ? 'text-loss' : 'text-profit'}`}>{fmtMoney(C)}</div></div>
                <div className="rounded-xl bg-loss-soft p-3"><div className="text-xs font-semibold uppercase text-slate-500">Қарыз (аттары кейін)</div>
                  {alreadySaved ? <div className="text-xl font-extrabold tabular-nums text-loss">{fmtMoney(D)}</div> : <input inputMode="decimal" aria-label="Қарыз сомасы" disabled={!allEntered} placeholder="0" className="inp mt-1 text-lg font-bold" value={debt} onChange={(e) => setDebt(e.target.value)} />}</div>
              </div>
            </>
          )
        })()}
          </>
        )}
        {errs.length > 0 && <div className="mt-3 space-y-1">{errs.map((e) => <Alert key={e} tone="warn">{e}</Alert>)}</div>}
        {!alreadySaved && (
          <button className="btn-primary mt-4 w-full sm:w-auto" disabled={busy || !canSave} onClick={async () => {
            const payload = touched.map((r) => ({ dispenser_id: r.d.id, start: r.lo, end: r.hi, price: r.price > 0 ? r.price : null }))
            const res = await run(() => rpc('save_day_report', { p_date: date, p_readings: payload, p_card: cardN, p_debt: debtN, p_note: time || null }), 'Күндік есеп сақталды')
            if (res !== undefined) { setLines({}); setCard(''); setDebt(''); setTime(nowHHMM()); reload() }
          }}>{busy ? 'Күтіңіз…' : 'Күндік есепті сақтау'}</button>
        )}
      </Card>

      {(view === 'cards' || !wide) && hist.length > 0 && (
        <div className="mt-4">
          <Card title="Алдыңғы күндер (тетрадь)">
            <div className="overflow-x-auto">
              <table className="tbl text-center">
                <thead>
                  <tr>
                    <th rowSpan={2} className="text-left">Күні</th>
                    {dispensers.map((d) => <th key={d.id} colSpan={2}>{d.name}</th>)}
                    <th rowSpan={2} className="num">Ортақ касса</th><th rowSpan={2} className="num">Kaspi Gold</th><th rowSpan={2} className="num">Қарыз</th><th rowSpan={2} className="num">Қолма-қол</th>
                  </tr>
                  <tr>{dispensers.map((d) => <><th key={d.id + 'a'} className="text-xs">Цифр</th><th key={d.id + 'b'} className="text-xs">Литр</th></>)}</tr>
                </thead>
                <tbody>
                  {hist.map((h) => (
                    <tr key={h.day}>
                      <td className="whitespace-nowrap text-left">{fmtDate(h.day)}</td>
                      {h.per.map((x, i) => <><td key={i + 'a'} className="tabular-nums">{x ? fmtLiters(x.end).replace(' л', '') : '—'}</td><td key={i + 'b'} className="tabular-nums">{x ? fmtLiters(x.liters).replace(' л', '') : '—'}</td></>)}
                      <td className="num font-semibold">{h.sp ? fmtMoney(h.sp.revenue) : '—'}</td><td className="num">{h.sp ? fmtMoney(h.sp.card) : '—'}</td><td className="num text-loss">{h.sp ? fmtMoney(h.sp.debt_sales) : '—'}</td><td className="num">{h.sp ? fmtMoney(h.sp.cash) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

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
            const aCash = sum((x) => x.advance, 'cash'), aCard = sum((x) => x.advance, 'card')
            const allCash = round2(sCash + rCash + aCash), allCard = round2(sCard + rCard + aCard)
            return (
              <>
                {payRows.length > 0 ? (
                  <ul className="mb-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {payRows.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                        <span><span className="font-medium">{r.name}</span> <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-semibold ${r.advance ? 'bg-profit-soft text-profit' : 'bg-slate-100 text-slate-600'}`}>{r.advance ? 'артық ақша' : 'қарыз қайтарды'}</span></span>
                        <span className="tabular-nums"><b>{fmtMoney(r.amount)}</b> <span className="text-xs text-slate-500">{r.method === 'card' ? 'Kaspi Gold' : 'қолма-қол'}</span></span>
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
                  <div className="mt-2 text-xs text-slate-300">Сатылымнан: қолма-қол {fmtMoney(sCash)}, Kaspi {fmtMoney(sCard)} · Қарыз қайтарылды: {fmtMoney(rCash + rCard)} · Артық ақша: {fmtMoney(aCash + aCard)}</div>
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
