'use client'
import { useState } from 'react'
import { Modal, Field, Alert } from '@/components/ui'
import { DateInput } from '@/components/DateInput'
import { useAction } from '@/lib/hooks'
import { rpc } from '@/lib/api'
import { fmtMoney, round2, todayISO } from '@/lib/format'
import type { DebtRow } from '@/lib/calc'
import type { Product } from '@/lib/types'

type Row = { name: string; customerId: string; product: string; liters: string; price: string; amount: string; note: string }
const OLD = 'old'
const num = (s: string) => (s.trim() === '' ? 0 : Number(s.replace(',', '.')))
const blank = (): Row => ({ name: '', customerId: '', product: '', liters: '', price: '', amount: '', note: '' })

/** Бір күнде бірнеше адамға қарызды бірден енгізу */
export default function DebtBatch({ customers, products, onClose, onDone }: { customers: DebtRow[]; products: Product[]; onClose: () => void; onDone: () => void }) {
  const fuels = products.filter((p) => p.is_active)
  const [date, setDate] = useState(todayISO())
  const [rows, setRows] = useState<Row[]>([blank(), blank(), blank()])
  const { busy, run } = useAction()

  const total = (r: Row) => (r.product === OLD ? num(r.amount) : round2(num(r.liters) * num(r.price)))
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)))
  const pickName = (i: number, name: string) => {
    const hit = customers.filter((c) => c.full_name.trim().toLowerCase() === name.trim().toLowerCase())
    set(i, { name, customerId: hit.length === 1 ? hit[0].id : '' })
  }
  const pickProduct = (i: number, id: string) => {
    const p = fuels.find((x) => x.id === id)
    set(i, { product: id, price: p ? String(p.sell_price) : '', ...(id === OLD ? { liters: '' } : {}) })
  }
  const used = rows.filter((r) => r.name.trim() || r.product || r.liters || r.amount)
  const valid = used.length > 0 && used.every((r) => r.name.trim() && r.product && total(r) > 0 && (r.product === OLD || (num(r.liters) > 0 && num(r.price) > 0)))
  const sum = used.reduce((a, r) => a + total(r), 0)

  return (
    <Modal open wide title="Бірнеше адамға қарыз енгізу" onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault()
        const payload = used.map((r) => r.product === OLD
          ? { name: r.name.trim(), customer_id: r.customerId || null, amount: num(r.amount), note: r.note || null }
          : { name: r.name.trim(), customer_id: r.customerId || null, product_id: r.product, liters: num(r.liters), price: num(r.price), note: r.note || null })
        const r = await run(() => rpc('create_debt_batch', { p_date: date, p_rows: payload }), `${payload.length} адамға қарыз енгізілді`)
        if (r !== undefined) onDone()
      }}>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Күні"><DateInput className="inp" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
          <div className="sm:col-span-2 self-end text-sm text-slate-600">Әр жолға бір адам. Жанармай таңдасаңыз — қарызға сатылым (қойма азаяды). «Бұрынғы қарыз» таңдасаңыз — тек сома (қойма мен касса өзгермейді).</div>
        </div>
        <datalist id="cust-list">{customers.map((c) => <option key={c.id} value={c.full_name} />)}</datalist>
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 p-2 lg:grid-cols-12">
              <input className="inp col-span-2 lg:col-span-3" list="cust-list" placeholder="Аты-жөні" value={r.name} onChange={(e) => pickName(i, e.target.value)} />
              <select className="inp col-span-2 lg:col-span-3" value={r.product} onChange={(e) => pickProduct(i, e.target.value)}>
                <option value="">Жанармай…</option>
                {fuels.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                <option value={OLD}>Бұрынғы қарыз (тек сома)</option>
              </select>
              {r.product === OLD ? (
                <input inputMode="decimal" className="inp col-span-2 lg:col-span-4" placeholder="Қарыз сомасы, ₸" value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} />
              ) : (
                <>
                  <input inputMode="decimal" className="inp lg:col-span-2" placeholder="Литр" value={r.liters} onChange={(e) => set(i, { liters: e.target.value })} />
                  <input inputMode="decimal" className="inp lg:col-span-2" placeholder="Бағасы" value={r.price} onChange={(e) => set(i, { price: e.target.value })} />
                </>
              )}
              <div className="col-span-2 flex items-center justify-end text-sm font-bold lg:col-span-2">{total(r) > 0 ? fmtMoney(total(r)) : ''}</div>
              <input className="inp col-span-2 lg:col-span-11" placeholder="Түсініктеме (міндетті емес)" value={r.note} onChange={(e) => set(i, { note: e.target.value })} />
              <button type="button" className="btn-ghost btn-sm col-span-2 text-loss lg:col-span-1" onClick={() => setRows(rows.length > 1 ? rows.filter((_, k) => k !== i) : [blank()])} aria-label="Жолды жою">✕</button>
            </div>
          ))}
        </div>
        <button type="button" className="btn-ghost" onClick={() => setRows([...rows, blank()])}>+ Тағы бір адам</button>
        {used.length > 0 && !valid && <Alert tone="warn">Әр жолда аты, жанармай (немесе «Бұрынғы қарыз») және сома/литр көрсетілуі керек. Толтырылмаған бос жолдар ескерілмейді.</Alert>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
          <div className="text-sm">Адам саны: <b>{used.length}</b> · Барлығы: <b className="text-loss">{fmtMoney(sum)}</b></div>
          <div className="flex gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Бас тарту</button><button className="btn-primary" disabled={busy || !valid}>{busy ? 'Күтіңіз…' : 'Бәрін сақтау'}</button></div>
        </div>
      </form>
    </Modal>
  )
}
