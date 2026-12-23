'use client'
import { useState } from 'react'
import { PageHeader, Card, Stat, Loading, ErrorBox, Empty, Modal, Field, Alert, Confirm } from '@/components/ui'
import Icon from '@/components/Icon'
import { MonthInput, DateInput } from '@/components/DateInput'
import { BarsChart, COLORS } from '@/components/Charts'
import { useAction, useData } from '@/lib/hooks'
import { getProducts, getSeries, getSummary, rpc } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import { getSettings } from '@/lib/settings'
import { addDays, fmtDate, fmtLiters, fmtMoney, MONTHS_SHORT, monthRange, monthTitle, thisMonth, todayISO } from '@/lib/format'

type Check = { id: string; check_date: string; product_id: string; measured_qty: number; system_qty: number; diff_qty: number; note: string | null }
const num = (s: string) => (s.trim() === '' ? 0 : Number(s.replace(',', '.')))
const prevMonth = (ym: string) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 2, 1)); return d.toISOString().slice(0, 7) }
const pctTxt = (cur: number, prev: number) => (prev === 0 ? '—' : `${cur >= prev ? '+' : ''}${(((cur - prev) / Math.abs(prev)) * 100).toFixed(1)}%`)

export default function AnalyticsPage() {
  const [ym, setYm] = useState(thisMonth())
  const [add, setAdd] = useState<{ product: string; date: string; qty: string; note: string } | null>(null)
  const [del, setDel] = useState<string | null>(null)
  const { busy, run } = useAction()

  const { data, error, loading, reload } = useData(async () => {
    const [f, t] = monthRange(ym)
    const [pf, pt] = monthRange(prevMonth(ym))
    const y = +ym.slice(0, 4)
    const [cur, prev, products, series, fc, checks, cfg] = await Promise.all([
      getSummary(f, t), getSummary(pf, pt), getProducts(), getSeries(`${y}-01-01`, `${y}-12-31`, 'month'),
      rpc<any[]>('stock_forecast', { p_asof: todayISO() }),
      sb().from('stock_checks').select('*').order('check_date', { ascending: false }).order('created_at', { ascending: false }).limit(50),
      getSettings(),
    ])
    if (checks.error) throw new Error(checks.error.message)
    return { cur, prev, products, series, fc, cfg, checks: (checks.data as any[]).map((c) => ({ ...c, measured_qty: Number(c.measured_qty), system_qty: Number(c.system_qty), diff_qty: Number(c.diff_qty) })) as Check[] }
  }, [ym])

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error ?? 'Қате'} retry={reload} />
  const { cur, prev, products, series, fc, cfg, checks } = data
  const fuels = products.filter((p) => p.kind === 'fuel' && p.is_active)
  const name = (id: string) => products.find((p) => p.id === id)?.name ?? ''
  const goal = cfg.monthly_goal
  const progress = goal > 0 ? Math.min(100, Math.max(0, (cur.net_profit / goal) * 100)) : 0

  return (
    <>
      <PageHeader title="Талдау және бақылау" subtitle="Қай өнім пайдалы, қойма қанша күнге жетеді, жанармай жетіспеушілігі">
        <MonthInput value={ym} onChange={(e) => e.target.value && setYm(e.target.value)} />
      </PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={`Таза пайда · ${monthTitle(ym)}`} value={fmtMoney(cur.net_profit)} tone={cur.net_profit < 0 ? 'loss' : 'profit'} hint={`Алдыңғы айдан: ${pctTxt(cur.net_profit, prev.net_profit)}`} />
        <Stat label="Сатылым" value={fmtMoney(cur.revenue)} tone="accent" hint={`Алдыңғы айдан: ${pctTxt(cur.revenue, prev.revenue)}`} />
        <Stat label="Сатылған литр" value={fmtLiters(cur.liters)} hint={`Алдыңғы айдан: ${pctTxt(cur.liters, prev.liters)}`} />
        <Stat label="Шығын" value={fmtMoney(cur.expenses)} tone="loss" hint={`Алдыңғы айдан: ${pctTxt(cur.expenses, prev.expenses)}`} />
      </div>

      {goal > 0 ? (
        <Card title="Айлық мақсат">
          <div className="mb-1 flex justify-between text-sm"><span>Таза пайда мақсаты: <b>{fmtMoney(goal)}</b></span><span className="font-bold">{progress.toFixed(0)}%</span></div>
          <div className="h-4 overflow-hidden rounded-full bg-slate-200"><div className={`h-full ${cur.net_profit >= goal ? 'bg-profit' : 'bg-accent'}`} style={{ width: `${progress}%` }} /></div>
          <p className="mt-2 text-sm text-slate-600">{cur.net_profit >= goal ? 'Мақсат орындалды.' : `Мақсатқа дейін қалды: ${fmtMoney(goal - cur.net_profit)}`}</p>
        </Card>
      ) : <Alert tone="info">Айлық мақсатты «Баптаулар» бетінде көрсетсеңіз, мұнда орындалу барысы шығады.</Alert>}

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title={`Қай өнім пайдалы · ${monthTitle(ym)}`}>
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Өнім</th><th className="num">Литр</th><th className="num">Сатылым</th><th className="num">Пайда</th><th className="num">Пайда / литр</th><th className="num">Маржа</th></tr></thead>
              <tbody>
                {cur.by_product.filter((p) => p.revenue > 0).map((p) => (
                  <tr key={p.product_id}><td className="font-medium">{p.name}</td><td className="num">{fmtLiters(p.liters)}</td><td className="num">{fmtMoney(p.revenue)}</td>
                    <td className={`num ${p.profit < 0 ? 'text-loss' : 'text-profit'}`}>{fmtMoney(p.profit)}</td>
                    <td className="num">{p.liters > 0 ? fmtMoney(p.profit / p.liters) : '—'}</td>
                    <td className="num">{p.revenue > 0 ? `${((p.profit / p.revenue) * 100).toFixed(1)}%` : '—'}</td></tr>
                ))}
                {cur.by_product.every((p) => p.revenue <= 0) && <tr><td colSpan={6}><Empty text="Бұл айда сатылым жоқ" /></td></tr>}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="Қойма қанша күнге жетеді (соңғы 14 күн бойынша)">
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Жанармай</th><th className="num">Қалдық</th><th className="num">Тәулігіне орта</th><th className="num">Жетеді</th></tr></thead>
              <tbody>
                {fc.map((r) => {
                  const d = r.days_left == null ? null : Number(r.days_left)
                  return (
                    <tr key={r.product_id}><td className="font-medium">{name(r.product_id)}</td><td className="num">{fmtLiters(Number(r.balance))}</td><td className="num">{fmtLiters(Number(r.avg_daily))}</td>
                      <td className={`num font-bold ${d != null && d < 3 ? 'text-loss' : d != null && d < 7 ? 'text-accent' : ''}`}>{d == null ? 'сатылым жоқ' : `≈ ${d} күн`}</td></tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card className="mt-4" title={`${ym.slice(0, 4)} жыл: айлар бойынша таза нәтиже`}>
        <BarsChart data={series.map((p, i) => ({ label: MONTHS_SHORT[i], revenue: p.revenue, net: p.revenue - p.cogs + p.other_income - p.expenses }))}
          series={[{ key: 'revenue', name: 'Сатылым', color: COLORS.revenue }, { key: 'net', name: 'Таза пайда', color: COLORS.profit }]} />
      </Card>

      <Card className="mt-4" title="Қойма өлшемі: нақты және жүйедегі қалдық"
        right={<button className="btn-primary btn-sm" onClick={() => setAdd({ product: fuels[0]?.id ?? '', date: todayISO(), qty: '', note: '' })}>+ Өлшем енгізу</button>}>
        <p className="mb-3 text-sm text-slate-600">Цистернадағы нақты көлемді өлшеп енгізіңіз. Айырма теріс болса, жанармай жетіспейді (шығын, булану, қате). Үлкен айырма — тексеру керек деген белгі.</p>
        {checks.length === 0 ? <Empty text="Әлі өлшем енгізілмеген" /> : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Күні</th><th>Жанармай</th><th className="num">Нақты өлшем</th><th className="num">Жүйеде</th><th className="num">Айырма</th><th>Түсініктеме</th><th /></tr></thead>
              <tbody>
                {checks.map((c) => (
                  <tr key={c.id}><td>{fmtDate(c.check_date)}</td><td className="font-medium">{name(c.product_id)}</td><td className="num">{fmtLiters(c.measured_qty)}</td><td className="num">{fmtLiters(c.system_qty)}</td>
                    <td className={`num font-bold ${c.diff_qty < 0 ? 'text-loss' : c.diff_qty > 0 ? 'text-accent' : 'text-profit'}`}>{fmtLiters(c.diff_qty)}{c.system_qty > 0 && c.diff_qty !== 0 ? ` (${((c.diff_qty / c.system_qty) * 100).toFixed(1)}%)` : ''}</td>
                    <td>{c.note ?? ''}</td>
                    <td className="text-right"><button className="btn-ghost btn-sm text-loss" onClick={() => setDel(c.id)} aria-label="Жою"><Icon name="trash" className="h-4 w-4" /></button></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {add && (
        <Modal open title="Қойма өлшемін енгізу" onClose={() => setAdd(null)}>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault()
            const r = await run(() => rpc('add_stock_check', { p_product: add.product, p_date: add.date, p_measured: num(add.qty), p_note: add.note || null }), 'Өлшем сақталды')
            if (r !== undefined) { setAdd(null); reload() }
          }}>
            <Field label="Жанармай"><select className="inp" value={add.product} onChange={(e) => setAdd({ ...add, product: e.target.value })}>{fuels.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Күні"><DateInput className="inp" value={add.date} onChange={(e) => setAdd({ ...add, date: e.target.value })} /></Field>
              <Field label="Нақты көлем, л"><input inputMode="decimal" className="inp" required autoFocus value={add.qty} onChange={(e) => setAdd({ ...add, qty: e.target.value })} /></Field>
            </div>
            <Field label="Түсініктеме"><input className="inp" value={add.note} onChange={(e) => setAdd({ ...add, note: e.target.value })} /></Field>
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setAdd(null)}>Бас тарту</button><button className="btn-primary" disabled={busy || add.qty.trim() === ''}>Сақтау</button></div>
          </form>
        </Modal>
      )}
      <Confirm open={!!del} busy={busy} title="Өлшемді жою" text="Бұл өлшем жазбасы жойылады. Қойма қалдығы өзгермейді." onNo={() => setDel(null)}
        onYes={async () => { if (!del) return; const r = await run(() => rpc('delete_stock_check', { p_id: del }), 'Жойылды'); if (r !== undefined) { setDel(null); reload() } }} />
    </>
  )
}
