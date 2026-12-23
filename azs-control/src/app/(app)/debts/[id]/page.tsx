'use client'
import { DateInput } from '@/components/DateInput'
import { useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { PageHeader, Card, Modal, Field, Stat, Loading, ErrorBox, Empty, Chip, Confirm, Alert } from '@/components/ui'
import Icon from '@/components/Icon'
import { useAction, useData, useToast } from '@/lib/hooks'
import { rpc } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import { buildLedger, debtStatus, type DebtRow } from '@/lib/calc'
import { exportExcel, exportPdf, exportReceipt } from '@/lib/export'
import { debtReminderLink } from '@/lib/notify'
import AdvanceModal from '@/components/AdvanceModal'
import { M, L, type Section } from '@/lib/reports'
import { fmtDate, fmtLiters, fmtMoney, todayISO } from '@/lib/format'
import { REPAY_LABEL } from '@/lib/labels'

const num = (s: string) => (s.trim() === '' ? 0 : Number(s.replace(',', '.')))

export default function CustomerCard() {
  const { id } = useParams<{ id: string }>()
  const [pay, setPay] = useState<{ mode: 'full' | 'part'; amount: string; method: 'cash' | 'card'; date: string; note: string } | null>(null)
  const [edit, setEdit] = useState<{ name: string; phone: string; car: string } | null>(null)
  const [delPay, setDelPay] = useState<string | null>(null)
  const [delDebt, setDelDebt] = useState<string | null>(null)
  const [adv, setAdv] = useState(false)
  const { busy, run } = useAction()
  const toast = useToast()

  const { data, error, loading, reload } = useData(async () => {
    const [c, d, p] = await Promise.all([
      sb().from('customer_balances').select('*').eq('id', id).maybeSingle(),
      sb().from('customer_debts').select('*, products(name)').eq('customer_id', id),
      sb().from('debt_payments').select('*').eq('customer_id', id),
    ])
    if (c.error) throw new Error(c.error.message)
    if (d.error) throw new Error(d.error.message)
    if (p.error) throw new Error(p.error.message)
    if (!c.data) throw new Error('Клиент табылмады')
    const cust = { ...c.data, total_debt: Number(c.data.total_debt), total_paid: Number(c.data.total_paid), balance: Number(c.data.balance), liters: Number(c.data.liters) } as DebtRow
    const ledger = buildLedger(
      (d.data as any[]).map((x) => ({ id: x.id, debt_date: x.debt_date, product_name: x.sale_id ? (x.products?.name ?? '') : 'Бұрынғы қарыз', manual: !x.sale_id, liters: Number(x.liters), amount: Number(x.amount), created_at: x.created_at })),
      (p.data as any[]).map((x) => ({ id: x.id, paid_at: x.paid_at, amount: Number(x.amount), method: x.method, note: x.is_advance ? (x.note ? `Артық ақша: ${x.note}` : 'Артық ақша (сдача)') : x.note, created_at: x.created_at })),
    )
    return { cust, ledger }
  }, [id])

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error ?? 'Қате'} retry={reload} />
  const { cust, ledger } = data
  const st = debtStatus(cust)

  const sections = (): Section[] => [
    { title: `Қарыз тарихы — ${cust.full_name}`, head: ['Көрсеткіш', 'Мәні'], rows: [
      ['Аты-жөні', cust.full_name], ['Телефон', cust.phone ?? '—'], ['Көлік нөмірі', cust.car_number ?? '—'],
      ['Жалпы қарыз алған', M(cust.total_debt)], ['Қайтарған', M(cust.total_paid)], ['Қалған қарыз', M(cust.balance, cust.balance > 0 ? 'loss' : undefined)], ['Төлем жағдайы', st.label],
    ] },
    { title: 'Операциялар тарихы', head: ['Күні', 'Түрі', 'Жанармай', 'Литр', 'Қарыз', 'Төлем', 'Қалған қарыз'],
      rows: ledger.map((e) => [fmtDate(e.date), e.kind === 'debt' ? 'Қарыз алды' : `Төледі (${REPAY_LABEL[e.method as 'cash' | 'card'] ?? ''})`, e.productName ?? '', e.kind === 'debt' ? L(e.liters ?? 0) : '', e.kind === 'debt' ? M(e.amount) : '', e.kind === 'payment' ? M(e.amount) : '', M(e.running)]) },
  ]
  const fname = `Қарыз_${cust.full_name}`

  const openPay = () => setPay({ mode: 'full', amount: String(cust.balance), method: 'cash', date: todayISO(), note: '' })

  return (
    <>
      <div className="mb-3"><Link href="/debts" className="text-sm font-semibold text-slate-400 hover:text-white">← Қарыздар тізіміне оралу</Link></div>
      <PageHeader title={cust.full_name} subtitle={[cust.phone, cust.car_number].filter(Boolean).join(' · ') || 'Телефон мен көлік нөмірі көрсетілмеген'}>
        <button className="btn-ghost" onClick={() => setEdit({ name: cust.full_name, phone: cust.phone ?? '', car: cust.car_number ?? '' })}><Icon name="edit" className="h-4 w-4" /> Өзгерту</button>
        <button className="btn-ghost" onClick={() => exportExcel(fname, sections()).catch(() => toast('err', 'Excel жасау мүмкін болмады'))}><Icon name="download" className="h-4 w-4" /> Excel</button>
        <button className="btn-ghost" onClick={() => exportPdf(fname, `Қарыз тарихы: ${cust.full_name}`, `Қалған қарыз: ${fmtMoney(cust.balance)}`, sections(), { landscape: false }).catch(() => toast('err', 'PDF жасау мүмкін болмады'))}><Icon name="download" className="h-4 w-4" /> PDF</button>
        {cust.balance > 0 && debtReminderLink(cust.full_name, cust.phone, cust.balance) && <a className="btn-ghost" href={debtReminderLink(cust.full_name, cust.phone, cust.balance)!} target="_blank" rel="noreferrer">WhatsApp: еске салу</a>}
        <button className="btn-ghost" onClick={() => setAdv(true)}>Сдача / артық ақша</button>
        <button className="btn-primary" onClick={openPay} disabled={cust.balance <= 0}>Қарызды өтеу</button>
      </PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Жалпы қарыз алған" value={fmtMoney(cust.total_debt)} hint={fmtLiters(cust.liters)} />
        <Stat label="Қайтарған ақша" value={fmtMoney(cust.total_paid)} tone="profit" hint={cust.last_payment_date ? `Соңғы төлем: ${fmtDate(cust.last_payment_date)}` : undefined} />
        <Stat label={cust.balance < 0 ? 'Клиенттің артық ақшасы (кассада)' : 'Қазіргі қалған қарызы'} value={fmtMoney(Math.abs(cust.balance))} tone={cust.balance > 0 ? 'loss' : 'profit'} big hint={cust.balance < 0 ? 'Келесі қарызға автоматты есептеледі' : undefined} />
        <div className="panel flex flex-col justify-center p-4"><span className="lbl">Төлем жағдайы</span><div><Chip tone={st.tone}>{st.label}</Chip></div></div>
      </div>

      <Card title="Қарыз және төлем тарихы">
        {ledger.length === 0 ? <Empty text="Әлі операция жоқ" /> : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Күні</th><th>Операция</th><th>Жанармай</th><th className="num">Литр</th><th className="num">Қарыз</th><th className="num">Төлем</th><th className="num">Қалған қарыз</th><th /></tr></thead>
              <tbody>
                {ledger.map((e) => (
                  <tr key={e.kind + e.id}>
                    <td>{fmtDate(e.date)}</td>
                    <td>{e.kind === 'debt' ? <Chip tone="red">Қарыз алды</Chip> : <Chip tone="green">Төледі · {REPAY_LABEL[e.method as 'cash' | 'card']}</Chip>}{e.note ? <span className="ml-2 text-xs text-slate-400">{e.note}</span> : null}</td>
                    <td>{e.productName ?? '—'}</td>
                    <td className="num">{e.kind === 'debt' ? fmtLiters(e.liters ?? 0) : ''}</td>
                    <td className="num text-loss">{e.kind === 'debt' ? fmtMoney(e.amount) : ''}</td>
                    <td className="num text-profit">{e.kind === 'payment' ? fmtMoney(e.amount) : ''}</td>
                    <td className="num font-bold">{fmtMoney(e.running)}</td>
                    <td className="whitespace-nowrap text-right">{e.kind === 'debt' && e.manual && <button className="btn-ghost btn-sm text-loss" onClick={() => setDelDebt(e.id)} aria-label="Бұрынғы қарызды жою"><Icon name="trash" className="h-4 w-4" /></button>}{e.kind === 'payment' && <>
                      <button className="btn-ghost btn-sm" onClick={() => exportReceipt(`Чек_${cust.full_name}_${e.date}`, 'Қарыз төлемі', [['Клиент', cust.full_name], ['Күні', fmtDate(e.date)], ['Төлем түрі', REPAY_LABEL[e.method as 'cash' | 'card'] ?? ''], ['Қалған қарыз', fmtMoney(e.running)]], ['Төленді', fmtMoney(e.amount)]).catch(() => toast('err', 'Чек жасау мүмкін болмады'))}>Чек</button>{' '}
                      <button className="btn-ghost btn-sm text-loss" onClick={() => setDelPay(e.id)} aria-label="Төлемді жою"><Icon name="trash" className="h-4 w-4" /></button></>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {adv && <AdvanceModal customers={[cust]} customer={cust} onClose={() => setAdv(false)} onDone={() => { setAdv(false); reload() }} />}

      {pay && (
        <Modal open title="Қарызды өтеу" onClose={() => setPay(null)}>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault()
            const amount = pay.mode === 'full' ? cust.balance : num(pay.amount)
            const r = await run(() => rpc('create_debt_payment', { p_customer: id, p_date: pay.date, p_amount: amount, p_method: pay.method, p_note: pay.note || null }), 'Төлем қабылданды')
            if (r !== undefined) { setPay(null); reload() }
          }}>
            <div className="rounded-xl bg-loss-soft p-3 text-sm">Қазіргі қарыз: <b className="text-lg text-loss">{fmtMoney(cust.balance)}</b></div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={pay.mode === 'full' ? 'btn-primary' : 'btn-ghost'} onClick={() => setPay({ ...pay, mode: 'full', amount: String(cust.balance) })}>Толық төлеу</button>
              <button type="button" className={pay.mode === 'part' ? 'btn-primary' : 'btn-ghost'} onClick={() => setPay({ ...pay, mode: 'part', amount: '' })}>Жартылай төлеу</button>
            </div>
            <Field label="Төлем сомасы, ₸"><input inputMode="decimal" className="inp" disabled={pay.mode === 'full'} value={pay.mode === 'full' ? String(cust.balance) : pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} autoFocus /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Төлем түрі"><select className="inp" value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value as 'cash' | 'card' })}><option value="cash">Қолма-қол</option><option value="card">Kaspi / карта</option></select></Field>
              <Field label="Күні"><DateInput className="inp" value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></Field>
            </div>
            <Field label="Түсініктеме"><input className="inp" value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} /></Field>
            {(() => {
              const a = pay.mode === 'full' ? cust.balance : num(pay.amount)
              if (a > cust.balance) return <Alert tone="error">Төлем қалған қарыздан артық болмауы керек</Alert>
              return a > 0 ? <div className="text-sm">Төлемнен кейін қалған қарыз: <b className={cust.balance - a > 0 ? 'text-loss' : 'text-profit'}>{fmtMoney(cust.balance - a)}</b></div> : null
            })()}
            <p className="text-xs text-slate-500">Қарыз қайтарымы жаңа сатылым болып есептелмейді — ол тек кассаға ақша түсімі ретінде жазылады.</p>
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setPay(null)}>Бас тарту</button>
              <button className="btn-primary" disabled={busy || (pay.mode === 'part' && (num(pay.amount) <= 0 || num(pay.amount) > cust.balance))}>{busy ? 'Күтіңіз…' : 'Төлемді қабылдау'}</button></div>
          </form>
        </Modal>
      )}

      {edit && (
        <Modal open title="Клиент деректерін өзгерту" onClose={() => setEdit(null)}>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault()
            const r = await run(async () => {
              const { error: er } = await sb().from('customers').update({ full_name: edit.name.trim(), phone: edit.phone.trim() || null, car_number: edit.car.trim() || null }).eq('id', id)
              if (er) throw new Error(er.message)
              return true
            }, 'Сақталды')
            if (r) { setEdit(null); reload() }
          }}>
            <Field label="Аты-жөні"><input className="inp" required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Телефон нөмірі"><input className="inp" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
            <Field label="Көлік нөмірі"><input className="inp" value={edit.car} onChange={(e) => setEdit({ ...edit, car: e.target.value })} /></Field>
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setEdit(null)}>Бас тарту</button><button className="btn-primary" disabled={busy || !edit.name.trim()}>Сақтау</button></div>
          </form>
        </Modal>
      )}

      <Confirm open={!!delDebt} busy={busy} title="Бұрынғы қарызды жою" text="Бұл қолмен енгізілген қарыз жолы жойылады." onNo={() => setDelDebt(null)}
        onYes={async () => { if (!delDebt) return; const r = await run(() => rpc('delete_manual_debt', { p_id: delDebt }), 'Қарыз жойылды'); if (r !== undefined) { setDelDebt(null); reload() } }} />

      <Confirm open={!!delPay} busy={busy} title="Төлемді жою" text="Бұл төлем жойылып, қарыз қайта көбейеді. Кассадағы түсім де алынады." onNo={() => setDelPay(null)}
        onYes={async () => { if (!delPay) return; const r = await run(() => rpc('delete_debt_payment', { p_id: delPay }), 'Төлем жойылды'); if (r !== undefined) { setDelPay(null); reload() } }} />
    </>
  )
}
