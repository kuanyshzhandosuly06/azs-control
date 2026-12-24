'use client'
import { DateInput } from '@/components/DateInput'
import { Suspense, useEffect, useMemo, useState } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { PageHeader, Card, Modal, Field, Alert, Loading, ErrorBox, Empty, Chip, Confirm } from '@/components/ui'
import Icon from '@/components/Icon'
import DayReport from '@/components/DayReport'
import { useAction, useData } from '@/lib/hooks'
import { exportReceipt } from '@/lib/export'
import { getCustomerBalances, getDispensers, getInventory, getProducts, rpc } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import { calcTotal, checkPayments, searchCustomers, type DebtRow } from '@/lib/calc'
import { addDays, fmtDate, fmtLiters, fmtMoney, round2, todayISO } from '@/lib/format'
import { PAY_LABEL, type PayMethod } from '@/lib/labels'
import type { Dispenser, Inventory, Product, SaleRow } from '@/lib/types'

type FormState = {
  id?: string; date: string; productId: string; dispenserId: string; liters: string; price: string
  cash: string; card: string; debt: string; manualPay: boolean
  customerId: string | null; customerName: string; phone: string; car: string; note: string; allowNeg: boolean
}

const num = (s: string) => (s.trim() === '' ? 0 : Number(s.replace(',', '.')))

export default function SalesPage() {
  return <Suspense fallback={<Loading />}><SalesInner /></Suspense>
}

