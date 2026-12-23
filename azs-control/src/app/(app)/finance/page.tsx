'use client'
import { DateInput } from '@/components/DateInput'
import { useState } from 'react'
import { PageHeader, Stat, Card, Loading, ErrorBox, Field, Tabs } from '@/components/ui'
import { BarsChart, COLORS } from '@/components/Charts'
import { ExportButtons, SectionTable } from '@/components/ReportView'
import { useData } from '@/lib/hooks'
import { getSeries, getSummary } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import { M, periodSections, type Section } from '@/lib/reports'
import { fmtDate, fmtMoney, MONTHS_SHORT, monthRange, thisMonth, thisYear, todayISO, yearRange } from '@/lib/format'

type Preset = 'today' | 'month' | 'year' | 'custom'

export default function FinancePage() {
  const [preset, setPreset] = useState<Preset>('month')
  const [custom, setCustom] = useState<[string, string]>([monthRange(thisMonth())[0], todayISO()])
  const [from, to] = preset === 'today' ? [todayISO(), todayISO()] : preset === 'month' ? monthRange(thisMonth()) : preset === 'year' ? yearRange(thisYear()) : custom
  const days = Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000) + 1
  const bucket = days > 62 ? 'month' : 'day'

  const { data, error, loading, reload } = useData(async () => {
    const [s, series, tx] = await Promise.all([
      getSummary(from, to), getSeries(from, to, bucket),
      sb().from('cash_transactions').select('direction,method,amount,source_type').gte('tx_date', from).lte('tx_date', to).limit(50000),
    ])
    if (tx.error) throw new Error(tx.error.message)
    const flow = { inCash: 0, inCard: 0, outCash: 0, outCard: 0 }
    for (const t of tx.data as any[]) {
      const a = Number(t.amount)
      if (t.direction === 'in') t.method === 'cash' ? (flow.inCash += a) : (flow.inCard += a)
      else t.method === 'cash' ? (flow.outCash += a) : (flow.outCard += a)
    }
    return { s, series, flow }
  }, [from, to])

  const sections: Section[] = data ? [
    ...periodSections(`Пайда мен шығын: ${fmtDate(from)} — ${fmtDate(to)}`, data.s),
    { title: 'Касса және карта қозғалысы', head: ['Көрсеткіш', 'Қолма-қол', 'Kaspi / карта', 'Барлығы'], rows: [
      ['Түсім (сатылым, қарыз қайтарымы, басқа кіріс)', M(data.flow.inCash), M(data.flow.inCard), M(data.flow.inCash + data.flow.inCard)],
      ['Шығыс (жанармай сатып алу, шығындар)', M(data.flow.outCash), M(data.flow.outCard), M(data.flow.outCash + data.flow.outCard)],
      ['Айырма', M(data.flow.inCash - data.flow.outCash), M(data.flow.inCard - data.flow.outCard), M(data.flow.inCash + data.flow.inCard - data.flow.outCash - data.flow.outCard)],
    ] },
    { title: 'Таза пайда қалай есептеледі', head: ['Қадам', 'Сома'], rows: [
      ['Сатылым түсімі', M(data.s.revenue)], ['− Сатылған өнімнің өзіндік құны (жанармай сатып алу осында есептеледі)', M(data.s.cogs)],
      ['= Жалпы пайда', M(data.s.gross_profit, data.s.gross_profit < 0 ? 'loss' : 'profit')], ['+ Басқа кірістер', M(data.s.other_income)], ['− Шығындар', M(data.s.expenses)],
      ['= Таза пайда', M(data.s.net_profit, data.s.net_profit < 0 ? 'loss' : 'profit')],
    ] },
  ] : []

  const chart = (data?.series ?? []).map((p) => ({ label: bucket === 'day' ? p.bucket.slice(8) : MONTHS_SHORT[Number(p.bucket.slice(5, 7)) - 1], income: p.revenue + p.other_income, expense: p.expenses, net: p.revenue - p.cogs + p.other_income - p.expenses }))

  return (
    <>
      <PageHeader title="Қаржылық есеп" subtitle={`${fmtDate(from)} — ${fmtDate(to)}`}>
        {data && <ExportButtons name={`Қаржылық_есеп_${from}_${to}`} title="Қаржылық есеп" subtitle={`${fmtDate(from)} — ${fmtDate(to)}`} sections={sections} />}
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="panel p-2"><Tabs value={preset} onChange={setPreset} items={[{ id: 'today', label: 'Бүгін' }, { id: 'month', label: 'Осы ай' }, { id: 'year', label: 'Осы жыл' }, { id: 'custom', label: 'Таңдау' }]} /></div>
        {preset === 'custom' && (
          <div className="panel flex items-end gap-2 p-3">
            <Field label="Бастап"><DateInput className="inp" value={custom[0]} onChange={(e) => e.target.value && setCustom([e.target.value, custom[1]])} /></Field>
            <Field label="Дейін"><DateInput className="inp" value={custom[1]} onChange={(e) => e.target.value && setCustom([custom[0], e.target.value])} /></Field>
          </div>
        )}
      </div>
      {loading && !data ? <Loading /> : error || !data ? <ErrorBox error={error ?? 'Қате'} retry={reload} /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Кіріс (сатылым + басқа)" value={fmtMoney(data.s.revenue + data.s.other_income)} tone="profit" />
            <Stat label="Шығын" value={fmtMoney(data.s.expenses)} tone="loss" />
            <Stat label="Жалпы пайда" value={fmtMoney(data.s.gross_profit)} tone={data.s.gross_profit < 0 ? 'loss' : 'profit'} />
            <Stat label="Таза пайда" value={fmtMoney(data.s.net_profit)} tone={data.s.net_profit < 0 ? 'loss' : 'profit'} big />
          </div>
          <Card title="Кіріс, шығын және таза пайда">
            <BarsChart data={chart} series={[{ key: 'income', name: 'Кіріс', color: COLORS.profit }, { key: 'expense', name: 'Шығын', color: COLORS.loss }, { key: 'net', name: 'Таза пайда', color: COLORS.navy }]} />
          </Card>
          {sections.map((s) => <SectionTable key={s.title} section={s} />)}
        </div>
      )}
    </>
  )
}
