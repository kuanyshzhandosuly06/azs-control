'use client'
import { useState } from 'react'
import { PageHeader, Card, Modal, Field, Stat, Loading, ErrorBox, Empty, Chip, Alert, Confirm } from '@/components/ui'
import Icon from '@/components/Icon'
import { useAction, useData } from '@/lib/hooks'
import { rpc } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import { fmtLiters, fmtMoney } from '@/lib/format'

type Shift = { id: string; operator: string; started_at: string; ended_at: string | null; opening_cash: number; expected_cash: number | null; counted_cash: number | null; difference: number | null; sales_total: number | null; sales_liters: number | null; note: string | null }
const num = (s: string) => (s.trim() === '' ? 0 : Number(s.replace(',', '.')))
const dt = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export default function ShiftsPage() {
  const { busy, run } = useAction()
  const [start, setStart] = useState<{ op: string; cash: string } | null>(null)
  const [end, setEnd] = useState<{ counted: string; note: string } | null>(null)
  const [del, setDel] = useState<string | null>(null)
  const [last, setLast] = useState<{ expected: number; counted: number; difference: number; sales_total: number } | null>(null)

  const { data, error, loading, reload } = useData(async () => {
    const { data, error } = await sb().from('shifts').select('*').order('started_at', { ascending: false }).limit(100)
    if (error) throw new Error(error.message)
    return (data as any[]).map((r) => ({ ...r, opening_cash: Number(r.opening_cash), expected_cash: r.expected_cash == null ? null : Number(r.expected_cash), counted_cash: r.counted_cash == null ? null : Number(r.counted_cash), difference: r.difference == null ? null : Number(r.difference), sales_total: r.sales_total == null ? null : Number(r.sales_total), sales_liters: r.sales_liters == null ? null : Number(r.sales_liters) })) as Shift[]
  })
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error ?? 'Қате'} retry={reload} />
  const open = data.find((s) => !s.ended_at)

  return (
    <>
      <PageHeader title="Ауысымдар" subtitle="Оператор ауысымы: басында және соңында кассаны салыстыру">
        {open ? <button className="btn-primary" onClick={() => setEnd({ counted: '', note: '' })}>Ауысымды жабу</button> : <button className="btn-primary" onClick={() => setStart({ op: '', cash: '0' })}>+ Ауысымды ашу</button>}
      </PageHeader>

      {last && (
        <div className="mb-4"><Alert tone={Math.abs(last.difference) < 0.01 ? 'ok' : 'warn'}>
          Ауысым жабылды. Күтілген касса: <b>{fmtMoney(last.expected)}</b>, саналған: <b>{fmtMoney(last.counted)}</b>. Айырма: <b>{fmtMoney(last.difference)}</b>
          {last.difference < 0 ? ' — касса жетіспейді' : last.difference > 0 ? ' — касса артық' : ' — касса сәйкес'}. Ауысымдағы сатылым: {fmtMoney(last.sales_total)}.
        </Alert></div>
      )}

      {open && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Stat label="Ашық ауысым" value={open.operator} tone="accent" hint={`Басталды: ${dt(open.started_at)}`} />
          <Stat label="Басындағы касса" value={fmtMoney(open.opening_cash)} />
          <div className="panel flex items-center p-4 text-sm text-slate-600">Ауысымды жапқанда жүйе қолма-қол кассаны өзі есептейді: басындағы + түскен − шыққан. Сіз саналған ақшаны енгізесіз.</div>
        </div>
      )}

      <Card title="Ауысымдар тарихы">
        {data.length === 0 ? <Empty text="Әлі ауысым жоқ" /> : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Оператор</th><th>Басталды</th><th>Аяқталды</th><th className="num">Сатылым</th><th className="num">Литр</th><th className="num">Күтілген касса</th><th className="num">Саналған</th><th className="num">Айырма</th><th /></tr></thead>
              <tbody>
                {data.map((s) => (
                  <tr key={s.id}>
                    <td className="font-medium">{s.operator}</td><td>{dt(s.started_at)}</td>
                    <td>{s.ended_at ? dt(s.ended_at) : <Chip tone="orange">Ашық</Chip>}</td>
                    <td className="num">{s.sales_total == null ? '—' : fmtMoney(s.sales_total)}</td>
                    <td className="num">{s.sales_liters == null ? '—' : fmtLiters(s.sales_liters)}</td>
                    <td className="num">{s.expected_cash == null ? '—' : fmtMoney(s.expected_cash)}</td>
                    <td className="num">{s.counted_cash == null ? '—' : fmtMoney(s.counted_cash)}</td>
                    <td className={`num font-bold ${s.difference == null ? '' : s.difference < 0 ? 'text-loss' : s.difference > 0 ? 'text-accent' : 'text-profit'}`}>{s.difference == null ? '—' : fmtMoney(s.difference)}</td>
                    <td className="text-right">{s.ended_at && <button className="btn-ghost btn-sm text-loss" onClick={() => setDel(s.id)} aria-label="Жою"><Icon name="trash" className="h-4 w-4" /></button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {start && (
        <Modal open title="Ауысымды ашу" onClose={() => setStart(null)}>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault()
            const r = await run(() => rpc('start_shift', { p_operator: start.op, p_opening_cash: num(start.cash) }), 'Ауысым ашылды')
            if (r !== undefined) { setStart(null); setLast(null); reload() }
          }}>
            <Field label="Оператордың аты"><input className="inp" required autoFocus value={start.op} onChange={(e) => setStart({ ...start, op: e.target.value })} /></Field>
            <Field label="Кассадағы қолма-қол ақша (басында), ₸"><input inputMode="decimal" className="inp" value={start.cash} onChange={(e) => setStart({ ...start, cash: e.target.value })} /></Field>
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setStart(null)}>Бас тарту</button><button className="btn-primary" disabled={busy || !start.op.trim()}>Ашу</button></div>
          </form>
        </Modal>
      )}

      {end && open && (
        <Modal open title="Ауысымды жабу" onClose={() => setEnd(null)}>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault()
            const r = await run(() => rpc<{ expected: number; counted: number; difference: number; sales_total: number }>('end_shift', { p_id: open.id, p_counted: num(end.counted), p_note: end.note || null }), 'Ауысым жабылды')
            if (r) { setEnd(null); setLast({ expected: Number(r.expected), counted: Number(r.counted), difference: Number(r.difference), sales_total: Number(r.sales_total) }); reload() }
          }}>
            <p className="text-sm text-slate-600">Кассадағы нақты қолма-қол ақшаны санап, сомасын жазыңыз. Жүйе күтілген сомамен салыстырады.</p>
            <Field label="Кассадағы саналған ақша, ₸"><input inputMode="decimal" className="inp" required autoFocus value={end.counted} onChange={(e) => setEnd({ ...end, counted: e.target.value })} /></Field>
            <Field label="Түсініктеме"><input className="inp" value={end.note} onChange={(e) => setEnd({ ...end, note: e.target.value })} /></Field>
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setEnd(null)}>Бас тарту</button><button className="btn-primary" disabled={busy || end.counted.trim() === ''}>Жабу</button></div>
          </form>
        </Modal>
      )}

      <Confirm open={!!del} busy={busy} title="Ауысымды жою" text="Ауысым жазбасы жойылады. Сатылым мен касса өзгермейді." onNo={() => setDel(null)}
        onYes={async () => { if (!del) return; const r = await run(() => rpc('delete_shift', { p_id: del }), 'Жойылды'); if (r !== undefined) { setDel(null); reload() } }} />
    </>
  )
}
