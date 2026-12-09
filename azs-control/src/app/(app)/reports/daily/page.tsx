'use client'
import { DateInput } from '@/components/DateInput'
import { useState } from 'react'
import { PageHeader, Stat, Loading, ErrorBox } from '@/components/ui'
import { ExportButtons, SectionTable } from '@/components/ReportView'
import { useData } from '@/lib/hooks'
import { getDebtAsOf, getProducts, getStockAsOf, getSummary } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import { dailySections, M, L, type Section } from '@/lib/reports'
import { addDays, fmtDate, fmtMoney, todayISO } from '@/lib/format'
import { PAY_LABEL } from '@/lib/labels'

export default function DailyReport() {
  const [date, setDate] = useState(todayISO())
  const { data, error, loading, reload } = useData(async () => {
    const [s, stock, products, debt, sales] = await Promise.all([
      getSummary(date, date), getStockAsOf(date), getProducts(), getDebtAsOf(date),
      sb().from('sales').select('*, products(name), dispensers(number), sale_payments(method,amount)').eq('sale_date', date).order('created_at'),
    ])
    if (sales.error) throw new Error(sales.error.message)
    return { s, stock, products, debt, sales: sales.data as any[] }
  }, [date])

  const sections: Section[] = data ? [
    ...dailySections(date, data.s, data.stock, data.products, data.debt),
    ...(data.sales.length ? [{
      title: 'Күннің сатылымдары', head: ['Өнім', 'Колонка', 'Литр', 'Бағасы', 'Сомасы', 'Төлем', 'Сатып алушы'],
      rows: data.sales.map((x) => [x.products?.name ?? '', x.dispensers?.number ? String(x.dispensers.number) : '—', L(Number(x.liters)), M(Number(x.price)), M(Number(x.total)),
        x.sale_payments.map((p: any) => `${PAY_LABEL[p.method as 'cash' | 'card' | 'debt']}: ${fmtMoney(Number(p.amount))}`).join('; '), x.customer_name ?? '']),
    } as Section] : []),
  ] : []

  return (
    <>
      <PageHeader title="Күндік есеп" subtitle="Кез келген күнді таңдап, сол күннің толық есебін көріңіз">
        <button className="btn-ghost" onClick={() => setDate(addDays(date, -1))}>←</button>
        <DateInput className="inp !w-auto" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        <button className="btn-ghost" onClick={() => setDate(addDays(date, 1))}>→</button>
        {data && <ExportButtons name={`Күндік_есеп_${date}`} title={`Күндік есеп — ${fmtDate(date)}`} subtitle="Бекеттің күндік қаржылық есебі" sections={sections} landscape />}
      </PageHeader>
      {loading && !data ? <Loading /> : error || !data ? <ErrorBox error={error ?? 'Қате'} retry={reload} /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Жалпы сатылым" value={fmtMoney(data.s.revenue)} tone="accent" />
            <Stat label="Жалпы пайда" value={fmtMoney(data.s.gross_profit)} tone={data.s.gross_profit < 0 ? 'loss' : 'profit'} />
            <Stat label="Жалпы шығын" value={fmtMoney(data.s.expenses)} tone="loss" />
            <Stat label="Таза пайда" value={fmtMoney(data.s.net_profit)} tone={data.s.net_profit < 0 ? 'loss' : 'profit'} />
          </div>
          {sections.map((s) => <SectionTable key={s.title} section={s} />)}
        </div>
      )}
    </>
  )
}
