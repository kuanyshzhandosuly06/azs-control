'use client'
import { DateInput } from '@/components/DateInput'
import { useState } from 'react'
import { PageHeader, Card, Field, Loading, ErrorBox, Empty, Alert, Confirm } from '@/components/ui'
import Icon from '@/components/Icon'
import { useAction, useData } from '@/lib/hooks'
import { getProducts, rpc } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import { calcTotal } from '@/lib/calc'
import { addDays, fmtDate, fmtLiters, fmtMoney, todayISO } from '@/lib/format'
import { REPAY_LABEL } from '@/lib/labels'
import type { Purchase } from '@/lib/types'

const num = (s: string) => (s.trim() === '' ? 0 : Number(s.replace(',', '.')))

export default function PurchasesPage() {
  const [from, setFrom] = useState(addDays(todayISO(), -30))
  const [to, setTo] = useState(todayISO())
  const [f, setF] = useState({ date: todayISO(), productId: '', liters: '', price: '', supplier: '', note: '', method: 'cash' as 'cash' | 'card' })
  const [del, setDel] = useState<Purchase | null>(null)
  const { busy, run } = useAction()

  const products = useData(getProducts)
  const list = useData(async () => {
    const { data, error } = await sb().from('purchases').select('*, products(name)').gte('purchase_date', from).lte('purchase_date', to)
      .order('purchase_date', { ascending: false }).order('created_at', { ascending: false }).limit(500)
    if (error) throw new Error(error.message)
    return (data as any[]).map((r) => ({ ...r, liters: Number(r.liters), unit_price: Number(r.unit_price), total: Number(r.total) })) as Purchase[]
  }, [from, to])

  if (products.loading && !products.data) return <Loading />
  if (products.error || !products.data) return <ErrorBox error={products.error ?? 'Қате'} retry={products.reload} />
  const prods = products.data.filter((p) => p.is_active)
  const pid = f.productId || prods[0]?.id || ''
  const product = prods.find((p) => p.id === pid)
  const total = calcTotal(num(f.liters), num(f.price))
  const ok = pid && num(f.liters) > 0 && num(f.price) >= 0 && f.price.trim() !== ''
  const sum = (list.data ?? []).reduce((a, p) => ({ l: a.l + p.liters, t: a.t + p.total }), { l: 0, t: 0 })

  return (
    <>
      <PageHeader title="Жанармай сатып алу" subtitle="Жанармай келген кезде сатып алу операциясын тіркеңіз: қойма автоматты көбейеді" />
      <Card title="Жаңа келу (сатып алу)">
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault(); if (!ok) return
          const r = await run(() => rpc('create_purchase', { p_date: f.date, p_product: pid, p_liters: num(f.liters), p_unit_price: num(f.price), p_supplier: f.supplier || null, p_note: f.note || null, p_method: f.method }), 'Сатып алу тіркелді, қойма жаңартылды')
          if (r !== undefined) { setF({ ...f, liters: '', price: '', note: '' }); list.reload(); products.reload() }
        }}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Күні"><DateInput className="inp" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required /></Field>
            <Field label="Өнім"><select className="inp" value={pid} onChange={(e) => { const p = prods.find((x) => x.id === e.target.value); setF({ ...f, productId: e.target.value, price: p?.purchase_price ? String(p.purchase_price) : '' }) }}>{prods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
            <Field label="Келген көлем, литр"><input inputMode="decimal" className="inp" value={f.liters} onChange={(e) => setF({ ...f, liters: e.target.value })} required /></Field>
            <Field label="Сатып алу бағасы, ₸/л"><input inputMode="decimal" className="inp" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} required placeholder={product?.purchase_price ? String(product.purchase_price) : '0'} /></Field>
            <Field label="Жеткізуші"><input className="inp" value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} /></Field>
            <Field label="Төлем түрі"><select className="inp" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as 'cash' | 'card' })}>{(['cash', 'card'] as const).map((m) => <option key={m} value={m}>{REPAY_LABEL[m]}</option>)}</select></Field>
            <Field label="Түсініктеме"><input className="inp" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
            <Field label="Жалпы сома"><div className="inp flex items-center bg-accent-soft font-bold text-accent-dark">{fmtMoney(total)}</div></Field>
          </div>
          <Alert tone="info">Бұл шығын қойма есебінде және өзіндік құн арқылы есептеледі, сондықтан «Шығындар» бөліміне қайта қосылмайды — бір шығын екі рет есептелмейді.</Alert>
          <button className="btn-primary" disabled={!ok || busy}>{busy ? 'Сақталуда…' : 'Тіркеу'}</button>
        </form>
      </Card>

      <Card className="mt-4" title="Сатып алу тарихы">
        <div className="mb-3 grid max-w-md grid-cols-2 gap-3">
          <Field label="Басталу күні"><DateInput className="inp" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Аяқталу күні"><DateInput className="inp" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        {list.loading && !list.data ? <Loading /> : list.error ? <ErrorBox error={list.error} retry={list.reload} /> : (list.data ?? []).length === 0 ? <Empty text="Бұл кезеңде сатып алу жоқ" /> : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Күні</th><th>Өнім</th><th className="num">Көлем</th><th className="num">Бағасы</th><th className="num">Сомасы</th><th>Жеткізуші</th><th /></tr></thead>
              <tbody>
                {list.data!.map((p) => (
                  <tr key={p.id}>
                    <td>{fmtDate(p.purchase_date)}</td><td className="font-medium">{p.products?.name}</td><td className="num">{fmtLiters(p.liters)}</td>
                    <td className="num">{fmtMoney(p.unit_price)}</td><td className="num font-semibold">{fmtMoney(p.total)}</td>
                    <td>{p.supplier}{p.note ? <div className="text-xs text-slate-400">{p.note}</div> : null}</td>
                    <td className="text-right"><button className="btn-ghost btn-sm text-loss" onClick={() => setDel(p)} aria-label="Жою"><Icon name="trash" className="h-4 w-4" /></button></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr className="font-bold"><td colSpan={2} className="px-3 py-3">Барлығы</td><td className="num px-3">{fmtLiters(sum.l)}</td><td /><td className="num px-3">{fmtMoney(sum.t)}</td><td colSpan={2} /></tr></tfoot>
            </table>
          </div>
        )}
      </Card>

      <Confirm open={!!del} busy={busy} title="Сатып алуды жою" onNo={() => setDel(null)}
        text={del && <>{del.products?.name} — {fmtLiters(del.liters)} ({fmtDate(del.purchase_date)}) жойылады, қойма қалдығы азаяды.</>}
        onYes={async () => { if (!del) return; const r = await run(() => rpc('delete_purchase', { p_id: del.id }), 'Сатып алу жойылды'); if (r !== undefined) { setDel(null); list.reload() } }} />
    </>
  )
}
