'use client'
import { DateInput } from '@/components/DateInput'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { PageHeader, Card, Modal, Field, Alert, Loading, ErrorBox, Empty, Confirm } from '@/components/ui'
import Icon from '@/components/Icon'
import { useAction, useData } from '@/lib/hooks'
import { getDispensers, getProducts, getSummary, rpc } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import { checkMeter } from '@/lib/calc'
import { fmtDate, fmtLiters, fmtMoney, monthRange, thisMonth, thisYear, todayISO, yearRange } from '@/lib/format'
import type { Dispenser, Reading } from '@/lib/types'

const num = (s: string) => (s.trim() === '' ? NaN : Number(s.replace(',', '.')))

export default function DispensersPage() {
  const today = todayISO()
  const [meterFor, setMeterFor] = useState<Dispenser | null>(null)
  const [delR, setDelR] = useState<Reading | null>(null)
  const [initFor, setInitFor] = useState<Dispenser | null>(null)
  const { busy, run } = useAction()

  const { data, error, loading, reload } = useData(async () => {
    const [dispensers, products, d, m, y, rd] = await Promise.all([
      getDispensers(), getProducts(), getSummary(today, today), getSummary(...monthRange(thisMonth())), getSummary(...yearRange(thisYear())),
      sb().from('dispenser_readings').select('*').order('reading_date', { ascending: false }).order('created_at', { ascending: false }).limit(200),
    ])
    if (rd.error) throw new Error(rd.error.message)
    const readings = (rd.data as any[]).map((r) => ({ ...r, start_reading: Number(r.start_reading), end_reading: Number(r.end_reading), liters: Number(r.liters) })) as Reading[]
    return { dispensers, products, d, m, y, readings }
  })

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error ?? 'Қате'} retry={reload} />
  const { dispensers, products, d, m, y, readings } = data
  const st = (s: typeof d, id: string) => s.by_dispenser.find((x) => x.dispenser_id === id)

  return (
    <>
      <PageHeader title="Колонкалар" subtitle="Әр колонкаға жеке есеп: есептегіш көрсеткіші, күндік, айлық және жылдық нәтиже" />

      <div className="grid gap-4 lg:grid-cols-3">
        {dispensers.map((disp) => {
          const p = products.find((x) => x.id === disp.product_id)
          const hasReadings = readings.some((r) => r.dispenser_id === disp.id)
          return (
            <Card key={disp.id}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-lg font-extrabold text-navy-800">{disp.name}</div>
                  <div className="text-sm text-accent-dark font-semibold">{p?.name}</div>
                </div>
                <div className="text-right"><div className="text-xs text-slate-500">Бір литр бағасы</div><div className="text-lg font-bold">{p?.sell_price ? fmtMoney(p.sell_price) : <Link href="/settings" className="text-sm text-accent underline">енгізу</Link>}</div></div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-sm">
                <div><div className="text-xs text-slate-500">Бастапқы есептегіш</div><b className="tabular-nums">{fmtLiters(disp.meter_start)}</b></div>
                <div><div className="text-xs text-slate-500">Соңғы есептегіш</div><b className="tabular-nums">{fmtLiters(disp.meter_last)}</b></div>
              </div>

              <table className="tbl mt-3">
                <thead><tr><th>Кезең</th><th className="num">Литр</th><th className="num">Сатылым</th></tr></thead>
                <tbody>
                  {([['Бүгін', d], ['Осы ай', m], ['Осы жыл', y]] as const).map(([label, s]) => (
                    <tr key={label}><td>{label}</td><td className="num">{fmtLiters(st(s, disp.id)?.liters ?? 0)}</td><td className="num font-semibold">{fmtMoney(st(s, disp.id)?.revenue ?? 0)}</td></tr>
                  ))}
                </tbody>
              </table>

              <div className="mt-3 flex flex-wrap gap-2">
                <button className="btn-primary btn-sm" onClick={() => setMeterFor(disp)}>Көрсеткіш енгізу</button>
                {!hasReadings && <button className="btn-ghost btn-sm" onClick={() => setInitFor(disp)}>Бастапқы көрсеткішті өзгерту</button>}
              </div>
            </Card>
          )
        })}
      </div>

      <Card className="mt-4" title="Есептегіш көрсеткіштерінің тарихы">
        {readings.length === 0 ? <Empty text="Көрсеткіш әлі енгізілмеген" /> : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Күні</th><th>Колонка</th><th className="num">Бастапқы</th><th className="num">Соңғы</th><th className="num">Сатылған литр</th><th>Түсініктеме</th><th /></tr></thead>
              <tbody>
                {readings.map((r) => (
                  <tr key={r.id}>
                    <td>{fmtDate(r.reading_date)}</td><td>{dispensers.find((x) => x.id === r.dispenser_id)?.name}</td>
                    <td className="num">{r.start_reading}</td><td className="num">{r.end_reading}</td><td className="num font-semibold">{fmtLiters(r.liters)}</td>
                    <td className="text-slate-500">{r.note}</td>
                    <td className="text-right"><button className="btn-ghost btn-sm text-loss" onClick={() => setDelR(r)} aria-label="Жою"><Icon name="trash" className="h-4 w-4" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {meterFor && <MeterModal disp={meterFor} productName={products.find((p) => p.id === meterFor.product_id)?.name ?? ''} onClose={() => setMeterFor(null)}
        busy={busy} onSave={async (date, start, end, note) => {
          const r = await run(() => rpc('add_meter_reading', { p_dispenser: meterFor.id, p_date: date, p_start: start, p_end: end, p_note: note || null }), 'Көрсеткіш сақталды')
          if (r !== undefined) { setMeterFor(null); reload() }
        }} />}

      {initFor && <InitModal disp={initFor} onClose={() => setInitFor(null)} busy={busy} onSave={async (v) => {
        const r = await run(async () => {
          const { error: e } = await sb().from('dispensers').update({ meter_start: v, meter_last: v }).eq('id', initFor.id)
          if (e) throw new Error(e.message)
          return true
        }, 'Бастапқы көрсеткіш сақталды')
        if (r) { setInitFor(null); reload() }
      }} />}

      <Confirm open={!!delR} busy={busy} title="Көрсеткішті жою" text="Бұл есептегіш жазбасы жойылады. Сатылымдар мен қойма өзгермейді." onNo={() => setDelR(null)}
        onYes={async () => { if (!delR) return; const r = await run(() => rpc('delete_meter_reading', { p_id: delR.id }), 'Көрсеткіш жойылды'); if (r !== undefined) { setDelR(null); reload() } }} />
    </>
  )
}

function MeterModal({ disp, productName, onClose, onSave, busy }: { disp: Dispenser; productName: string; onClose: () => void; onSave: (date: string, s: number, e: number, note: string) => void; busy: boolean }) {
  const [date, setDate] = useState(todayISO())
  const [start, setStart] = useState(String(disp.meter_last || ''))
  const [end, setEnd] = useState('')
  const [note, setNote] = useState('')
  const [recorded, setRecorded] = useState<number | null>(null)

  useEffect(() => {
    let alive = true
    getSummary(date, date).then((s) => { if (alive) setRecorded(s.by_dispenser.find((x) => x.dispenser_id === disp.id)?.liters ?? 0) }).catch(() => setRecorded(null))
    return () => { alive = false }
  }, [date, disp.id])

  const s = num(start), e = num(end)
  const res = checkMeter(s, e, disp.meter_last)
  const ready = end.trim() !== '' && start.trim() !== '' && !res.error
  const diff = recorded == null || !ready ? null : Math.round((res.liters - recorded) * 1000) / 1000

  return (
    <Modal open title={`${disp.name} — есептегіш көрсеткіші`} onClose={onClose}>
      <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); if (ready) onSave(date, s, e, note) }}>
        <div className="text-sm text-slate-500">{productName} · соңғы жазылған көрсеткіш: <b>{disp.meter_last}</b></div>
        <Field label="Күні"><DateInput className="inp" value={date} onChange={(ev) => setDate(ev.target.value)} required /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Бастапқы көрсеткіш"><input inputMode="decimal" className="inp" value={start} onChange={(ev) => setStart(ev.target.value)} required /></Field>
          <Field label="Соңғы көрсеткіш"><input inputMode="decimal" className="inp" value={end} onChange={(ev) => setEnd(ev.target.value)} required autoFocus /></Field>
        </div>
        {end.trim() !== '' && res.error && <Alert tone="error">{res.error}</Alert>}
        {ready && res.warning && <Alert tone="warn">{res.warning}</Alert>}
        {ready && (
          <div className="rounded-xl bg-slate-50 p-3 text-sm">
            <div>Сатылған литр = {e} − {s} = <b className="text-lg text-navy-800">{fmtLiters(res.liters)}</b></div>
            {recorded != null && (
              <div className="mt-2 border-t border-slate-200 pt-2">
                Осы күні жүйеде тіркелген сатылым: <b>{fmtLiters(recorded)}</b>
                {diff !== null && Math.abs(diff) < 0.0005 && <div className="font-semibold text-profit">✓ Есептегіш пен сатылым сәйкес</div>}
                {diff !== null && diff > 0.0005 && (
                  <div className="mt-1 text-loss">Тіркелмеген айырма: <b>{fmtLiters(diff)}</b>
                    <Link className="btn-ghost btn-sm ml-2" href={`/sales?new=1&product=${disp.product_id}&dispenser=${disp.id}&liters=${diff}&date=${date}`}>Сатылым ретінде енгізу</Link>
                  </div>
                )}
                {diff !== null && diff < -0.0005 && <div className="text-loss">Сатылым есептегіштен {fmtLiters(-diff)} артық тіркелген. Енгізілген сатылымдарды тексеріңіз.</div>}
              </div>
            )}
          </div>
        )}
        <Field label="Түсініктеме"><input className="inp" value={note} onChange={(ev) => setNote(ev.target.value)} /></Field>
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Бас тарту</button><button className="btn-primary" disabled={!ready || busy}>Сақтау</button></div>
      </form>
    </Modal>
  )
}

function InitModal({ disp, onClose, onSave, busy }: { disp: Dispenser; onClose: () => void; onSave: (v: number) => void; busy: boolean }) {
  const [v, setV] = useState(String(disp.meter_start))
  const ok = !isNaN(num(v)) && num(v) >= 0
  return (
    <Modal open title={`${disp.name} — бастапқы көрсеткіш`} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ok) onSave(num(v)) }}>
        <Field label="Есептегіштің бастапқы көрсеткіші"><input inputMode="decimal" className="inp" value={v} onChange={(e) => setV(e.target.value)} autoFocus /></Field>
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Бас тарту</button><button className="btn-primary" disabled={!ok || busy}>Сақтау</button></div>
      </form>
    </Modal>
  )
}
