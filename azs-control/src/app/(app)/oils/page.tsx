'use client'
import { useState } from 'react'
import Link from 'next/link'
import { PageHeader, Card, Modal, Field, Loading, ErrorBox, Empty, Chip } from '@/components/ui'
import { AdjustModal } from '@/components/StockModals'
import { useAction, useData } from '@/lib/hooks'
import { getInventory, getProducts, rpc } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import { fmtLiters, fmtMoney } from '@/lib/format'
import type { Product } from '@/lib/types'

const num = (s: string) => (s.trim() === '' ? 0 : Number(s.replace(',', '.')))

type F = { id?: string; name: string; brand: string; sell: string; buy: string; min: string; qty: string; active: boolean }

export default function OilsPage() {
  const [f, setF] = useState<F | null>(null)
  const [adjust, setAdjust] = useState<Product | null>(null)
  const { busy, run } = useAction()
  const { data, error, loading, reload } = useData(async () => ({ products: await getProducts(), inv: await getInventory() }))

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error ?? 'Қате'} retry={reload} />
  const oils = data.products.filter((p) => p.kind === 'oil')
  const bal = Object.fromEntries(data.inv.map((i) => [i.product_id, i.balance]))

  return (
    <>
      <PageHeader title="Автомайлар" subtitle="Автокөлік майлары литрлеп сатылады. Сату үшін «Сатылым енгізу» бөлімін пайдаланыңыз">
        <button className="btn-primary" onClick={() => setF({ name: '', brand: '', sell: '', buy: '', min: '', qty: '', active: true })}>+ Жаңа май қосу</button>
      </PageHeader>
      <Card>
        {oils.length === 0 ? <Empty text="Әлі май қосылмаған. «Жаңа май қосу» батырмасын басыңыз." /> : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Атауы</th><th>Маркасы</th><th className="num">Қалған литр</th><th className="num">Сатып алу бағасы</th><th className="num">Сату бағасы</th><th className="num">Маржа</th><th /></tr></thead>
              <tbody>
                {oils.map((p) => {
                  const b = bal[p.id] ?? 0
                  const low = b < 0 || (p.min_stock > 0 && b <= p.min_stock)
                  return (
                    <tr key={p.id} className={p.is_active ? '' : 'opacity-50'}>
                      <td className="font-medium">{p.name} {!p.is_active && <Chip tone="gray">Жасырын</Chip>}</td><td>{p.brand}</td>
                      <td className={`num font-semibold ${low ? 'text-loss' : ''}`}>{fmtLiters(b)}</td>
                      <td className="num">{fmtMoney(p.purchase_price)}</td><td className="num">{fmtMoney(p.sell_price)}</td>
                      <td className={`num ${p.sell_price - p.cost_price < 0 ? 'text-loss' : 'text-profit'}`}>{fmtMoney(p.sell_price - p.cost_price)}</td>
                      <td className="whitespace-nowrap text-right">
                        <button className="btn-ghost btn-sm" onClick={() => setF({ id: p.id, name: p.name, brand: p.brand ?? '', sell: String(p.sell_price), buy: String(p.purchase_price), min: String(p.min_stock || ''), qty: '', active: p.is_active })}>Өзгерту</button>{' '}
                        <button className="btn-ghost btn-sm" onClick={() => setAdjust(p)}>Түзету</button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-slate-500">Май келгенде <Link href="/purchases" className="font-semibold text-accent">«Жанармай сатып алу»</Link> бөлімінде тіркеңіз — қалдық автоматты көбейеді.</p>
      </Card>

      {f && (
        <Modal open title={f.id ? 'Майды өзгерту' : 'Жаңа май қосу'} onClose={() => setF(null)}>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault()
            const r = await run(async () => {
              const row = { name: f.name.trim(), brand: f.brand.trim() || null, sell_price: num(f.sell), purchase_price: num(f.buy), min_stock: num(f.min), is_active: f.active }
              if (f.id) {
                const { error: er } = await sb().from('products').update(row).eq('id', f.id)
                if (er) throw new Error(er.message)
              } else {
                const { data: ins, error: er } = await sb().from('products').insert({ ...row, code: 'oil-' + Date.now().toString(36), kind: 'oil', cost_price: num(f.buy), sort_order: 50 }).select('id').single()
                if (er) throw new Error(er.message)
                if (num(f.qty) > 0) await rpc('set_opening_stock', { p_product: ins.id, p_qty: num(f.qty), p_cost: num(f.buy) })
              }
              return true
            }, 'Сақталды')
            if (r) { setF(null); reload() }
          }}>
            <Field label="Майдың атауы"><input className="inp" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Мысалы: Моторное масло 5W-40" /></Field>
            <Field label="Маркасы"><input className="inp" value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })} placeholder="Мысалы: Mobil" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Сатып алу бағасы, ₸/л"><input inputMode="decimal" className="inp" value={f.buy} onChange={(e) => setF({ ...f, buy: e.target.value })} /></Field>
              <Field label="Сату бағасы, ₸/л"><input inputMode="decimal" className="inp" value={f.sell} onChange={(e) => setF({ ...f, sell: e.target.value })} /></Field>
              <Field label="Ескерту шегі, литр"><input inputMode="decimal" className="inp" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></Field>
              {!f.id && <Field label="Бастапқы көлем, литр"><input inputMode="decimal" className="inp" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>}
            </div>
            {f.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Сатылымда көрсету</label>}
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setF(null)}>Бас тарту</button><button className="btn-primary" disabled={busy || !f.name.trim()}>Сақтау</button></div>
          </form>
        </Modal>
      )}
      {adjust && <AdjustModal product={adjust} balance={bal[adjust.id] ?? 0} busy={busy} onClose={() => setAdjust(null)}
        onSave={async (q, d, n) => { const r = await run(() => rpc('adjust_inventory', { p_product: adjust.id, p_qty: q, p_date: d, p_note: n || null }), 'Түзету сақталды'); if (r !== undefined) { setAdjust(null); reload() } }} />}
    </>
  )
}
