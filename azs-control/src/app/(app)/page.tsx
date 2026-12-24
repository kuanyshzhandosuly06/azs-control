'use client'
import { useState } from 'react'
import Link from 'next/link'
import { PageHeader, Stat, Card, Loading, ErrorBox, Tabs, Alert } from '@/components/ui'
import { BarsChart, COLORS, Donut } from '@/components/Charts'
import { useData } from '@/lib/hooks'
import { getCustomerBalances, getDebtAsOf, getInventory, getProducts, getSeries, getSummary, rpc } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import { getSettings } from '@/lib/settings'
import { debtAgeDays } from '@/lib/calc'
import { fmtDate, fmtLiters, fmtMoney, monthRange, MONTHS_SHORT, thisMonth, thisYear, todayISO, yearRange } from '@/lib/format'

type Grain = 'day' | 'month' | 'year'
type Period = 'today' | 'month' | 'year'

export default function Dashboard() {
  const today = todayISO()
  const [grain, setGrain] = useState<Grain>('day')
  const [period, setPeriod] = useState<Period>('month')

  const main = useData(async () => {
    const [t, products, inv, debt] = await Promise.all([getSummary(today, today), getProducts(), getInventory(), getDebtAsOf(today)])
    // Жаңа мүмкіндіктер (0002 миграциясы орындалмаса, дәл осы бөлік үнсіз өткізіледі)
    const [fm, cfg, balances, fc, shift, closed, cashBal, credit] = await Promise.all([
      getSummary(monthRange(thisMonth())[0], monthRange(thisMonth())[1]),
      getSettings(),
      getCustomerBalances().catch(() => []),
      rpc<any[]>('stock_forecast', { p_asof: today }).catch(() => []),
      sb().from('shifts').select('operator').is('ended_at', null).limit(1).then((r) => (r.error ? [] : (r.data as any[]))),
      sb().from('day_closures').select('day').eq('day', today).then((r) => (r.error ? [] : (r.data as any[]))),
      rpc<{ cash: number; card: number }>('cash_balance', { p_asof: today }).catch(() => null),
      rpc<number>('credit_as_of', { p_date: today }).then(Number).catch(() => 0),
    ])
    const late = balances.filter((b) => (debtAgeDays(b, today) ?? 0) > cfg.overdue_days)
    return { t, products, inv, debt, fm, cfg, late, fc, shift: shift[0]?.operator as string | undefined, closed: closed.length > 0, cashBal, credit }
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
  const { t, products, inv, debt, fm, cfg, late, fc, shift, closed, cashBal, credit } = main.data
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
  const noCost = fuels.filter((p) => !(Number(p.cost_price) > 0))
  fc.forEach((r: any) => {
    const d = r.days_left == null ? null : Number(r.days_left)
    const nm = products.find((p) => p.id === r.product_id)?.name
    if (d != null && d < 3 && nm) warnings.push(`${nm}: қор шамамен ${d} күнге ғана жетеді. Жанармай тапсырыс беріңіз`)
  })
  const lateSum = late.reduce((a, r) => a + r.balance, 0)
  const goalPct = cfg.monthly_goal > 0 ? Math.min(100, Math.max(0, (fm.net_profit / cfg.monthly_goal) * 100)) : 0

  return (
    <>
      <PageHeader title="Басты бет" subtitle={`Бүгін — ${fmtDate(today)}`}>
        <Link href="/sales?new=1" className="btn-primary">+ Жаңа сатылым</Link>
      </PageHeader>

      <div className="mb-4 space-y-2">
        {noCost.length > 0 && (
          <Alert tone="warn">Өзіндік құны 0 немесе жоқ: {noCost.map((p) => p.name).join(', ')}. Сондықтан пайда шынынан артық көрінеді. <Link href="/purchases" className="font-semibold underline">Жанармай сатып алуды</Link> жазыңыз немесе <Link href="/settings" className="font-semibold underline">Баптауларда</Link> өзіндік құнды көрсетіңіз.</Alert>
        )}
        {noPrice.length > 0 && (
          <Alert tone="info">Бағасы енгізілмеген: {noPrice.map((p) => p.name).join(', ')}. <Link href="/settings" className="font-semibold underline">Баптаулар</Link> бетінде бағаны көрсетіңіз.</Alert>
        )}
        {warnings.map((w) => <Alert key={w} tone="warn">{w}</Alert>)}
        {late.length > 0 && <Alert tone="error">Кешіккен қарыз ({cfg.overdue_days} күннен асқан): {late.length} адам, барлығы {fmtMoney(lateSum)}. <Link href="/debts" className="font-semibold underline">Қарыздарды ашу</Link></Alert>}
        {shift && <Alert tone="info">Ашық ауысым: {shift}. <Link href="/shifts" className="font-semibold underline">Ауысымдар</Link></Alert>}
        {closed && <Alert tone="ok">Бүгінгі күн жабылған.</Alert>}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-4">
        <Stat label="Бүгінгі жалпы сатылым" value={fmtMoney(t.revenue)} tone="accent" hint={`${fmtLiters(t.liters)} сатылды`} />
        <Stat label="Бүгінгі қолма-қол ақша" value={fmtMoney(t.cash)} />
        <Stat label="Бүгінгі Kaspi / карта" value={fmtMoney(t.card)} />
        <Stat label="Бүгін қарызға сатылған" value={fmtMoney(t.debt_sales)} tone="loss" hint={t.debt_repaid > 0 ? `Қайтарылды: ${fmtMoney(t.debt_repaid)}` : undefined} />
        <Stat label="Бүгінгі шығын" value={fmtMoney(t.expenses)} tone="loss" />
        <Stat label="Жалпы пайда (бүгін)" value={fmtMoney(t.gross_profit)} tone={t.gross_profit < 0 ? 'loss' : 'profit'} />
        <Stat label="Таза пайда (бүгін)" value={fmtMoney(t.net_profit)} tone={t.net_profit < 0 ? 'loss' : 'profit'} />
        <Stat label="Барлық адамдардың қарызы" value={fmtMoney(debt)} tone={debt > 0 ? 'loss' : 'default'} hint={credit > 0 ? <span>Артық ақша (клиенттерде): <b className="text-profit">{fmtMoney(credit)}</b> · <Link href="/debts" className="font-semibold text-accent">ашу →</Link></span> : <Link href="/debts" className="font-semibold text-accent">Қарыздарды ашу →</Link>} />
        {cashBal && <div className="col-span-2 lg:col-span-3 xl:col-span-4">
          <Stat label="Ортақ касса (барлық колонкадан)" value={fmtMoney(Number(cashBal.cash) + Number(cashBal.card))}
            hint={<span className="flex flex-wrap gap-x-5">Қолма-қол: <b className="text-slate-700">{fmtMoney(Number(cashBal.cash))}</b> <span>Kaspi / карта: <b className="text-slate-700">{fmtMoney(Number(cashBal.card))}</b></span></span>} />
        </div>}
        <div className="col-span-2 lg:col-span-3 xl:col-span-4">
          <Stat label="Қоймадағы жанармай қалдығы" value={fmtLiters(fuelStock)}
            hint={<span className="flex flex-wrap gap-x-5 gap-y-1">{fuels.map((p) => <span key={p.id}>{p.name}: <b className={(invBy[p.id] ?? 0) <= 0 ? 'text-loss' : 'text-slate-700'}>{fmtLiters(invBy[p.id] ?? 0)}</b></span>)}</span>} />
        </div>
      </div>

      {cfg.monthly_goal > 0 && (
        <div className="panel mt-4 p-4">
          <div className="mb-1 flex justify-between text-sm"><span className="font-semibold">Айлық мақсат: таза пайда {fmtMoney(fm.net_profit)} / {fmtMoney(cfg.monthly_goal)}</span><span className="font-bold">{goalPct.toFixed(0)}%</span></div>
          <div className="h-3 overflow-hidden rounded-full bg-slate-200"><div className={`h-full ${fm.net_profit >= cfg.monthly_goal ? 'bg-profit' : 'bg-accent'}`} style={{ width: `${goalPct}%` }} /></div>
        </div>
      )}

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
