'use client'
import { useState } from 'react'
import { Modal, Field } from '@/components/ui'
import { DateInput } from '@/components/DateInput'
import { useAction } from '@/lib/hooks'
import { rpc } from '@/lib/api'
import { fmtMoney, todayISO } from '@/lib/format'
import type { DebtRow } from '@/lib/calc'

const num = (s: string) => (s.trim() === '' ? 0 : Number(s.replace(',', '.')))

/** Сдача / артық қалдырылған ақшаны қабылдау (клиенттің алдын ала төлемі) */
export default function AdvanceModal({ customers, customer, date: initDate, onClose, onDone }: { customers: DebtRow[]; customer?: DebtRow; date?: string; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(customer?.full_name ?? '')
  const [id, setId] = useState(customer?.id ?? '')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<'cash' | 'card'>('cash')
  const [date, setDate] = useState(initDate ?? todayISO())
  const [note, setNote] = useState('')
  const { busy, run } = useAction()
  const cur = customers.find((c) => c.id === id)
  const pick = (v: string) => {
    setName(v)
    const hit = customers.filter((c) => c.full_name.trim().toLowerCase() === v.trim().toLowerCase())
    setId(hit.length === 1 ? hit[0].id : '')
  }
  return (
    <Modal open title="Сдача / артық қалдырылған ақша" onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault()
        const r = await run(() => rpc('create_customer_advance', { p_name: name.trim(), p_amount: num(amount), p_date: date, p_method: method, p_customer: id || null, p_note: note || null }), 'Артық ақша тіркелді')
        if (r !== undefined) onDone()
      }}>
        <p className="text-sm text-slate-600">Кассада қайтаратын сдача болмағанда клиент артық ақша қалдырады. Ақша кассаға түседі, бірақ сатылым болмайды: ол клиент карточкасында сақталып, келесі қарызға автоматты есептеледі.</p>
        <datalist id="adv-list">{customers.map((c) => <option key={c.id} value={c.full_name} />)}</datalist>
        <Field label="Клиенттің аты-жөні"><input className="inp" list="adv-list" required autoFocus={!customer} disabled={!!customer} value={name} onChange={(e) => pick(e.target.value)} /></Field>
        {cur && cur.balance !== 0 && <div className="text-xs text-slate-500">Қазіргі күйі: {cur.balance > 0 ? `қарызы ${fmtMoney(cur.balance)}` : `артық ақшасы ${fmtMoney(-cur.balance)}`}</div>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Сома, ₸"><input inputMode="decimal" className="inp" required autoFocus={!!customer} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Қандай ақша"><select className="inp" value={method} onChange={(e) => setMethod(e.target.value as 'cash' | 'card')}><option value="cash">Қолма-қол</option><option value="card">Kaspi / карта</option></select></Field>
        </div>
        <Field label="Күні"><DateInput className="inp" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
        <Field label="Түсініктеме"><input className="inp" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Мысалы: сдача жоқ болды" /></Field>
        {cur && cur.balance > 0 && <div className="rounded-xl bg-accent-soft p-2 text-xs">Бұл клиентте қарыз бар. Қарызды өтеу үшін «Қарызды өтеу» батырмасын қолданыңыз. Бұл жерде тек қосымша қалдырылған ақша тіркеледі.</div>}
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Бас тарту</button><button className="btn-primary" disabled={busy || !name.trim() || num(amount) <= 0}>Қабылдау</button></div>
      </form>
    </Modal>
  )
}
