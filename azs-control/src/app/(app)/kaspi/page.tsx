'use client'
import { useRef, useState } from 'react'
import { PageHeader, Card, Stat, Loading, ErrorBox, Alert, Confirm } from '@/components/ui'
import { useAction, useData } from '@/lib/hooks'
import { rpc } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import { fmtDate, fmtMoney, todayISO } from '@/lib/format'
import { readSheet, toRows, type ParsedSheet } from '@/lib/kaspi'

type Pay = { id: string; paid_at: string; amount: number; ref: string | null; note: string | null }
const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const hhmm = (s: string) => s.replace('T', ' ').slice(11, 16)

export default function KaspiPage() {
  const { busy, run } = useAction()
  const [date, setDate] = useState(todayISO())
  const [sheet, setSheet] = useState<(ParsedSheet & { name: string }) | null>(null)
  const [delAsk, setDelAsk] = useState(false)
  const [fileErr, setFileErr] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const { data, error, loading, reload } = useData(async () => {
    const [p, s, d] = await Promise.all([
      sb().from('kaspi_payments').select('id, paid_at, amount, ref, note').eq('pay_date', date).order('paid_at', { ascending: true }),
      sb().from('sales').select('sale_payments(method, amount)').eq('sale_date', date),
      sb().from('debt_payments').select('amount, method').eq('paid_at', date).eq('method', 'card'),
    ])
    if (p.error) throw new Error(p.error.message)
    if (s.error) throw new Error(s.error.message)
    const pays = ((p.data ?? []) as any[]).map((r) => ({ ...r, amount: Number(r.amount) })) as Pay[]
    let appSales = 0
    for (const x of (s.data ?? []) as any[]) for (const m of x.sale_payments ?? []) if (m.method === 'card') appSales += Number(m.amount)
    const appRepay = ((d.data ?? []) as any[]).reduce((a, r) => a + Number(r.amount), 0)
    return { pays, appSales, appRepay }
  }, [date])

  const total = data ? data.pays.reduce((a, r) => a + r.amount, 0) : 0
  const app = data ? data.appSales + data.appRepay : 0
  const diff = Math.round((total - app) * 100) / 100
  const prepared = sheet ? toRows(sheet.rows, sheet.col) : null
  const colSel = (k: keyof ParsedSheet['col'], label: string, optional = false) => (
    <label className="block text-sm"><span className="lbl">{label}</span>
      <select className="inp" value={sheet!.col[k]} onChange={(e) => setSheet({ ...sheet!, col: { ...sheet!.col, [k]: Number(e.target.value) } })}>
        {optional && <option value={-1}>— жоқ —</option>}
        {!optional && sheet!.col[k] < 0 && <option value={-1}>— таңдаңыз —</option>}
        {sheet!.head.map((h, i) => <option key={i} value={i}>{h || `Баған ${i + 1}`}</option>)}
      </select>
    </label>
  )

  return (
    <>
      <PageHeader title="Kaspi QR төлемдері" subtitle="Kaspi Бизнес есебін жүктеп, күн бойынша QR арқылы түскен ақшаны көріңіз және ауысымдармен салыстырыңыз" />
      <Card title="1. Kaspi есебін жүктеу (Excel / CSV)">
        <p className="mb-3 text-sm text-slate-600">Kaspi Бизнестен төлемдер тарихын Excel немесе CSV етіп жүктеп алыңыз да, осында таңдаңыз. Бірдей төлем екінші рет жазылмайды, сондықтан бір күнді қайта жүктеуге болады.</p>
        <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv,.txt" aria-label="Kaspi есеп файлы" className="inp max-w-md" onChange={async (e) => {
          setFileErr(''); const f = e.target.files?.[0]; if (!f) return
          try { const sh = await readSheet(f); if (sh.rows.length === 0) throw new Error('Файлда төлем жолдары табылмады'); setSheet({ ...sh, name: f.name }) }
          catch (er) { setSheet(null); setFileErr((er as Error).message || 'Файлды оқу мүмкін болмады') }
        }} />
        {fileErr && <div className="mt-3"><Alert tone="error">{fileErr}</Alert></div>}
        {sheet && prepared && (
          <div className="mt-4 rounded-xl bg-slate-50 p-4">
            <div className="mb-2 text-sm"><b>{sheet.name}</b>: {sheet.rows.length} жол оқылды. Бағандар дұрыс па, тексеріңіз.</div>
            <div className="grid gap-3 sm:grid-cols-3">
              {colSel('date', 'Күні мен уақыты')}{colSel('amount', 'Сомасы')}{colSel('status', 'Күйі (бар болса)', true)}
              {colSel('ref', 'Төлем нөмірі (бар болса)', true)}{colSel('note', 'Сипаттама (міндетті емес)', true)}
            </div>
            <div className="mt-3 text-sm">Жүктелетін: <b>{prepared.rows.length}</b> төлем, жиыны <b className="tabular-nums">{fmtMoney(prepared.rows.reduce((a, r) => a + r.amount, 0))}</b>{prepared.skipped > 0 && <> · өткізіліп кеткен жол: {prepared.skipped} (бос, қайтарылған немесе оқылмаған)</>}</div>
            {prepared.rows.length === 0 && <div className="mt-2"><Alert tone="warn">Төлем табылмады. Күн мен сома бағандарын дұрыс таңдаңыз.</Alert></div>}
            <div className="mt-3 flex gap-2">
              <button className="btn-primary" disabled={busy || prepared.rows.length === 0} onClick={async () => {
                const r = await run(() => rpc<{ added: number; skipped: number }>('import_kaspi', { p_rows: prepared.rows }), 'Жүктелді')
                if (r) { setSheet(null); if (fileRef.current) fileRef.current.value = ''; const first = prepared.rows[0].paid_at.slice(0, 10); setDate(first); reload() }
              }}>Жүктеу</button>
              <button className="btn-ghost" onClick={() => { setSheet(null); if (fileRef.current) fileRef.current.value = '' }}>Бас тарту</button>
            </div>
          </div>
        )}
      </Card>

      <div className="mt-4">
        <Card title={`2. ${fmtDate(date)} күнгі Kaspi QR төлемдері`} right={
          <span className="flex items-center gap-2">
            <button className="btn-ghost btn-sm" aria-label="Алдыңғы күн" onClick={() => setDate(addDays(date, -1))}>←</button>
            <input type="date" className="inp w-auto" aria-label="Күн" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            <button className="btn-ghost btn-sm" aria-label="Келесі күн" onClick={() => setDate(addDays(date, 1))}>→</button>
          </span>}>
          {loading && !data ? <Loading /> : error ? <ErrorBox error={error} retry={reload} /> : data && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat label="Kaspi QR бойынша түскен" value={fmtMoney(total)} tone="profit" hint={`${data.pays.length} төлем`} />
                <Stat label="Қолданбада (ауысымдардағы Kaspi)" value={fmtMoney(app)} hint={`сатылым ${fmtMoney(data.appSales)} + қарыз қайтарымы ${fmtMoney(data.appRepay)}`} />
                <Stat label="Айырма" value={data.pays.length === 0 ? '—' : diff === 0 ? 'дәл келеді' : diff > 0 ? `+${fmtMoney(diff)}` : fmtMoney(diff)} tone={data.pays.length === 0 || diff === 0 ? 'default' : 'loss'} hint={data.pays.length === 0 ? 'бұл күнге Kaspi есебі жүктелмеген' : diff > 0 ? 'Kaspi-де артық: ауысымда Kaspi аз жазылған болуы мүмкін' : diff < 0 ? 'Kaspi-де аз: ауысымда Kaspi артық жазылған болуы мүмкін' : undefined} />
              </div>
              {data.pays.length > 0 && (
                <>
                  <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {data.pays.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                        <span><b className="tabular-nums">{hhmm(r.paid_at)}</b> <span className="text-slate-500">{r.ref ? `№${r.ref}` : ''} {r.note ?? ''}</span></span>
                        <b className="tabular-nums">{fmtMoney(r.amount)}</b>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3"><button className="btn-ghost btn-sm text-loss" onClick={() => setDelAsk(true)}>Осы күннің Kaspi жазбаларын өшіру</button></div>
                </>
              )}
              <p className="mt-3 text-xs text-slate-500">Бұл төлемдер кассаға қосылмайды: ауысымда жазған Kaspi сомаңыз есепте бұрыннан бар. Бұл бет тек салыстыру үшін. Ауысым түнде ауысса, бір ауысымның төлемдері екі күнге бөлінуі мүмкін.</p>
            </>
          )}
        </Card>
      </div>
      <Confirm open={delAsk} title="Kaspi жазбаларын өшіру" text={`${fmtDate(date)} күнгі Kaspi QR жазбалары өшеді. Ауысым деректері өзгермейді.`} busy={busy} onNo={() => setDelAsk(false)} onYes={async () => { const r = await run(() => rpc('delete_kaspi_day', { p_date: date }), 'Өшірілді'); setDelAsk(false); if (r !== undefined) reload() }} />
    </>
  )
}
