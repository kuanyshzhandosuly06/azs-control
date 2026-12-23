'use client'
import { DateInput } from '@/components/DateInput'
import { useState } from 'react'
import { Alert, Field, Modal } from './ui'
import { todayISO, fmtLiters } from '@/lib/format'
import type { Product } from '@/lib/types'

const num = (s: string) => (s.trim() === '' ? NaN : Number(s.replace(',', '.')))

export function OpeningModal({ product, current, onClose, onSave, busy }: { product: Product; current: number; onClose: () => void; onSave: (qty: number, cost: number | null) => void; busy: boolean }) {
  const [qty, setQty] = useState(String(current || ''))
  const [cost, setCost] = useState(product.cost_price ? String(product.cost_price) : '')
  const ok = !isNaN(num(qty)) && num(qty) >= 0
  return (
    <Modal open title={`${product.name} — бастапқы қалдық`} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ok) onSave(num(qty), cost.trim() === '' ? null : num(cost)) }}>
        <Alert tone="info">Бастапқы қалдық — жүйеге бастамас бұрынғы қойма көлемі. Бір рет енгізіледі, кейін қалдық сатылым мен сатып алу арқылы өзгереді.</Alert>
        <Field label="Бастапқы қалдық, литр"><input inputMode="decimal" className="inp" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus /></Field>
        <Field label="Бір литрдің өзіндік құны, ₸" hint="Пайданы дұрыс есептеу үшін қажет (бұл қалдықты сатып алған баға)"><input inputMode="decimal" className="inp" value={cost} onChange={(e) => setCost(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Бас тарту</button><button className="btn-primary" disabled={!ok || busy}>Сақтау</button></div>
      </form>
    </Modal>
  )
}

export function AdjustModal({ product, balance, onClose, onSave, busy }: { product: Product; balance: number; onClose: () => void; onSave: (qty: number, date: string, note: string) => void; busy: boolean }) {
  const [dir, setDir] = useState<'minus' | 'plus'>('minus')
  const [qty, setQty] = useState('')
  const [date, setDate] = useState(todayISO())
  const [note, setNote] = useState('')
  const q = num(qty)
  const ok = !isNaN(q) && q > 0
  const after = balance + (dir === 'minus' ? -q : q) || 0
  return (
    <Modal open title={`${product.name} — қалдықты түзету`} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ok) onSave(dir === 'minus' ? q : -q, date, note) }}>
        <div className="text-sm text-slate-500">Қазіргі қалдық: <b>{fmtLiters(balance)}</b></div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Түзету түрі"><select className="inp" value={dir} onChange={(e) => setDir(e.target.value as 'minus' | 'plus')}><option value="minus">Азайту (ысырап, ағып кету, өлшеу)</option><option value="plus">Көбейту</option></select></Field>
          <Field label="Көлемі, литр"><input inputMode="decimal" className="inp" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus /></Field>
        </div>
        <Field label="Күні"><DateInput className="inp" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Себебі"><input className="inp" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Мысалы: резервуарды өлшеу нәтижесі" /></Field>
        {ok && <div className="text-sm">Түзетуден кейінгі қалдық: <b className={after < 0 ? 'text-loss' : ''}>{fmtLiters(after)}</b></div>}
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Бас тарту</button><button className="btn-primary" disabled={!ok || busy}>Сақтау</button></div>
      </form>
    </Modal>
  )
}
