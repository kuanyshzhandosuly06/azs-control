'use client'
import { useState } from 'react'
import Link from 'next/link'
import { PageHeader, Stat, Card, Loading, ErrorBox, Tabs, Alert } from '@/components/ui'
import { BarsChart, COLORS, Donut } from '@/components/Charts'
import { useData } from '@/lib/hooks'
import { getDebtAsOf, getInventory, getProducts, getSeries, getSummary } from '@/lib/api'
import { fmtDate, fmtLiters, fmtMoney, monthRange, MONTHS_SHORT, thisMonth, thisYear, todayISO, yearRange } from '@/lib/format'

type Grain = 'day' | 'month' | 'year'
type Period = 'today' | 'month' | 'year'

export default function Dashboard() {
  const today = todayISO()
  const [grain, setGrain] = useState<Grain>('day')
  const [period, setPeriod] = useState<Period>('month')

  const main = useData(async () => {
    const [t, products, inv, debt] = await Promise.all([getSummary(today, today), getProducts(), getInventory(), getDebtAsOf(today)])
    return { t, products, inv, debt }
  }, [today])

  const chart = useData(async () => {
    if (grain === 'day') {
      const [f, t] = monthRange(thisMonth())
      const s = await getSeries(f, t, 'day')
      return s.map((p) => ({ ...p, label: p.bucket.slice(8) }))
    }
    if (grain === 'month') {
      const [f, t] = yearRange(thisYear())
      const s = await getSeries(f, t, 'month')
      return s.map((p, i) => ({ ...p, label: MONTHS_SHORT[i] }))
    }
    const s = await getSeries(`${thisYear() - 4}-01-01`, `${thisYear()}-12-31`, 'year')
    return s.map((p) => ({ ...p, label: p.bucket.slice(0, 4) }))
  }, [grain])

  const split = useData(async () => {
    const [f, t] = period === 'today' ? [today, today] : period === 'month' ? monthRange(thisMonth()) : yearRange(thisYear())
    return getSummary(f, t)
  }, [period])

  if (main.loading && !main.data) return <Loading />
  if (main.error || !main.data) return <ErrorBox error={main.error ?? 'Қате'} retry={main.reload} />
  const { t, products, inv, debt } = main.data
  const fuels = products.filter((p) => p.kind === 'fuel' && p.is_active)
  const invBy = Object.fromEntries(inv.map((i) => [i.product_id, i.balance]))
  const fuelStock = fuels.reduce((a, p) => a + (invBy[p.id] ?? 0), 0)

  const warnings: string[] = []
  products.filter((p) => p.is_active).forEach((p) => {
    const b = invBy[p.id] ?? 0
    if (b < 0) warnings.push(`${p.name}: қойма қалдығы теріс (${fmtLiters(b)}). Келген жанармайды тіркеңіз`)
    else if (p.min_stock > 0 && b <= p.min_stock) warnings.push(`${p.name}: қалдық азайды — ${fmtLiters(b)} (шектен төмен: ${fmtLiters(p.min_stock)})`)
  })
  const noPrice = fuels.filter((p) => p.sell_price <= 0)

  return (
    <>
      <PageHeader title="Басты бет" subtitle={`Бүгін — ${fmtDate(today)}`}>
        <Link href="/sales?new=1" className="btn-primary">+ Жаңа сатылым</Link>
      </PageHeader>

      <div className="mb-4 space-y-2">
        {noPrice.length > 0 && (
          <Alert tone="info">Бағасы енгізілмеген: {noPrice.map((p) => p.name).join(', ')}. <Link href="/settings" className="font-semibold underline">Баптаулар</Link> бетінде бағаны көрсетіңіз.</Alert>
        )}
        {warnings.map((w) => <Alert key={w} tone="warn">{w}</Alert>)}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-4">
        <Stat label="Бүгінгі жалпы сатылым" value={fmtMoney(t.revenue)} tone="accent" hint={`${fmtLiters(t.liters)} сатылды`} />
        <Stat label="Бүгінгі қолма-қол ақша" value={fmtMoney(t.cash)} />
        <Stat label="Бүгінгі Kaspi / карта" value={fmtMoney(t.card)} />
        <Stat label="Бүгін қарызға сатылған" value={fmtMoney(t.debt_sales)} tone="loss" hint={t.debt_repaid > 0 ? `Қайтарылды: ${fmtMoney(t.debt_repaid)}` : undefined} />
        <Stat label="Бүгінгі шығын" value={fmtMoney(t.expenses)} tone="loss" />
        <Stat label="Жалпы пайда (бүгін)" value={fmtMoney(t.gross_profit)} tone={t.gross_profit < 0 ? 'loss' : 'profit'} />
        <Stat label="Таза пайда (бүгін)" value={fmtMoney(t.net_profit)} tone={t.net_profit < 0 ? 'loss' : 'profit'} />
        <Stat label="Барлық адамдардың қарызы" value={fmtMoney(debt)} tone={debt > 0 ? 'loss' : 'default'} hint={<Link href="/debts" className="font-semibold text-accent">Қарыздарды ашу →</Link>} />
        <div className="col-span-2 lg:col-span-3 xl:col-span-4">
          <Stat label="Қоймадағы жанармай қалдығы" value={fmtLiters(fuelStock)}
            hint={<span className="flex flex-wrap gap-x-5 gap-y-1">{fuels.map((p) => <span key={p.id}>{p.name}: <b className={(invBy[p.id] ?? 0) <= 0 ? 'text-loss' : 'text-slate-700'}>{fmtLiters(invBy[p.id] ?? 0)}</b></span>)}</span>} />
        </div>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3" title="Сатылым графигі"
          right={<Tabs value={grain} onChange={setGrain} items={[{ id: 'day', label: 'Күндік' }, { id: 'month', label: 'Айлық' }, { id: 'year', label: 'Жылдық' }]} />}>
          <p className="mb-2 text-xs text-slate-500">{grain === 'day' ? 'Осы айдың күндері' : grain === 'month' ? `${thisYear()} жылдың айлары` : 'Соңғы 5 жыл'}</p>
          {chart.loading && !chart.data ? <Loading /> : chart.error ? <ErrorBox error={chart.error} /> : (
            <BarsChart data={(chart.data ?? []).map((p) => ({ ...p, gross: p.revenue - p.cogs }))}
              series={[{ key: 'revenue', name: 'Сатылым', color: COLORS.revenue }, { key: 'gross', name: 'Жалпы пайда', color: COLORS.profit }]} />
          )}
        </Card>

        <Card className="xl:col-span-2" title="Жанармай түрлері бойынша"
          right={<Tabs value={period} onChange={setPeriod} items={[{ id: 'today', label: 'Бүгін' }, { id: 'month', label: 'Ай' }, { id: 'year', label: 'Жыл' }]} />}>
          {split.loading && !split.data ? <Loading /> : split.error ? <ErrorBox error={split.error} /> : (
            <Donut data={(split.data?.by_product ?? []).map((p) => ({ name: p.name, value: p.revenue, code: p.kind === 'oil' ? 'oil' : p.code }))} />
          )}
        </Card>

        <Card className="xl:col-span-5" title="Әр колонка бойынша сатылым"
          right={<span className="text-xs text-slate-500">{period === 'today' ? 'Бүгін' : period === 'month' ? 'Осы ай' : 'Осы жыл'}</span>}>
          {split.data && (
            <div className="grid gap-4 lg:grid-cols-2">
              <BarsChart h={220} data={split.data.by_dispenser.map((d) => ({ label: d.name, revenue: d.revenue }))} series={[{ key: 'revenue', name: 'Сатылым', color: COLORS.revenue }]} />
              <div className="overflow-x-auto">
                <table className="tbl">
                  <thead><tr><th>Колонка</th><th className="num">Литр</th><th className="num">Сатылым</th><th className="num">Пайда</th></tr></thead>
                  <tbody>
                    {split.data.by_dispenser.map((d) => (
                      <tr key={d.dispenser_id}><td className="font-medium">{d.name}</td><td className="num">{fmtLiters(d.liters)}</td><td className="num">{fmtMoney(d.revenue)}</td><td className={`num ${d.profit < 0 ? 'text-loss' : 'text-profit'}`}>{fmtMoney(d.profit)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>
      </div>
    </>
  )
}
