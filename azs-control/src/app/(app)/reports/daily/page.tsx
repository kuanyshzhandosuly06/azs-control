'use client'
import { DateInput } from '@/components/DateInput'
import { useState } from 'react'
import { PageHeader, Stat, Loading, ErrorBox, Alert, Confirm } from '@/components/ui'
import { ExportButtons, SectionTable } from '@/components/ReportView'
import { useAction, useData } from '@/lib/hooks'
import { rpc } from '@/lib/api'
import { getDebtAsOf, getProducts, getStockAsOf, getSummary } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import { dailySections, M, L, type Section } from '@/lib/reports'
import { addDays, fmtDate, fmtMoney, todayISO } from '@/lib/format'
import { PAY_LABEL } from '@/lib/labels'

export default function DailyReport() {
  const [date, setDate] = useState(todayISO())
  const [ask, setAsk] = useState<'close' | 'open' | null>(null)
  const { busy, run } = useAction()
  const { data, error, loading, reload } = useData(async () => {
    const [s, stock, products, debt, sales, closed] = await Promise.all([
      getSummary(date, date), getStockAsOf(date), getProducts(), getDebtAsOf(date),
      sb().from('sales').select('*, products(name), dispensers(number), sale_payments(method,amount)').eq('sale_date', date).order('created_at'),
      sb().from('day_closures').select('day').eq('day', date),
    ])
    if (sales.error) throw new Error(sales.error.message)
    return { s, stock, products, debt, sales: sales.data as any[], closed: ((closed.data as any[]) ?? []).length > 0 }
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
        {data && (data.closed ? <button className="btn-ghost" onClick={() => setAsk('open')}>Күнді қайта ашу</button> : <button className="btn-dark" onClick={() => setAsk('close')}>Күнді жабу</button>)}
        {data && <ExportButtons name={`Күндік_есеп_${date}`} title={`Күндік есеп — ${fmtDate(date)}`} subtitle="Бекеттің күндік қаржылық есебі" sections={sections} landscape />}
      </PageHeader>
      {loading && !data ? <Loading /> : error || !data ? <ErrorBox error={error ?? 'Қате'} retry={reload} /> : (
        <div className="space-y-4">
          {data.closed && <Alert tone="ok">Бұл күн жабылған: сатылым, шығын және төлемдерді өзгертуге болмайды. Түзету қажет болса, «Күнді қайта ашу» батырмасын басыңыз.</Alert>}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Жалпы сатылым" value={fmtMoney(data.s.revenue)} tone="accent" />
            <Stat label="Жалпы пайда" value={fmtMoney(data.s.gross_profit)} tone={data.s.gross_profit < 0 ? 'loss' : 'profit'} />
            <Stat label="Жалпы шығын" value={fmtMoney(data.s.expenses)} tone="loss" />
            <Stat label="Таза пайда" value={fmtMoney(data.s.net_profit)} tone={data.s.net_profit < 0 ? 'loss' : 'profit'} />
          </div>
          {sections.map((s) => <SectionTable key={s.title} section={s} />)}
        </div>
      )}
      <Confirm open={ask !== null} busy={busy} title={ask === 'close' ? 'Күнді жабу' : 'Күнді қайта ашу'}
        text={ask === 'close' ? `${fmtDate(date)} күні жабылады. Осыдан кейін бұл күннің деректерін кездейсоқ өзгерту мүмкін болмайды.` : `${fmtDate(date)} күні қайта ашылады. Деректерді өзгертуге болады.`}
        confirmText={ask === 'close' ? 'Иә, жабу' : 'Иә, ашу'} onNo={() => setAsk(null)}
        onYes={async () => { const r = await run(() => rpc(ask === 'close' ? 'close_day' : 'reopen_day', ask === 'close' ? { p_day: date } : { p_day: date }), ask === 'close' ? 'Күн жабылды' : 'Күн қайта ашылды'); if (r !== undefined) { setAsk(null); reload() } }} />
    </>
  )
}
