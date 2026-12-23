'use client'
import { useState } from 'react'
import { PageHeader, Card, Loading, ErrorBox, Empty, Alert, Confirm } from '@/components/ui'
import Icon from '@/components/Icon'
import { AdjustModal, OpeningModal } from '@/components/StockModals'
import { useAction, useData } from '@/lib/hooks'
import { getInventory, getProducts, rpc } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import { fmtDate, fmtLiters } from '@/lib/format'
import { MOVEMENT_LABEL } from '@/lib/labels'
import type { Movement, Product } from '@/lib/types'

export default function InventoryPage() {
  const [opening, setOpening] = useState<Product | null>(null)
  const [adjust, setAdjust] = useState<Product | null>(null)
  const [delAdj, setDelAdj] = useState<Movement | null>(null)
  const [filter, setFilter] = useState('')
  const { busy, run } = useAction()

  const { data, error, loading, reload } = useData(async () => {
    const [products, inv, mv] = await Promise.all([
      getProducts(), getInventory(),
      sb().from('inventory_movements').select('*, products(name)').neq('type', 'sale').order('mv_date', { ascending: false }).order('created_at', { ascending: false }).limit(300),
    ])
    if (mv.error) throw new Error(mv.error.message)
    return { products, inv, mv: (mv.data as any[]).map((m) => ({ ...m, qty: Number(m.qty) })) as Movement[] }
  })

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error ?? 'Қате'} retry={reload} />
  const fuels = data.products.filter((p) => p.kind === 'fuel')
  const by = Object.fromEntries(data.inv.map((i) => [i.product_id, i]))
  const mv = data.mv.filter((m) => !filter || m.product_id === filter)

  return (
    <>
      <PageHeader title="Жанармай қоймасы" subtitle="Соңғы қалдық = Бастапқы қалдық + Келген жанармай − Сатылған жанармай − Түзету" />
      <div className="grid gap-4 lg:grid-cols-3">
        {fuels.map((p) => {
          const i = by[p.id]
          const bal = i?.balance ?? 0
          const low = bal < 0 || (p.min_stock > 0 && bal <= p.min_stock)
          return (
            <Card key={p.id} title={p.name}>
              {low && <div className="mb-3"><Alert tone={bal < 0 ? 'error' : 'warn'}>{bal < 0 ? 'Қалдық теріс! Келген жанармайды тіркеңіз.' : `Қалдық азайды (шек: ${fmtLiters(p.min_stock)})`}</Alert></div>}
              <dl className="space-y-2 text-sm">
                {([['Бастапқы қалдық', i?.opening_qty], ['Келіп түскен көлем', i?.received_qty], ['Сатылған көлем', i?.sold_qty], ['Түзету (азайтылған)', i?.adjustment_qty]] as const).map(([k, v]) => (
                  <div key={k} className="flex justify-between border-b border-slate-100 pb-1.5"><dt className="text-slate-500">{k}</dt><dd className="font-semibold tabular-nums">{fmtLiters(v ?? 0)}</dd></div>
                ))}
                <div className="flex items-baseline justify-between pt-1"><dt className="font-bold text-navy-800">Қалған көлем</dt><dd className={`text-2xl font-extrabold tabular-nums ${low ? 'text-loss' : 'text-profit'}`}>{fmtLiters(bal)}</dd></div>
              </dl>
              <div className="mt-3 text-xs text-slate-500">Өзіндік құны: {p.cost_price ? `${p.cost_price} ₸/л` : 'белгісіз'}</div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="btn-dark btn-sm" onClick={() => setOpening(p)}>Бастапқы қалдық</button>
                <button className="btn-ghost btn-sm" onClick={() => setAdjust(p)}>Түзету</button>
              </div>
            </Card>
          )
        })}
      </div>

      <Card className="mt-4" title="Қойма қозғалысы (сатылымнан басқа)"
        right={<select className="inp !w-auto" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="">Барлық өнім</option>{data.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}>
        {mv.length === 0 ? <Empty text="Қозғалыс жоқ" /> : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Күні</th><th>Өнім</th><th>Түрі</th><th className="num">Көлем</th><th>Түсініктеме</th><th /></tr></thead>
              <tbody>
                {mv.map((m) => (
                  <tr key={m.id}>
                    <td>{m.type === 'opening' ? '—' : fmtDate(m.mv_date)}</td><td>{m.products?.name}</td><td>{MOVEMENT_LABEL[m.type] ?? m.type}</td>
                    <td className={`num font-semibold ${m.qty < 0 ? 'text-loss' : 'text-profit'}`}>{m.qty > 0 ? '+' : ''}{fmtLiters(m.qty)}</td>
                    <td className="text-slate-500">{m.note}</td>
                    <td className="text-right">{m.type === 'adjustment' && <button className="btn-ghost btn-sm text-loss" onClick={() => setDelAdj(m)} aria-label="Жою"><Icon name="trash" className="h-4 w-4" /></button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {opening && <OpeningModal product={opening} current={by[opening.id]?.opening_qty ?? 0} busy={busy} onClose={() => setOpening(null)}
        onSave={async (q, c) => { const r = await run(() => rpc('set_opening_stock', { p_product: opening.id, p_qty: q, p_cost: c }), 'Бастапқы қалдық сақталды'); if (r !== undefined) { setOpening(null); reload() } }} />}
      {adjust && <AdjustModal product={adjust} balance={by[adjust.id]?.balance ?? 0} busy={busy} onClose={() => setAdjust(null)}
        onSave={async (q, d, n) => { const r = await run(() => rpc('adjust_inventory', { p_product: adjust.id, p_qty: q, p_date: d, p_note: n || null }), 'Түзету сақталды'); if (r !== undefined) { setAdjust(null); reload() } }} />}
      <Confirm open={!!delAdj} busy={busy} title="Түзетуді жою" text="Бұл түзету жойылып, қалдық қайта есептеледі." onNo={() => setDelAdj(null)}
        onYes={async () => { if (!delAdj) return; const r = await run(() => rpc('delete_adjustment', { p_id: delAdj.id }), 'Түзету жойылды'); if (r !== undefined) { setDelAdj(null); reload() } }} />
    </>
  )
}
