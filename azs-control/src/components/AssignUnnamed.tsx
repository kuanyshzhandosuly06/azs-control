'use client'
import { useState } from 'react'
import { Modal, Alert } from '@/components/ui'
import { useAction } from '@/lib/hooks'
import { rpc } from '@/lib/api'
import { fmtDate, fmtMoney, round2 } from '@/lib/format'
import type { DebtRow } from '@/lib/calc'

type Row = { name: string; customerId: string; amount: string }
const num = (s: string) => (s.trim() === '' ? 0 : Number(s.replace(',', '.')))

/** Күндік есептегі жалпы қарызды нақты адамдарға біртіндеп бөлу */
export default function AssignUnnamed({ day, remaining, customers, onClose, onDone }: { day: string; remaining: number; customers: DebtRow[]; onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<Row[]>([{ name: '', customerId: '', amount: '' }, { name: '', customerId: '', amount: '' }])
  const { busy, run } = useAction()
  const known = customers.filter((c) => c.full_name !== 'Аты жазылмаған қарыз')
  const used = rows.filter((r) => r.name.trim() || r.amount.trim())
  const sum = round2(used.reduce((a, r) => a + num(r.amount), 0))
  const left = round2(remaining - sum)
  const valid = used.length > 0 && used.every((r) => r.name.trim() && num(r.amount) > 0) && left >= 0
  const set = (i: number, p: Partial<Row>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...p } : r)))
  const pick = (i: number, name: string) => {
    const hit = known.filter((c) => c.full_name.trim().toLowerCase() === name.trim().toLowerCase())
    set(i, { name, customerId: hit.length === 1 ? hit[0].id : '' })
  }
  return (
    <Modal open wide title={`Қарыздың аттарын жазу: ${fmtDate(day)}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault()
        const payload = used.map((r) => ({ name: r.name.trim(), customer_id: r.customerId || null, amount: num(r.amount) }))
        const r = await run(() => rpc('assign_unnamed_debt', { p_date: day, p_rows: payload }), `${payload.length} адамға қарыз бөлінді`)
        if (r !== undefined) onDone()
      }}>
        <div className="rounded-xl bg-slate-50 p-3 text-sm">Сол күнгі аты жазылмаған қарыз: <b className="text-loss">{fmtMoney(remaining)}</b>. Бүгін бір бөлігін, қалғанын кейін жаза беруге болады.</div>
        <datalist id="un-list">{known.map((c) => <option key={c.id} value={c.full_name} />)}</datalist>
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-5 gap-2">
              <input className="inp col-span-3" list="un-list" placeholder="Аты-жөні" aria-label="Аты-жөні" value={r.name} onChange={(e) => pick(i, e.target.value)} />
              <input inputMode="decimal" className="inp col-span-1" placeholder="Сома" aria-label="Сома" value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} />
              <button type="button" className="btn-ghost btn-sm text-loss" onClick={() => setRows(rows.length > 1 ? rows.filter((_, k) => k !== i) : rows)} aria-label="Жолды жою">✕</button>
            </div>
          ))}
        </div>
        <button type="button" className="btn-ghost" onClick={() => setRows([...rows, { name: '', customerId: '', amount: '' }])}>+ Тағы бір адам</button>
        {left < 0 && <Alert tone="warn">Енгізілген сома қалған қарыздан {fmtMoney(-left)} артық</Alert>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
          <div className="text-sm">Бөлінді: <b>{fmtMoney(sum)}</b> · Қалады: <b className={left < 0 ? 'text-loss' : ''}>{fmtMoney(left)}</b></div>
          <div className="flex gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Бас тарту</button><button className="btn-primary" disabled={busy || !valid}>Бөлу</button></div>
        </div>
      </form>
    </Modal>
  )
}
