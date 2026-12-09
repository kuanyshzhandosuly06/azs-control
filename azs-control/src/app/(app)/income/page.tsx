'use client'
import { DateInput, MonthInput } from '@/components/DateInput'
import { useState } from 'react'
import { PageHeader, Card, Modal, Field, Stat, Loading, ErrorBox, Empty, Confirm } from '@/components/ui'
import Icon from '@/components/Icon'
import { useAction, useData } from '@/lib/hooks'
import { getSummary, rpc } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import { revenueByKind } from '@/lib/reports'
import { fmtDate, fmtLiters, fmtMoney, monthRange, monthTitle, thisMonth, todayISO } from '@/lib/format'
import { REPAY_LABEL } from '@/lib/labels'
import type { Income } from '@/lib/types'

const num = (s: string) => (s.trim() === '' ? 0 : Number(s.replace(',', '.')))

export default function IncomePage() {
  const [month, setMonth] = useState(thisMonth())
  const [form, setForm] = useState<{ title: string; amount: string; date: string; method: 'cash' | 'card'; note: string } | null>(null)
  const [del, setDel] = useState<Income | null>(null)
  const { busy, run } = useAction()
  const [from, to] = monthRange(month)

  const { data, error, loading, reload } = useData(async () => {
    const [s, inc] = await Promise.all([
      getSummary(from, to),
      sb().from('cash_transactions').select('*').eq('source_type', 'other_income').gte('tx_date', from).lte('tx_date', to).order('tx_date', { ascending: false }),
    ])
    if (inc.error) throw new Error(inc.error.message)
    return { s, inc: (inc.data as any[]).map((r) => ({ ...r, amount: Number(r.amount) })) as Income[] }
  }, [month])

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error ?? 'Қате'} retry={reload} />
  const k = revenueByKind(data.s)
  const rows = [['Бензин (АИ-92) сатылымы', k.ai92], ['Солярка (дизель) сатылымы', k.diesel], ['Газ сатылымы', k.gas], ['Автомай сатылымы', k.oil]] as const

  return (
    <>
      <PageHeader title="Кірістер" subtitle={monthTitle(month)}>
        <MonthInput className="inp !w-auto" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        <button className="btn-primary" onClick={() => setForm({ title: '', amount: '', date: todayISO(), method: 'cash', note: '' })}>+ Басқа кіріс</button>
      </PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Сатылымнан түскен кіріс" value={fmtMoney(data.s.revenue)} tone="profit" />
        <Stat label="Басқа кірістер" value={fmtMoney(data.s.other_income)} tone="profit" />
        <Stat label="Барлық кіріс" value={fmtMoney(data.s.revenue + data.s.other_income)} tone="accent" hint="Қарыз қайтарымы кірісге қосылмайды (ол бұрын сатылым болған)" />
      </div>

      <Card title="Кіріс көздері">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>Көз</th><th className="num">Литр</th><th className="num">Сома</th></tr></thead>
            <tbody>
              {rows.map(([n, v]) => <tr key={n}><td className="font-medium">{n}</td><td className="num">{fmtLiters(v.liters)}</td><td className="num font-semibold">{fmtMoney(v.revenue)}</td></tr>)}
              <tr><td className="font-medium">Басқа кірістер</td><td className="num">—</td><td className="num font-semibold">{fmtMoney(data.s.other_income)}</td></tr>
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="mt-4" title="Басқа кірістер тізімі">
        {data.inc.length === 0 ? <Empty text="Бұл айда басқа кіріс жоқ" /> : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Күні</th><th>Атауы</th><th>Түрі</th><th className="num">Сомасы</th><th>Түсініктеме</th><th /></tr></thead>
              <tbody>
                {data.inc.map((i) => (
                  <tr key={i.id}><td>{fmtDate(i.tx_date)}</td><td className="font-medium">{i.title}</td><td>{REPAY_LABEL[i.method]}</td><td className="num font-semibold text-profit">{fmtMoney(i.amount)}</td><td className="text-slate-500">{i.note}</td>
                    <td className="text-right"><button className="btn-ghost btn-sm text-loss" onClick={() => setDel(i)} aria-label="Жою"><Icon name="trash" className="h-4 w-4" /></button></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {form && (
        <Modal open title="Басқа кіріс қосу" onClose={() => setForm(null)}>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault()
            const r = await run(() => rpc('create_income', { p_title: form.title, p_amount: num(form.amount), p_date: form.date, p_method: form.method, p_note: form.note || null }), 'Кіріс сақталды')
            if (r !== undefined) { setForm(null); reload() }
          }}>
            <Field label="Атауы"><input className="inp" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Мысалы: дүкен жалдау, мойка" autoFocus /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Сомасы, ₸"><input inputMode="decimal" className="inp" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
              <Field label="Күні"><DateInput className="inp" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
            </div>
            <Field label="Төлем түрі"><select className="inp" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as 'cash' | 'card' })}>{(['cash', 'card'] as const).map((m) => <option key={m} value={m}>{REPAY_LABEL[m]}</option>)}</select></Field>
            <Field label="Түсініктеме"><input className="inp" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setForm(null)}>Бас тарту</button><button className="btn-primary" disabled={busy || num(form.amount) <= 0}>Сақтау</button></div>
          </form>
        </Modal>
      )}
      <Confirm open={!!del} busy={busy} title="Кірісті жою" text={del && <>«{del.title}» — {fmtMoney(del.amount)} жойылады.</>} onNo={() => setDel(null)}
        onYes={async () => { if (!del) return; const r = await run(() => rpc('delete_income', { p_id: del.id }), 'Кіріс жойылды'); if (r !== undefined) { setDel(null); reload() } }} />
    </>
  )
}
