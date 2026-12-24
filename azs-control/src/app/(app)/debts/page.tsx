'use client'
import { useMemo, useState } from 'react'
import Link from 'next/link'
import { PageHeader, Card, Modal, Field, Stat, Loading, ErrorBox, Empty, Chip, Tabs } from '@/components/ui'
import Icon from '@/components/Icon'
import { useAction, useData, useToast } from '@/lib/hooks'
import { getCustomerBalances, getProducts, rpc } from '@/lib/api'
import DebtBatch from '@/components/DebtBatch'
import AdvanceModal from '@/components/AdvanceModal'
import AssignUnnamed from '@/components/AssignUnnamed'
import { sb } from '@/lib/supabase/client'
import { debtAgeDays, debtStatus, searchCustomers, sortCustomers, type DebtSort } from '@/lib/calc'
import { getSettings } from '@/lib/settings'
import { debtReminderLink } from '@/lib/notify'
import { exportExcel, exportPdf } from '@/lib/export'
import { M, type Section } from '@/lib/reports'
import { fmtDate, fmtLiters, fmtMoney, todayISO } from '@/lib/format'

export default function DebtsPage() {
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<DebtSort>('balance')
  const [onlyDebt, setOnlyDebt] = useState(true)
  const [onlyOverdue, setOnlyOverdue] = useState(false)
  const [batch, setBatch] = useState(false)
  const [adv, setAdv] = useState(false)
  const [asg, setAsg] = useState<{ day: string; amount: number } | null>(null)
  const [add, setAdd] = useState<{ name: string; phone: string; car: string } | null>(null)
  const { busy, run } = useAction()
  const toast = useToast()
  const { data, error, loading, reload } = useData(async () => ({ rows: await getCustomerBalances(), cfg: await getSettings(), products: await getProducts(), unnamed: await rpc<{ day: string; amount: number }[]>('unnamed_debt_days').catch(() => []), unRepay: await sb().from('debt_payments').select('amount').is('customer_id', null).then((r) => (r.error ? [] : (r.data as { amount: number }[]))) }))
  const today = todayISO()

  const rows = useMemo(() => {
    const all = data?.rows ?? []
    const od = data?.cfg.overdue_days ?? 30
    const base = q.trim() ? searchCustomers(all, q) : all
    let r = onlyDebt && !q.trim() ? base.filter((x) => x.balance !== 0) : base
    if (onlyOverdue) r = r.filter((x) => (debtAgeDays(x, today) ?? 0) > od)
    return sortCustomers(r, sort)
  }, [data, q, sort, onlyDebt, onlyOverdue, today])

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error ?? 'Қате'} retry={reload} />

  const all = data.rows
  const od = data.cfg.overdue_days
  const isLate = (r: (typeof all)[number]) => (debtAgeDays(r, today) ?? 0) > od
  const totalDebt = all.reduce((a, r) => a + Math.max(r.balance, 0), 0)
  const debtors = all.filter((r) => r.balance > 0).length
  const credits = all.filter((r) => r.balance < 0)
  const creditSum = credits.reduce((a, r) => a - r.balance, 0)
  const late = all.filter(isLate)

  const section = (): Section => ({
    title: `Қарыздар тізімі — ${fmtDate(todayISO())}`,
    head: ['Аты-жөні', 'Телефон', 'Көлік нөмірі', 'Жалпы қарыз алған', 'Қайтарған', 'Қалған қарыз', 'Соңғы қарыз күні', 'Жағдайы'],
    rows: rows.map((r) => [r.full_name, r.phone ?? '', r.car_number ?? '', M(r.total_debt), M(r.total_paid), M(r.balance, r.balance > 0 ? 'loss' : undefined), fmtDate(r.last_debt_date), debtStatus(r).label]),
    foot: ['Барлығы', '', '', M(rows.reduce((a, r) => a + r.total_debt, 0)), M(rows.reduce((a, r) => a + r.total_paid, 0)), M(rows.reduce((a, r) => a + r.balance, 0)), '', ''],
  })

  return (
    <>
      <PageHeader title="Қарыздар" subtitle="Әр адамға жеке есепшот. Қарыз «Сатылым енгізу» арқылы қарызға сатқанда автоматты жазылады">
        <button className="btn-ghost" onClick={() => exportExcel(`Қарыздар_${todayISO()}`, [section()]).catch(() => toast('err', 'Excel жасау мүмкін болмады'))}><Icon name="download" className="h-4 w-4" /> Excel</button>
        <button className="btn-ghost" onClick={() => exportPdf(`Қарыздар_${todayISO()}`, 'Қарыздар тізімі', `Барлық қалған қарыз: ${fmtMoney(totalDebt)}`, [section()], { landscape: true }).catch(() => toast('err', 'PDF жасау мүмкін болмады'))}><Icon name="download" className="h-4 w-4" /> PDF</button>
        <button className="btn-ghost" onClick={() => setAdd({ name: '', phone: '', car: '' })}>+ Жаңа клиент</button>
        <button className="btn-ghost" onClick={() => setAdv(true)}>+ Сдача / артық ақша</button>
        <button className="btn-primary" onClick={() => setBatch(true)}>+ Бірнеше адамға қарыз</button>
      </PageHeader>

      {data.unnamed.length > 0 && (
        <div className="mb-4 rounded-2xl border border-accent/40 bg-accent-soft p-4">
          <div className="font-bold text-navy-800">Аты жазылмаған қарыз бар</div>
          <div className="mt-1 text-sm text-slate-600">Күндік есепте жалпы қарыз ретінде жазылған. Қай адам қанша алғанын осы жерден бөліп жазыңыз.</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {data.unnamed.map((u) => <button key={u.day} className="btn-primary btn-sm" onClick={() => setAsg({ day: String(u.day).slice(0, 10), amount: Number(u.amount) })}>{fmtDate(String(u.day).slice(0, 10))} · {fmtMoney(Number(u.amount))} — аттарын жазу</button>)}
          </div>
        </div>
      )}

      {(() => {
        const t = (data?.unRepay ?? []).reduce((x, r) => x + Number(r.amount), 0)
        return t > 0 ? (
          <div className="mb-4 rounded-xl border border-accent bg-accent-soft p-3 text-sm text-navy-800">
            Аты жазылмаған қайтарылған қарыз бар: <b>{fmtMoney(t)}</b>. Ол кассаға кірген, бірақ ешкімнің қарызынан алынбаған. <Link href="/sales" className="font-bold underline">Ауысым бетінде</Link> сомасының үстін басып, кім қайтарғанын тіркеңіз.
          </div>
        ) : null
      })()}
      <div className="relative mb-4">
        <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 text-slate-400" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} type="search"
          placeholder="Іздеу: аты-жөні, телефон немесе көлік нөмірі…"
          className="w-full rounded-2xl border-2 border-transparent bg-white py-4 pl-14 pr-4 text-lg font-medium text-slate-900 shadow-panel outline-none placeholder:text-slate-400 focus:border-accent" />
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Барлық адамдардың жалпы қарызы" value={fmtMoney(totalDebt)} tone="loss" big />
        <Stat label="Қарызы бар адамдар" value={debtors} hint={late.length > 0 ? <span className="font-semibold text-loss">Кешіккен ({od} күннен асқан): {late.length} адам · {fmtMoney(late.reduce((a, r) => a + r.balance, 0))}</span> : `Барлық клиент: ${all.length}`} />
        {creditSum > 0 && <Stat label="Клиенттерде артық ақша (кассада тұр)" value={fmtMoney(creditSum)} tone="profit" hint={`${credits.length} адам`} />}
        <div className="panel col-span-2 p-4 lg:col-span-1">
          <span className="lbl">Сұрыптау</span>
          <Tabs value={sort} onChange={setSort} items={[{ id: 'balance', label: 'Ең көп қарыз' }, { id: 'recent', label: 'Соңғы алғандар' }, { id: 'name', label: 'Аты бойынша' }]} />
          <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyDebt} onChange={(e) => setOnlyDebt(e.target.checked)} /> Тек қарызы барларды көрсету</label>
          <label className="mt-1 flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyOverdue} onChange={(e) => setOnlyOverdue(e.target.checked)} /> Тек кешіккендер ({od} күннен асқан)</label>
        </div>
      </div>

      <Card>
        {rows.length === 0 ? <Empty text={q ? `«${q}» бойынша ешкім табылмады` : all.length === 0 ? 'Әлі клиент жоқ. Қарызға сатылым енгізсеңіз, клиент автоматты қосылады.' : 'Қарызы бар адам жоқ'} /> : (
          <>
            <div className="mb-2 text-xs text-slate-500">{q ? `Табылды: ${rows.length}` : `Көрсетілді: ${rows.length}`}</div>
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th>Аты-жөні</th><th>Телефон</th><th>Көлік</th><th className="num">Жалпы қарызы</th><th>Соңғы қарыз алған күні</th><th>Төлем жағдайы</th><th /></tr></thead>
                <tbody>
                  {rows.map((r) => {
                    const s = debtStatus(r)
                    return (
                      <tr key={r.id} className="cursor-pointer">
                        <td><Link href={`/debts/${r.id}`} className="block font-semibold text-navy-800 hover:text-accent">{r.full_name}</Link></td>
                        <td>{r.phone ?? '—'}</td><td>{r.car_number ?? '—'}</td>
                        <td className={`num text-base font-bold ${r.balance > 0 ? 'text-loss' : r.balance < 0 ? 'text-profit' : 'text-slate-400'}`}>{r.balance < 0 ? `+${fmtMoney(-r.balance)} артық` : fmtMoney(r.balance)}</td>
                        <td>{fmtDate(r.last_debt_date)}</td>
                        <td><Chip tone={s.tone}>{s.label}</Chip>{isLate(r) && <span className="ml-1"><Chip tone="orange">Кешікті · {debtAgeDays(r, today)} күн</Chip></span>}</td>
                        <td className="text-right">{r.balance > 0 && debtReminderLink(r.full_name, r.phone, r.balance) && <a className="btn-ghost btn-sm" href={debtReminderLink(r.full_name, r.phone, r.balance)!} target="_blank" rel="noreferrer">WhatsApp</a>}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-slate-400">Толық тарихты көру үшін адамның атын басыңыз ({fmtLiters(rows.reduce((a, r) => a + r.liters, 0))} барлығы қарызға берілген)</p>
          </>
        )}
      </Card>

      {asg && <AssignUnnamed day={asg.day} remaining={asg.amount} customers={all} onClose={() => setAsg(null)} onDone={() => { setAsg(null); reload() }} />}
      {adv && <AdvanceModal customers={all} onClose={() => setAdv(false)} onDone={() => { setAdv(false); reload() }} />}
      {batch && <DebtBatch customers={all} products={data.products} onClose={() => setBatch(false)} onDone={() => { setBatch(false); reload() }} />}

      {add && (
        <Modal open title="Жаңа клиент" onClose={() => setAdd(null)}>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault()
            const r = await run(async () => {
              const { error: er } = await sb().from('customers').insert({ full_name: add.name.trim(), phone: add.phone.trim() || null, car_number: add.car.trim() || null })
              if (er) throw new Error(er.message)
              return true
            }, 'Клиент қосылды')
            if (r) { setAdd(null); reload() }
          }}>
            <Field label="Аты-жөні"><input className="inp" required autoFocus value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} /></Field>
            <Field label="Телефон нөмірі (міндетті емес)"><input className="inp" value={add.phone} onChange={(e) => setAdd({ ...add, phone: e.target.value })} /></Field>
            <Field label="Көлік нөмірі (міндетті емес)"><input className="inp" value={add.car} onChange={(e) => setAdd({ ...add, car: e.target.value })} /></Field>
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setAdd(null)}>Бас тарту</button><button className="btn-primary" disabled={busy || !add.name.trim()}>Сақтау</button></div>
          </form>
        </Modal>
      )}
    </>
  )
}
