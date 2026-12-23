'use client'
import { DateInput, MonthInput } from '@/components/DateInput'
import { useState } from 'react'
import { PageHeader, Card, Modal, Field, Stat, Loading, ErrorBox, Empty, Confirm, Alert } from '@/components/ui'
import Icon from '@/components/Icon'
import { useAction, useData } from '@/lib/hooks'
import { getSummary, rpc } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import { fmtDate, fmtMoney, monthRange, monthTitle, thisMonth, todayISO } from '@/lib/format'
import { EXPENSE_CATEGORIES, REPAY_LABEL } from '@/lib/labels'
import type { Expense } from '@/lib/types'

const num = (s: string) => (s.trim() === '' ? 0 : Number(s.replace(',', '.')))
type F = { id?: string; title: string; amount: string; date: string; category: string; method: 'cash' | 'card'; note: string }

export default function ExpensesPage() {
  const [month, setMonth] = useState(thisMonth())
  const [cat, setCat] = useState('')
  const [form, setForm] = useState<F | null>(null)
  const [del, setDel] = useState<Expense | null>(null)
  const { busy, run } = useAction()
  const [from, to] = monthRange(month)

  const { data, error, loading, reload } = useData(async () => {
    const [s, ex] = await Promise.all([
      getSummary(from, to),
      sb().from('expenses').select('*').gte('expense_date', from).lte('expense_date', to).order('expense_date', { ascending: false }).order('created_at', { ascending: false }),
    ])
    if (ex.error) throw new Error(ex.error.message)
    return { s, ex: (ex.data as any[]).map((r) => ({ ...r, amount: Number(r.amount) })) as Expense[] }
  }, [month])

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error ?? 'Қате'} retry={reload} />
  const list = data.ex.filter((e) => !cat || e.category === cat)
  const blank = (): F => ({ title: '', amount: '', date: todayISO(), category: 'other', method: 'cash', note: '' })

  return (
    <>
      <PageHeader title="Шығындар" subtitle={monthTitle(month)}>
        <MonthInput className="inp !w-auto" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        <button className="btn-primary" onClick={() => setForm(blank())}>+ Жаңа шығын</button>
      </PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Жалпы шығын" value={fmtMoney(data.s.expenses)} tone="loss" />
        {Object.entries(EXPENSE_CATEGORIES).filter(([k]) => (data.s.expenses_by_category[k] ?? 0) > 0).map(([k, n]) => (
          <Stat key={k} label={n} value={fmtMoney(data.s.expenses_by_category[k])} />
        ))}
      </div>
      <div className="mb-4"><Alert tone="info">Жанармай сатып алу: <b>{fmtMoney(data.s.purchases_total)}</b> — бұл қойма есебінде және өзіндік құн арқылы есептеледі, сондықтан шығынға қайта қосылмайды.</Alert></div>

      <Card title="Шығындар тізімі" right={<select className="inp !w-auto" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Барлық санат</option>{Object.entries(EXPENSE_CATEGORIES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>}>
        {list.length === 0 ? <Empty text="Бұл кезеңде шығын жоқ" /> : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Күні</th><th>Атауы</th><th>Санаты</th><th>Төлем</th><th className="num">Сомасы</th><th>Түсініктеме</th><th /></tr></thead>
              <tbody>
                {list.map((e) => (
                  <tr key={e.id}>
                    <td>{fmtDate(e.expense_date)}</td><td className="font-medium">{e.title}</td><td>{EXPENSE_CATEGORIES[e.category]}</td><td>{REPAY_LABEL[e.method]}</td>
                    <td className="num font-semibold text-loss">{fmtMoney(e.amount)}</td><td className="text-slate-500">{e.note}</td>
                    <td className="whitespace-nowrap text-right">
                      <button className="btn-ghost btn-sm" onClick={() => setForm({ id: e.id, title: e.title, amount: String(e.amount), date: e.expense_date.slice(0, 10), category: e.category, method: e.method, note: e.note ?? '' })} aria-label="Өзгерту"><Icon name="edit" className="h-4 w-4" /></button>{' '}
                      <button className="btn-ghost btn-sm text-loss" onClick={() => setDel(e)} aria-label="Жою"><Icon name="trash" className="h-4 w-4" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr className="font-bold"><td colSpan={4} className="px-3 py-3">Барлығы</td><td className="num px-3 text-loss">{fmtMoney(list.reduce((a, e) => a + e.amount, 0))}</td><td colSpan={2} /></tr></tfoot>
            </table>
          </div>
        )}
      </Card>

      {form && (
        <Modal open title={form.id ? 'Шығынды өзгерту' : 'Жаңа шығын'} onClose={() => setForm(null)}>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault()
            const a = { p_title: form.title, p_amount: num(form.amount), p_date: form.date, p_category: form.category, p_note: form.note || null, p_method: form.method }
            const r = await run(() => form.id ? rpc('update_expense', { p_id: form.id, ...a }) : rpc('create_expense', a), 'Шығын сақталды')
            if (r !== undefined) { setForm(null); reload() }
          }}>
            <Field label="Шығынның атауы"><input className="inp" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} autoFocus placeholder="Мысалы: оператор жалақысы" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Сомасы, ₸"><input inputMode="decimal" className="inp" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
              <Field label="Күні"><DateInput className="inp" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
              <Field label="Санаты"><select className="inp" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{Object.entries(EXPENSE_CATEGORIES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Field>
              <Field label="Төлем түрі"><select className="inp" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as 'cash' | 'card' })}>{(['cash', 'card'] as const).map((m) => <option key={m} value={m}>{REPAY_LABEL[m]}</option>)}</select></Field>
            </div>
            <Field label="Түсініктеме"><textarea className="inp" rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setForm(null)}>Бас тарту</button><button className="btn-primary" disabled={busy || num(form.amount) <= 0 || !form.title.trim()}>Сақтау</button></div>
          </form>
        </Modal>
      )}
      <Confirm open={!!del} busy={busy} title="Шығынды жою" text={del && <>«{del.title}» — {fmtMoney(del.amount)} жойылады.</>} onNo={() => setDel(null)}
        onYes={async () => { if (!del) return; const r = await run(() => rpc('delete_expense', { p_id: del.id }), 'Шығын жойылды'); if (r !== undefined) { setDel(null); reload() } }} />
    </>
  )
}