function SalesInner() {
  const params = useSearchParams()
  const router = useRouter()
  const [from, setFrom] = useState(addDays(todayISO(), -6))
  const [to, setTo] = useState(todayISO())
  const [productF, setProductF] = useState('')
  const [payF, setPayF] = useState('')
  const [form, setForm] = useState<FormState | null>(null)
  const [showList, setShowList] = useState(true)
  const [del, setDel] = useState<SaleRow | null>(null)
  const { busy, run } = useAction()

  const ref = useData(async () => {
    const [products, dispensers, inv, customers] = await Promise.all([getProducts(), getDispensers(), getInventory(), getCustomerBalances()])
    return { products, dispensers, inv, customers }
  })
  const sales = useData(async () => {
    const { data, error } = await sb().from('sales')
      .select('*, products(name,kind), dispensers(number,name), sale_payments(method,amount)')
      .gte('sale_date', from).lte('sale_date', to)
      .order('sale_date', { ascending: false }).order('created_at', { ascending: false }).limit(1000)
    if (error) throw new Error(error.message)
    return (data as any[]).map((r) => ({
      ...r, liters: Number(r.liters), price: Number(r.price), total: Number(r.total),
      sale_payments: r.sale_payments.map((p: any) => ({ method: p.method, amount: Number(p.amount) })),
    })) as SaleRow[]
  }, [from, to])

  const products = ref.data?.products ?? []
  const sellable = products.filter((p) => p.is_active)

  function blank(over: Partial<FormState> = {}): FormState {
    const p = sellable.find((x) => x.kind === 'fuel') ?? sellable[0]
    const price = p ? String(p.sell_price || '') : ''
    return { date: todayISO(), productId: p?.id ?? '', dispenserId: '', liters: '', price, cash: '', card: '', debt: '', manualPay: false, customerId: null, customerName: '', phone: '', car: '', note: '', allowNeg: false, ...over }
  }

  // ?new=1 (басты беттен немесе колонкалар бетінен)
  useEffect(() => {
    if (params.get('new') && ref.data && !form) {
      const pid = params.get('product') ?? undefined
      const p = products.find((x) => x.id === pid)
      setForm(blank({
        ...(pid ? { productId: pid, price: String(p?.sell_price || '') } : {}),
        ...(params.get('dispenser') ? { dispenserId: params.get('dispenser')! } : {}),
        ...(params.get('liters') ? { liters: params.get('liters')! } : {}),
        ...(params.get('date') ? { date: params.get('date')! } : {}),
      }))
      router.replace('/sales')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, ref.data])

  function openEdit(s: SaleRow) {
    const by = (m: PayMethod) => s.sale_payments.filter((p) => p.method === m).reduce((a, p) => a + p.amount, 0)
    setForm({
      id: s.id, date: s.sale_date.slice(0, 10), productId: s.product_id, dispenserId: s.dispenser_id ?? '', liters: String(s.liters), price: String(s.price),
      cash: by('cash') ? String(by('cash')) : '', card: by('card') ? String(by('card')) : '', debt: by('debt') ? String(by('debt')) : '', manualPay: true,
      customerId: s.customer_id, customerName: s.customer_name ?? '', phone: '', car: '', note: s.note ?? '', allowNeg: false,
    })
  }

  const filtered = useMemo(() => (sales.data ?? []).filter((s) =>
    (!productF || s.product_id === productF) && (!payF || s.sale_payments.some((p) => p.method === payF))), [sales.data, productF, payF])
  const totals = filtered.reduce((a, s) => ({ l: a.l + s.liters, t: a.t + s.total }), { l: 0, t: 0 })

  if (ref.loading && !ref.data) return <Loading />
  if (ref.error || !ref.data) return <ErrorBox error={ref.error ?? 'Қате'} retry={ref.reload} />

  return (
    <>
      <PageHeader title="Ауысым" subtitle="Ауысым ауысқанда үш колонканың цифрын енгізіңіз: ақша Kaspi, қолма-қол және қарыз болып есептеледі">
        <button className="btn-ghost" onClick={() => setForm(blank())}>+ Жаңа сатылым (бір сатылым, май)</button>
      </PageHeader>

      <div className="mb-6"><DayReport /></div>

      <button className="btn-ghost mb-3" onClick={() => setShowList(!showList)}>{showList ? 'Сатылымдар тізімін жасыру' : 'Сатылымдар тізімін көрсету'}</button>
      {showList && <Card title="Жеке сатылымдар тізімі">
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Басталу күні"><DateInput className="inp" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Аяқталу күні"><DateInput className="inp" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Field label="Өнім">
            <select className="inp" value={productF} onChange={(e) => setProductF(e.target.value)}>
              <option value="">Барлығы</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Төлем түрі">
            <select className="inp" value={payF} onChange={(e) => setPayF(e.target.value)}>
              <option value="">Барлығы</option>{(Object.keys(PAY_LABEL) as PayMethod[]).map((m) => <option key={m} value={m}>{PAY_LABEL[m]}</option>)}
            </select>
          </Field>
        </div>

        {sales.loading && !sales.data ? <Loading /> : sales.error ? <ErrorBox error={sales.error} retry={sales.reload} /> : filtered.length === 0 ? <Empty text="Бұл кезеңде сатылым жоқ. «Жаңа сатылым» батырмасын басыңыз." /> : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Күні</th><th>Өнім</th><th>Колонка</th><th className="num">Литр</th><th className="num">Бағасы</th><th className="num">Сомасы</th><th>Төлем</th><th>Сатып алушы</th><th /></tr></thead>
              <tbody>
                {filtered.map((s) => (
                  <tr key={s.id}>
                    <td className="whitespace-nowrap">{fmtDate(s.sale_date)}</td>
                    <td className="font-medium">{s.products?.name}</td>
                    <td>{s.dispensers ? s.dispensers.number : '—'}</td>
                    <td className="num">{fmtLiters(s.liters)}</td>
                    <td className="num">{fmtMoney(s.price)}</td>
                    <td className="num font-semibold">{fmtMoney(s.total)}</td>
                    <td><div className="flex flex-wrap gap-1">{s.sale_payments.map((p, i) => <Chip key={i} tone={p.method === 'debt' ? 'red' : p.method === 'card' ? 'orange' : 'green'}>{PAY_LABEL[p.method]}: {fmtMoney(p.amount)}</Chip>)}</div></td>
                    <td>{s.customer_name ?? ''}{s.note ? <div className="text-xs text-slate-400">{s.note}</div> : null}</td>
                    <td className="whitespace-nowrap text-right">
                      <button className="btn-ghost btn-sm" onClick={() => exportReceipt(`Чек_${s.sale_date}`, 'Сатылым чегі', [['Күні', fmtDate(s.sale_date)], ['Өнім', s.products?.name ?? ''], ['Литр', fmtLiters(s.liters)], ['Бағасы', fmtMoney(s.price)], ...s.sale_payments.map((p): [string, string] => [PAY_LABEL[p.method], fmtMoney(p.amount)])], ['Жалпы сома', fmtMoney(s.total)])}>Чек</button>{' '}
                      <button className="btn-ghost btn-sm" onClick={() => openEdit(s)} aria-label="Өзгерту"><Icon name="edit" className="h-4 w-4" /></button>{' '}
                      <button className="btn-ghost btn-sm text-loss" onClick={() => setDel(s)} aria-label="Жою"><Icon name="trash" className="h-4 w-4" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr className="font-bold"><td colSpan={3} className="px-3 py-3">Барлығы: {filtered.length} сатылым</td><td className="num px-3">{fmtLiters(totals.l)}</td><td /><td className="num px-3">{fmtMoney(totals.t)}</td><td colSpan={3} /></tr></tfoot>
            </table>
          </div>
        )}
      </Card>}

      {form && (
        <SaleForm key={form.id ?? 'new'} form={form} setForm={setForm} products={sellable} dispensers={ref.data.dispensers} inv={ref.data.inv}
          customers={ref.data.customers} originalSale={form.id ? sales.data?.find((s) => s.id === form.id) : undefined} busy={busy}
          onClose={() => setForm(null)}
          onSave={async (f) => {
            const payments = ([['cash', f.cash], ['card', f.card], ['debt', f.debt]] as const)
              .map(([method, v]) => ({ method, amount: round2(num(v)) })).filter((p) => p.amount > 0)
            const args = {
              p_date: f.date, p_product: f.productId, p_dispenser: f.dispenserId || null, p_liters: num(f.liters), p_price: num(f.price),
              p_payments: payments, p_customer_id: f.customerId, p_customer_name: f.customerName || null,
              p_customer_phone: f.phone || null, p_car: f.car || null, p_note: f.note || null, p_allow_negative: f.allowNeg,
            }
            const r = await run(() => f.id ? rpc('update_sale', { p_id: f.id, ...args }) : rpc('create_sale', args), f.id ? 'Сатылым өзгертілді' : 'Сатылым сақталды')
            if (r !== undefined) { setForm(null); sales.reload(); ref.reload() }
          }} />
      )}

      <Confirm open={!!del} busy={busy} title="Сатылымды жою" onNo={() => setDel(null)}
        text={del && <>«{del.products?.name}» — {fmtLiters(del.liters)}, {fmtMoney(del.total)} ({fmtDate(del.sale_date)}) сатылымы жойылады. Қойма, касса және қарыз есебі автоматты қайта есептеледі.</>}
        onYes={async () => { if (!del) return; const r = await run(() => rpc('delete_sale', { p_id: del.id }), 'Сатылым жойылды'); if (r !== undefined) { setDel(null); sales.reload(); ref.reload() } }} />
    </>
  )
}

function SaleForm({ form, setForm, products, dispensers, inv, customers, originalSale, busy, onClose, onSave }: {
  form: FormState; setForm: (f: FormState) => void; products: Product[]; dispensers: Dispenser[]; inv: Inventory[]; customers: DebtRow[]
  originalSale?: SaleRow; busy: boolean; onClose: () => void; onSave: (f: FormState) => void
}) {
  const product = products.find((p) => p.id === form.productId)
  const isFuel = product?.kind === 'fuel'
  const total = calcTotal(num(form.liters), num(form.price))
  const patch = (o: Partial<FormState>) => setForm({ ...form, ...o })

  // Төлем «авто» режимінде барлық сома қолма-қол
  const withAuto = (o: Partial<FormState>): FormState => {
    const next = { ...form, ...o }
    if (!next.manualPay) {
      const t = calcTotal(num(next.liters), num(next.price))
      return { ...next, cash: t > 0 ? String(t) : '', card: '', debt: '' }
    }
    return next
  }

  const paid = round2(num(form.cash) + num(form.card) + num(form.debt))
  const check = checkPayments(total, [{ method: 'cash', amount: num(form.cash) }, { method: 'card', amount: num(form.card) }, { method: 'debt', amount: num(form.debt) }])
  const rest = round2(total - paid)
  const fill = (key: 'cash' | 'card' | 'debt') => {
    const others = round2(num(form.cash) + num(form.card) + num(form.debt) - num(form[key]))
    const v = round2(total - others)
    setForm({ ...form, manualPay: true, [key]: v > 0 ? String(v) : '' })
  }
  const all = (key: 'cash' | 'card' | 'debt') => setForm({ ...form, manualPay: true, cash: '', card: '', debt: '', [key]: total > 0 ? String(total) : '' })

  const stockRow = inv.find((i) => i.product_id === form.productId)
  const currentStock = (stockRow?.balance ?? 0) + (originalSale && originalSale.product_id === form.productId ? originalSale.liters : 0)
  const over = isFuel !== undefined && num(form.liters) > currentStock
  const afterStock = currentStock - num(form.liters)
  const lowAfter = product && product.min_stock > 0 && afterStock <= product.min_stock && !over

  const prodDisp = dispensers.filter((d) => d.product_id === form.productId && d.is_active)
  const needsCustomer = num(form.debt) > 0
  const matches = useMemo(() => (form.customerId || form.customerName.trim().length < 1 ? [] : searchCustomers(customers, form.customerName).slice(0, 6)), [customers, form.customerName, form.customerId])

  const canSave = !!form.productId && num(form.liters) > 0 && num(form.price) >= 0 && check.ok && (!needsCustomer || form.customerId || form.customerName.trim()) && (!over || form.allowNeg)

  return (
    <Modal open title={form.id ? 'Сатылымды өзгерту' : 'Жаңа сатылым'} onClose={onClose} wide>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (canSave) onSave(form) }}>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Сатылған күні"><DateInput required className="inp" value={form.date} onChange={(e) => patch({ date: e.target.value })} /></Field>
          <Field label="Жанармай / өнім түрі">
            <select className="inp" value={form.productId} onChange={(e) => {
              const p = products.find((x) => x.id === e.target.value)
              setForm(withAuto({ productId: e.target.value, dispenserId: '', price: String(p?.sell_price || '') }))
            }}>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          {isFuel ? (
            <Field label="Колонка нөмірі">
              <select className="inp" value={form.dispenserId || prodDisp[0]?.id || ''} onChange={(e) => patch({ dispenserId: e.target.value })}>
                {prodDisp.map((d) => <option key={d.id} value={d.id}>{d.number} — {d.name}</option>)}
              </select>
            </Field>
          ) : <Field label="Колонка"><input className="inp" disabled value="Автомай — колонкасыз" /></Field>}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Сатылған литр саны"><input inputMode="decimal" className="inp" placeholder="0" value={form.liters} onChange={(e) => setForm(withAuto({ liters: e.target.value }))} required /></Field>
          <Field label="Бір литрдің бағасы, ₸"><input inputMode="decimal" className="inp" placeholder="0" value={form.price} onChange={(e) => setForm(withAuto({ price: e.target.value }))} required /></Field>
          <Field label="Жалпы сома"><div className="inp flex items-center bg-accent-soft font-bold text-accent-dark">{fmtMoney(total)}</div></Field>
        </div>
        <p className="-mt-2 text-xs text-slate-500">Сома = литр саны × бір литр бағасы. Мысалы: 100 л × 250 ₸ = 25 000 ₸</p>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold text-navy-800">Төлем түрі <span className="font-normal text-slate-500">(бірнешеуін араластыруға болады)</span></span>
            <span className="flex gap-1">
              <button type="button" className="btn-ghost btn-sm" onClick={() => all('cash')}>Бәрі қолма-қол</button>
              <button type="button" className="btn-ghost btn-sm" onClick={() => all('card')}>Бәрі Kaspi</button>
              <button type="button" className="btn-ghost btn-sm" onClick={() => all('debt')}>Бәрі қарыз</button>
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {(['cash', 'card', 'debt'] as const).map((k) => (
              <div key={k}>
                <label htmlFor={`pay-${k}`} className="lbl">{PAY_LABEL[k]}, ₸</label>
                <div className="flex gap-1">
                  <input id={`pay-${k}`} inputMode="decimal" className="inp" placeholder="0" value={form[k]} onChange={(e) => patch({ [k]: e.target.value, manualPay: true })} />
                  <button type="button" title="Қалғанын осыған қою" className="btn-ghost btn-sm" onClick={() => fill(k)}>+</button>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-5 text-sm">
            <span>Төленді: <b>{fmtMoney(paid)}</b></span>
            <span className={rest === 0 ? 'text-profit' : 'text-loss'}>{rest === 0 ? '✓ Сома сәйкес' : rest > 0 ? `Төленбеген: ${fmtMoney(rest)}` : `Артық: ${fmtMoney(-rest)}`}</span>
          </div>
        </div>

        {(needsCustomer || form.customerName || form.customerId) && (
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="relative sm:col-span-3">
                <Field label={needsCustomer ? 'Сатып алушының аты-жөні (қарыз үшін міндетті)' : 'Сатып алушының аты (міндетті емес)'}>
                  <input className="inp" value={form.customerName} onChange={(e) => patch({ customerName: e.target.value, customerId: null })} placeholder="Мысалы: Нұрлан Серікұлы" />
                </Field>
                {form.customerId && (customers.find((c) => c.id === form.customerId)?.balance ?? 0) < 0 && <div className="mt-1 rounded bg-profit-soft p-2 text-xs font-semibold text-profit">Бұл клиентте артық ақша бар: {fmtMoney(-(customers.find((c) => c.id === form.customerId)?.balance ?? 0))}. Қарызға жазсаңыз, ол осыдан автоматты есептеледі.</div>}
                {form.customerId && <div className="mt-1 text-xs font-semibold text-profit">✓ Бар клиент таңдалды — қарыз сол карточкаға қосылады <button type="button" className="ml-2 text-slate-500 underline" onClick={() => patch({ customerId: null })}>өзгерту</button></div>}
                {matches.length > 0 && (
                  <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-panel">
                    {matches.map((c) => (
                      <li key={c.id}><button type="button" className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => patch({ customerId: c.id, customerName: c.full_name })}>
                        <span>{c.full_name} <span className="text-xs text-slate-400">{c.phone ?? ''} {c.car_number ?? ''}</span></span>
                        <span className={c.balance > 0 ? 'text-loss' : c.balance < 0 ? 'text-profit' : 'text-slate-400'}>{c.balance < 0 ? `артық ${fmtMoney(-c.balance)}` : fmtMoney(c.balance)}</span>
                      </button></li>
                    ))}
                  </ul>
                )}
              </div>
              {!form.customerId && (
                <>
                  <Field label="Телефон (міндетті емес)"><input className="inp" value={form.phone} onChange={(e) => patch({ phone: e.target.value })} placeholder="+7 7__ ___ __ __" /></Field>
                  <Field label="Көлік нөмірі (міндетті емес)"><input className="inp" value={form.car} onChange={(e) => patch({ car: e.target.value })} placeholder="123 ABC 02" /></Field>
                </>
              )}
            </div>
          </div>
        )}
        {!needsCustomer && !form.customerName && !form.customerId && (
          <button type="button" className="text-sm font-semibold text-accent" onClick={() => patch({ customerName: ' ' })}>+ Сатып алушының атын жазу</button>
        )}

        <Field label="Қосымша түсініктеме"><textarea className="inp" rows={2} value={form.note} onChange={(e) => patch({ note: e.target.value })} /></Field>

        {product && form.liters && (
          <div className="space-y-2">
            {over ? (
              <Alert tone="error">
                Қоймада тек {fmtLiters(currentStock)} бар, ал сатылым {fmtLiters(num(form.liters))}. Алдымен келген жанармайды «Жанармай сатып алу» бетінде тіркеңіз.
                <label className="mt-1 flex items-center gap-2 font-semibold"><input type="checkbox" checked={form.allowNeg} onChange={(e) => patch({ allowNeg: e.target.checked })} /> Бәрібір сақтау (қалдық теріс болады)</label>
              </Alert>
            ) : lowAfter ? <Alert tone="warn">Сатылымнан кейін қалдық азаяды: {fmtLiters(afterStock)}</Alert> : null}
            {product.cost_price <= 0 && <Alert tone="info">«{product.name}» өзіндік құны 0 ₸. Пайда дұрыс есептелуі үшін бастапқы қалдық құнын немесе жанармай сатып алуды енгізіңіз.</Alert>}
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" className="btn-ghost" onClick={onClose}>Бас тарту</button>
          <button className="btn-primary" disabled={!canSave || busy}>{busy ? 'Сақталуда…' : form.id ? 'Өзгерісті сақтау' : 'Сақтау'}</button>
        </div>
      </form>
    </Modal>
  )
}
