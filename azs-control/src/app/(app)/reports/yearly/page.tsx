'use client'
import { useState } from 'react'
import { PageHeader, Stat, Card, Loading, ErrorBox, Field } from '@/components/ui'
import { BarsChart, COLORS, LinesChart } from '@/components/Charts'
import { ExportButtons, SectionTable } from '@/components/ReportView'
import { useData } from '@/lib/hooks'
import { getDebtAsOf, getProducts, getSeries, getStockAsOf, getSummary } from '@/lib/api'
import { comparisonSection, L, M, monthlySeriesSection, periodSections, type Section } from '@/lib/reports'
import { fmtLiters, fmtMoney, MONTHS, MONTHS_SHORT, thisYear, yearRange } from '@/lib/format'

export default function YearlyReport() {
  const [year, setYear] = useState(thisYear())
  const [cmp, setCmp] = useState(true)
  const years = Array.from({ length: 8 }, (_, i) => thisYear() - i)

  const { data, error, loading, reload } = useData(async () => {
    const [s, prev, series, prevSeries, stock, products, debt] = await Promise.all([
      getSummary(...yearRange(year)), getSummary(...yearRange(year - 1)),
      getSeries(...yearRange(year), 'month'), getSeries(...yearRange(year - 1), 'month'),
      getStockAsOf(`${year}-12-31`), getProducts(), getDebtAsOf(`${year}-12-31`),
    ])
    return { s, prev, series, prevSeries, stock, products, debt }
  }, [year])

  const sections: Section[] = data ? [
    ...periodSections(`Жылдық қаржылық есеп — ${year}`, data.s),
    monthlySeriesSection(`${year}: қаңтардан желтоқсанға дейін`, data.series, MONTHS),
    ...(cmp ? [comparisonSection(String(year), String(year - 1), data.s, data.prev)] : []),
    { title: `Жыл соңындағы (31.12.${year}) қойма қалдығы және қарыз`, head: ['Көрсеткіш', 'Мәні'],
      rows: [...data.products.filter((p) => p.is_active).map((p) => [p.name, L(data.stock[p.id] ?? 0)] as [string, ReturnType<typeof L>]), ['Барлық адамдардың қалған қарызы', M(data.debt, data.debt > 0 ? 'loss' : undefined)]] },
  ] : []

  const chart = (data?.series ?? []).map((p, i) => ({ label: MONTHS_SHORT[i], revenue: p.revenue, gross: p.revenue - p.cogs, net: p.revenue - p.cogs + p.other_income - p.expenses }))
  const cmpChart = (data?.series ?? []).map((p, i) => ({ label: MONTHS_SHORT[i], cur: p.revenue, prev: data!.prevSeries[i]?.revenue ?? 0 }))
  const fuelStock = data ? data.products.filter((p) => p.kind === 'fuel').reduce((a, p) => a + (data.stock[p.id] ?? 0), 0) : 0

  return (
    <>
      <PageHeader title="Жылдық есеп" subtitle={`${year} жыл`}>
        <select className="inp !w-auto" value={year} onChange={(e) => setYear(Number(e.target.value))}>{years.map((y) => <option key={y} value={y}>{y} жыл</option>)}</select>
        {data && <ExportButtons name={`Жылдық_есеп_${year}`} title={`Жылдық есеп — ${year}`} subtitle="Бекеттің жылдық қаржылық есебі" sections={sections} />}
      </PageHeader>
      {loading && !data ? <Loading /> : error || !data ? <ErrorBox error={error ?? 'Қате'} retry={reload} /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Жылдық жалпы сатылым" value={fmtMoney(data.s.revenue)} tone="accent" hint={`${fmtLiters(data.s.liters)} сатылды`} />
            <Stat label="Жалпы пайда" value={fmtMoney(data.s.gross_profit)} tone={data.s.gross_profit < 0 ? 'loss' : 'profit'} />
            <Stat label="Жалпы шығын" value={fmtMoney(data.s.expenses)} tone="loss" />
            <Stat label="Жылдық таза пайда" value={fmtMoney(data.s.net_profit)} tone={data.s.net_profit < 0 ? 'loss' : 'profit'} big />
            <Stat label="Жыл соңындағы қойма қалдығы" value={fmtLiters(fuelStock)} hint="жанармай" />
            <Stat label="Барлық адамдардың қалған қарызы" value={fmtMoney(data.debt)} tone={data.debt > 0 ? 'loss' : 'default'} hint="31.12 жағдайы бойынша" />
          </div>
          <Card title="Қаңтардан желтоқсанға дейінгі айлық график">
            <BarsChart data={chart} series={[{ key: 'revenue', name: 'Сатылым', color: COLORS.revenue }, { key: 'gross', name: 'Жалпы пайда', color: COLORS.navy }, { key: 'net', name: 'Таза пайда', color: COLORS.profit }]} />
          </Card>
          <Card title={`Алдыңғы жылмен салыстыру (${year} және ${year - 1})`} right={<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cmp} onChange={(e) => setCmp(e.target.checked)} /> Кестеге қосу</label>}>
            <LinesChart data={cmpChart} series={[{ key: 'cur', name: `${year} сатылым`, color: COLORS.revenue }, { key: 'prev', name: `${year - 1} сатылым`, color: COLORS.gray }]} />
          </Card>
          {sections.map((s) => <SectionTable key={s.title} section={s} />)}
        </div>
      )}
    </>
  )
}
