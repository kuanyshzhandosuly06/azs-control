'use client'
import { useState } from 'react'
import Link from 'next/link'
import { PageHeader, Card, Field, Stat, Loading, ErrorBox, Alert } from '@/components/ui'
import { DateInput } from '@/components/DateInput'
import { useAction, useData } from '@/lib/hooks'
import { getDispensers, getProducts, rpc } from '@/lib/api'
import { fmtLiters, fmtMoney, round2, todayISO } from '@/lib/format'

const num = (s: string | undefined) => (s == null || s.trim() === '' ? NaN : Number(s.replace(',', '.')))
type Line = { start: string; end: string; price: string }
type Result = { total: number; liters: number; cash: number; card: number; debt: number; sales: number }

/** Күндік есеп: әр колонканың кешегі және бүгінгі цифры → литр → сома; Kaspi / қарыз / қолма-қол */
export default function DayReportPage() {
  const [date, setDate] = useState(todayISO())
  const [lines, setLines] = useState<Record<string, Line>>({})
  const [card, setCard] = useState('')
  const [debt, setDebt] = useState('')
  const [done, setDone] = useState<Result | null>(null)
  const { busy, run } = useAction()

  const { data, error, loading, reload } = useData(async () => {
    const [dispensers, products] = await Promise.all([getDispensers(), getProducts()])
    return { dispensers: dispensers.filter((d) => d.is_active), products }
  })
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error ?? 'Қате'} retry={reload} />
  const { dispensers, products } = data

  const get = (id: string, meterLast: number, sell: number): Line => lines[id] ?? { start: String(meterLast), end: '', price: sell ? String(sell) : '' }
  const rows = dispensers.map((d) => {
    const p = products.find((x) => x.id === d.product_id)
    const l = get(d.id, Number(d.meter_last), Number(p?.sell_price ?? 0))
    const s = num(l.start), e = num(l.end), price = num(l.price)
    const liters = Number.isFinite(s) && Number.isFinite(e) ? round2((e - s) * 1000) / 1000 : NaN
    const sum = Number.isFinite(liters) && liters > 0 && Number.isFinite(price) ? round2(liters * price) : 0
    return { d, p, l, s, e, price, liters, sum }
  })
  const touched = rows.filter((r) => r.l.end.trim() !== '')
  const total = round2(touched.reduce((a, r) => a + r.sum, 0))
  const liters = touched.reduce((a, r) => a + (Number.isFinite(r.liters) ? r.liters : 0), 0)
  const cardN = Number.isFinite(num(card)) ? num(card) : 0
  const debtN = Number.isFinite(num(debt)) ? num(debt) : 0
  const cash = round2(total - cardN - debtN)
  const errs: string[] = []
  touched.forEach((r) => {
    if (!Number.isFinite(r.s)) errs.push(`${r.d.name}: кешегі көрсеткішті енгізіңіз`)
    else if (r.e < r.s) errs.push(`${r.d.name}: бүгінгі көрсеткіш кешегіден кем болмауы керек`)
    else if (r.liters > 0 && !(r.price > 0)) errs.push(`${r.d.name}: бір литр бағасын енгізіңіз`)
  })
  if (touched.length > 0 && total > 0 && cash < 0) errs.push('Kaspi мен қарыздың қосындысы жалпы сомадан артық болмауы керек')
  const canSave = touched.length > 0 && total > 0 && errs.length === 0 && cardN >= 0 && debtN >= 0

  const set = (id: string, meterLast: number, sell: number, patch: Partial<Line>) => setLines({ ...lines, [id]: { ...get(id, meterLast, sell), ...patch } })

  return (
    <>
      <PageHeader title="Күндік есеп" subtitle="Әр колонканың кешегі және бүгінгі цифрын жазыңыз: жүйе литр мен соманы өзі есептейді" />

      {done && (
        <div className="mb-4"><Alert tone="ok">
          Есеп сақталды: <b>{fmtLiters(done.liters)}</b>, жалпы сома <b>{fmtMoney(done.total)}</b>. Қолма-қол <b>{fmtMoney(done.cash)}</b> · Kaspi <b>{fmtMoney(done.card)}</b> · Қарыз <b>{fmtMoney(done.debt)}</b>.
          {done.debt > 0 && <> Қарыздың аттарын <Link href="/debts" className="font-semibold underline">«Қарыздар»</Link> бетінде кейін бөліп жазасыз.</>}
        </Alert></div>
      )}

      <Card>
        <div className="mb-4 max-w-xs"><Field label="Күні"><DateInput className="inp" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field></div>
        <div className="space-y-3">
          {rows.map(({ d, p, l, liters: lt, sum }) => (
            <div key={d.id} className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 p-3 lg:grid-cols-12 lg:items-end">
              <div className="col-span-2 lg:col-span-3"><div className="font-bold text-navy-800">{d.name}</div><div className="text-sm font-semibold text-accent-dark">{p?.name}</div></div>
              <Field label="Кешегі цифр"><input inputMode="decimal" className="inp lg:col-span-2" value={l.start} onChange={(e) => set(d.id, Number(d.meter_last), Number(p?.sell_price ?? 0), { start: e.target.value })} /></Field>
              <div className="lg:col-span-2"><Field label="Бүгінгі цифр"><input inputMode="decimal" className="inp" aria-label={`${d.name} бүгінгі цифр`} value={l.end} onChange={(e) => set(d.id, Number(d.meter_last), Number(p?.sell_price ?? 0), { end: e.target.value })} /></Field></div>
              <div className="lg:col-span-1"><Field label="Баға"><input inputMode="decimal" className="inp" value={l.price} onChange={(e) => set(d.id, Number(d.meter_last), Number(p?.sell_price ?? 0), { price: e.target.value })} /></Field></div>
              <div className="col-span-2 text-right lg:col-span-4">
                <div className="text-xs text-slate-500">Литр: <b className="text-slate-800">{Number.isFinite(lt) && l.end.trim() ? fmtLiters(lt) : '—'}</b></div>
                <div className="text-lg font-extrabold text-navy-800">{sum > 0 ? fmtMoney(sum) : '—'}</div>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Ақша қалай түсті">
          <div className="space-y-3">
            <div className="rounded-xl bg-slate-50 p-3 text-sm"><span className="text-slate-600">Барлық колонканың жалпы сомасы:</span> <b className="text-xl text-navy-800">{fmtMoney(total)}</b> <span className="text-slate-500">· {fmtLiters(liters)}</span></div>
            <Field label="Kaspi / карта, ₸"><input inputMode="decimal" className="inp" value={card} onChange={(e) => setCard(e.target.value)} placeholder="0" /></Field>
            <Field label="Қарыз (жалпы, аттарынсыз), ₸"><input inputMode="decimal" className="inp" value={debt} onChange={(e) => setDebt(e.target.value)} placeholder="0" /></Field>
            <div className="rounded-xl bg-profit-soft p-3 text-sm"><span className="text-slate-600">Қолма-қол (қалғаны):</span> <b className={`text-xl ${cash < 0 ? 'text-loss' : 'text-profit'}`}>{fmtMoney(cash)}</b></div>
          </div>
        </Card>
        <Card title="Қорытынды">
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Қолма-қол" value={fmtMoney(Math.max(cash, 0))} tone="profit" />
            <Stat label="Kaspi / карта" value={fmtMoney(cardN)} />
            <Stat label="Қарыз" value={fmtMoney(debtN)} tone={debtN > 0 ? 'loss' : 'default'} />
            <Stat label="Жалпы" value={fmtMoney(total)} tone="accent" />
          </div>
          {errs.length > 0 && <div className="mt-3 space-y-1">{errs.map((e) => <Alert key={e} tone="warn">{e}</Alert>)}</div>}
          <p className="mt-3 text-xs text-slate-500">Қарыздың аттары кейін біртіндеп жазылады: «Қарыздар» бетіндегі «Аты жазылмаған қарыз» арқылы. Есепті сақтағанда әр колонкаға есептегіш көрсеткіші мен сатылым жазылады, қойма азаяды.</p>
          <button className="btn-primary mt-3 w-full" disabled={busy || !canSave} onClick={async () => {
            const payload = touched.map((r) => ({ dispenser_id: r.d.id, start: r.s, end: r.e, price: r.price > 0 ? r.price : null }))
            const res = await run(() => rpc<Result>('save_day_report', { p_date: date, p_readings: payload, p_card: cardN, p_debt: debtN, p_note: null }), 'Күндік есеп сақталды')
            if (res !== undefined) { setDone(res); setLines({}); setCard(''); setDebt(''); reload() }
          }}>{busy ? 'Күтіңіз…' : 'Есепті сақтау'}</button>
        </Card>
      </div>
    </>
  )
}
