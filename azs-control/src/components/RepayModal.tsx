'use client'
import { useState } from 'react'
import { Modal, Field } from '@/components/ui'
import { DateInput } from '@/components/DateInput'
import { useAction } from '@/lib/hooks'
import { rpc } from '@/lib/api'
import { fmtMoney } from '@/lib/format'
import type { DebtRow } from '@/lib/calc'
import NamePicker from '@/components/NamePicker'

const num = (s: string) => (s.trim() === '' ? 0 : Number(s.replace(',', '.')))

/** Қарыз қайтару (күндік есептен жылдам): адамды таңдап, соманы жазу */
export default function RepayModal({ customers, date, onClose, onDone }: { customers: DebtRow[]; date: string; onClose: () => void; onDone: () => void }) {
  const debtors = customers.filter((c) => c.balance > 0)
  const [name, setName] = useState('')
  const [id, setId] = useState('')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<'cash' | 'card'>('cash')
  const [day, setDay] = useState(date)
  const { busy, run } = useAction()
  const cur = debtors.find((c) => c.id === id)
  const a = num(amount)
  const bad = !cur || a <= 0 || a > cur.balance
  return (
    <Modal open title="Қарыз қайтару" onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault()
        if (!cur) return
        const r = await run(() => rpc('create_debt_payment', { p_customer: cur.id, p_date: day, p_amount: a, p_method: method, p_note: null }), 'Қарыз қайтарылды')
        if (r !== undefined) onDone()
      }}>
        <Field label="Кім қайтарды (қарызы бар адам)"><NamePicker mode="existing" pool={debtors} value={name} id={id} ariaLabel="Кім қайтарды" autoFocus required onChange={(n, i) => { setName(n); setId(i) }} /></Field>
        {cur && <div className="text-sm text-slate-600">Қалған қарызы: <b className="text-loss">{fmtMoney(cur.balance)}</b></div>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Сома, ₸"><input inputMode="decimal" className="inp" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Қандай ақша"><select className="inp" value={method} onChange={(e) => setMethod(e.target.value as 'cash' | 'card')}><option value="cash">Қолма-қол</option><option value="card">Kaspi Gold</option></select></Field>
        </div>
        {cur && a > cur.balance && <div className="text-xs text-loss">Төлем қалған қарыздан артық болмауы керек. Артық ақша үшін «Сдача / артық ақша» батырмасын қолданыңыз.</div>}
        <Field label="Күні"><DateInput className="inp" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Бас тарту</button><button className="btn-primary" disabled={busy || bad}>Қабылдау</button></div>
      </form>
    </Modal>
  )
}
