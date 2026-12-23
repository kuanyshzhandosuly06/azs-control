'use client'
import { MonthInput } from '@/components/DateInput'
import { useState } from 'react'
import { PageHeader, Stat, Card, Loading, ErrorBox } from '@/components/ui'
import { BarsChart, COLORS } from '@/components/Charts'
import { ExportButtons, SectionTable } from '@/components/ReportView'
import { useData } from '@/lib/hooks'
import { getSeries, getSummary } from '@/lib/api'
import { monthlySeriesSection, periodSections } from '@/lib/reports'
import { fmtMoney, monthRange, monthTitle, MONTHS, MONTHS_SHORT, thisMonth, yearRange } from '@/lib/format'

export default function MonthlyReport() {
  const [month, setMonth] = useState(thisMonth())
  const year = Number(month.slice(0, 4))
  const { data, error, loading, reload } = useData(async () => {
    const [s, series] = await Promise.all([getSummary(...monthRange(month)), getSeries(...yearRange(year), 'month')])
    return { s, series }
  }, [month])

  const sections = data ? [...periodSections(`Айлық есеп — ${monthTitle(month)}`, data.s), monthlySeriesSection(`${year} жылдың 12 айы`, data.series, MONTHS)] : []
  const chart = (data?.series ?? []).map((p, i) => ({ label: MONTHS_SHORT[i], revenue: p.revenue, gross: p.revenue - p.cogs, net: p.revenue - p.cogs + p.other_income - p.expenses }))

  return (
    <>
      <PageHeader title="Айлық есеп" subtitle={monthTitle(month)}>
        <MonthInput className="inp !w-auto" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        {data && <ExportButtons name={`Айлық_есеп_${month}`} title={`Айлық есеп — ${monthTitle(month)}`} subtitle="Бекеттің айлық қаржылық есебі" sections={sections} />}
      </PageHeader>
      {loading && !data ? <Loading /> : error || !data ? <ErrorBox error={error ?? 'Қате'} retry={reload} /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Жалпы түсім" value={fmtMoney(data.s.revenue)} tone="accent" />
            <Stat label="Жалпы пайда" value={fmtMoney(data.s.gross_profit)} tone={data.s.gross_profit < 0 ? 'loss' : 'profit'} />
            <Stat label="Шығындар" value={fmtMoney(data.s.expenses)} tone="loss" />
            <Stat label="Таза пайда" value={fmtMoney(data.s.net_profit)} tone={data.s.net_profit < 0 ? 'loss' : 'profit'} />
          </div>
          <Card title={`${year} жыл — 12 айдың салыстырмасы`}>
            <BarsChart data={chart} series={[{ key: 'revenue', name: 'Сатылым', color: COLORS.revenue }, { key: 'gross', name: 'Жалпы пайда', color: COLORS.navy }, { key: 'net', name: 'Таза пайда', color: COLORS.profit }]} />
          </Card>
          {sections.map((s) => <SectionTable key={s.title} section={s} />)}
        </div>
      )}
    </>
  )
}
