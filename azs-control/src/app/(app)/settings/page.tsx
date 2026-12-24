'use client'
import { useEffect, useState } from 'react'
import { PageHeader, Card, Field, Alert, Loading, ErrorBox, Empty, Chip } from '@/components/ui'
import Icon from '@/components/Icon'
import { useAction, useData, useToast } from '@/lib/hooks'
import { getProducts, rpc } from '@/lib/api'
import { sb } from '@/lib/supabase/client'
import { downloadJson, exportExcel } from '@/lib/export'
import { fmtDate, fmtMoney, todayISO } from '@/lib/format'
import { ACTION_LABEL, KIND_LABEL, TABLE_LABEL } from '@/lib/labels'
import type { Section } from '@/lib/reports'
import { mode } from '@/lib/mode'
import { getSettings, setSetting, type AppSettings } from '@/lib/settings'

const num = (s: string) => (s.trim() === '' ? NaN : Number(s.replace(',', '.')))

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Баптаулар" subtitle="Бағалар, қауіпсіздік, резервтік көшірме және өзгерістер тарихы" />
      <div className="space-y-4">
        <Prices />
        <Extra />
        {mode.lock && !mode.offline && <Users />}
        <Password />
        {mode.biometric && <Biometric />}
        <Backup />
        <Audit />
      </div>
    </>
  )
}

function Extra() {
  const { data, loading, reload } = useData(getSettings)
  const { busy, run } = useAction()
  const [e, setE] = useState<Partial<Record<keyof AppSettings, string>>>({})
  if (loading && !data) return <Loading />
  const cur = data!
  const val = (k: keyof AppSettings) => e[k] ?? String(cur[k])
  const row = (k: keyof AppSettings, label: string, hint: string) => (
    <Field label={label} hint={hint}><input inputMode="decimal" className="inp" value={val(k)} onChange={(ev) => setE({ ...e, [k]: ev.target.value })} /></Field>
  )
  return (
    <Card title="Қосымша баптаулар">
      <div className="grid max-w-3xl gap-4 sm:grid-cols-3">
        {row('overdue_days', 'Қарыз мерзімі, күн', 'Осыдан асса, қарыз «кешіккен» болады')}
        {row('monthly_goal', 'Айлық таза пайда мақсаты, ₸', '0 = мақсат жоқ')}
        {(mode.offline || mode.lock) && row('lock_minutes', 'Автоматты құлыптау, минут', '0 = өшірулі. Қолданба қозғалмаса, құпиясөз сұралады')}
      </div>
      <div className="mt-3"><button className="btn-primary" disabled={busy || Object.keys(e).length === 0} onClick={() => run(async () => {
        for (const [k, v] of Object.entries(e)) { const n = Number(String(v).replace(',', '.')); if (!Number.isFinite(n) || n < 0) throw new Error('Сан дұрыс емес'); await setSetting(k as keyof AppSettings, n) }
        setE({}); reload(); return true
      }, 'Сақталды')}>Сақтау</button></div>
    </Card>
  )
}

function Prices() {
  const { data, error, loading, reload } = useData(getProducts)
  const [edits, setEdits] = useState<Record<string, { sell?: string; min?: string }>>({})
  const { busy, run } = useAction()
  if (loading && !data) return <Card title="Бағалар"><Loading /></Card>
  if (error || !data) return <ErrorBox error={error ?? 'Қате'} retry={reload} />

  return (
    <Card title="Сату бағасы және қалдық шегі">
      <p className="mb-3 text-sm text-slate-500">Бағаны өзгерткенде жаңа сатылымдарға жаңа баға қолданылады. Бұрынғы сатылымдар өзгермейді.</p>
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead><tr><th>Өнім</th><th>Түрі</th><th className="num">Соңғы сатып алу</th><th className="num">Өзіндік құн</th><th>Сату бағасы, ₸/л</th><th>Ескерту шегі, л</th><th /></tr></thead>
          <tbody>
            {data.map((p) => {
              const e = edits[p.id] ?? {}
              const sell = e.sell ?? String(p.sell_price)
              const min = e.min ?? String(p.min_stock)
              const dirty = e.sell !== undefined || e.min !== undefined
              const ok = !isNaN(num(sell)) && num(sell) >= 0 && !isNaN(num(min)) && num(min) >= 0
              return (
                <tr key={p.id}>
                  <td className="font-medium">{p.name}</td><td><Chip tone="gray">{KIND_LABEL[p.kind]}</Chip></td>
                  <td className="num">{fmtMoney(p.purchase_price)}</td><td className="num">{fmtMoney(p.cost_price)}</td>
                  <td><input inputMode="decimal" className="inp !w-32" value={sell} onChange={(ev) => setEdits({ ...edits, [p.id]: { ...e, sell: ev.target.value } })} /></td>
                  <td><input inputMode="decimal" className="inp !w-28" value={min} onChange={(ev) => setEdits({ ...edits, [p.id]: { ...e, min: ev.target.value } })} /></td>
                  <td className="text-right"><button className="btn-primary btn-sm" disabled={!dirty || !ok || busy} onClick={async () => {
                    const r = await run(async () => {
                      const { error: er } = await sb().from('products').update({ sell_price: num(sell), min_stock: num(min) }).eq('id', p.id)
                      if (er) throw new Error(er.message)
                      return true
                    }, `${p.name}: сақталды`)
                    if (r) { const n = { ...edits }; delete n[p.id]; setEdits(n); reload() }
                  }}>Сақтау</button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

function Biometric() {
  const b = mode.biometric!
  const [sup, setSup] = useState<boolean | null>(null)
  const [on, setOn] = useState(b.enabled())
  const { busy, run } = useAction()
  useEffect(() => { void b.supported().then(setSup) }, [b])
  return (
    <Card title="Face ID / саусақ ізімен кіру">
      {sup === false ? <p className="text-sm text-slate-600">Бұл құрылғыда немесе бұл ашу тәсілінде қолжетімсіз. Орнатылған қолданба (https сілтеме) арқылы ашқанда ғана жұмыс істейді.</p> : (
        <>
          <p className="mb-3 text-sm text-slate-600">Қосылса, кіру кезінде құпиясөздің орнына Face ID немесе саусақ ізі қолданылады. Құпиясөз бұрынғыша қалады. Бұл тек осы құрылғыда жұмыс істейді.</p>
          {on ? <button className="btn-ghost" onClick={() => { b.disable(); setOn(false) }}>Биометрияны өшіру</button>
            : <button className="btn-primary" disabled={busy || sup === null} onClick={() => run(async () => { await b.enable(); setOn(true); return true }, 'Биометрия қосылды')}>Биометрияны қосу</button>}
        </>
      )}
    </Card>
  )
}

type UserRow = { id: string; login: string; name: string; role: 'owner' | 'staff' | 'pending'; created_at: string }
function Users() {
  const { busy, run } = useAction()
  const { data, reload } = useData(async () => (await rpc('list_users', {})) as UserRow[])
  if (!data) return null
  const act = (fn: () => Promise<unknown>, msg: string) => run(async () => { await fn(); reload(); return true }, msg)
  return (
    <Card title="Қолданушылар">
      <p className="mb-3 text-sm text-slate-600">Қолданба экранынан кез келген адам тіркеле алады, бірақ сіз растамайынша деректі көре алмайды. Расталған қызметкер күнделікті жұмысты жасайды, бірақ қолданушыларды басқара алмайды және көшірмеден қалпына келтіре алмайды.</p>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {data.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
            <span><b>{u.name || u.login}</b> <span className="text-slate-500">· {u.login}</span> <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-semibold ${u.role === 'pending' ? 'bg-orange-100 text-orange-700' : 'bg-slate-100 text-slate-600'}`}>{u.role === 'owner' ? 'иесі' : u.role === 'staff' ? 'қызметкер' : 'растауды күтуде'}</span></span>
            {u.role !== 'owner' && (
              <span className="flex gap-2">
                {u.role === 'pending' ? <button className="btn-primary btn-sm" disabled={busy} onClick={() => act(() => rpc('set_user_role', { p_id: u.id, p_role: 'staff' }), 'Расталды')}>Растау</button>
                  : <button className="btn-ghost btn-sm" disabled={busy} onClick={() => act(() => rpc('set_user_role', { p_id: u.id, p_role: 'pending' }), 'Рұқсат тоқтатылды')}>Рұқсатты тоқтату</button>}
                <button className="btn-ghost btn-sm text-loss" disabled={busy} onClick={() => { if (window.confirm(`${u.name || u.login} аккаунтын жою керек пе?`)) void act(() => rpc('delete_user', { p_id: u.id }), 'Жойылды') }}>Жою</button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Password() {
  const [cur, setCur] = useState('')
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const { busy, run } = useAction()
  const mismatch = b !== '' && a !== b
  const short = a !== '' && a.length < 8
  return (
    <Card title="Құпиясөзді өзгерту">
      <form className="grid max-w-xl gap-3" onSubmit={async (e) => {
        e.preventDefault()
        const r = await run(async () => {
          const { data: u } = await sb().auth.getUser()
          if (!u.user?.email) throw new Error('Сессия аяқталды. Қайта кіріңіз')
          const chk = await sb().auth.signInWithPassword({ email: u.user.email, password: cur })
          if (chk.error) throw new Error('Қазіргі құпиясөз қате')
          const { error } = await sb().auth.updateUser({ password: a })
          if (error) throw new Error(error.message)
          return true
        }, 'Құпиясөз өзгертілді')
        if (r) { setCur(''); setA(''); setB('') }
      }}>
        <Field label="Қазіргі құпиясөз"><input type="password" className="inp" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} required /></Field>
        <Field label="Жаңа құпиясөз (кемінде 8 таңба)"><input type="password" className="inp" autoComplete="new-password" value={a} onChange={(e) => setA(e.target.value)} required /></Field>
        <Field label="Жаңа құпиясөзді қайталаңыз"><input type="password" className="inp" autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} required /></Field>
        {short && <Alert tone="error">Құпиясөз кемінде 8 таңбадан тұруы керек</Alert>}
        {mismatch && <Alert tone="error">Құпиясөздер сәйкес емес</Alert>}
        <div><button className="btn-primary" disabled={busy || !cur || short || mismatch || !a || !b}>Құпиясөзді өзгерту</button></div>
      </form>
    </Card>
  )
}

function Snapshots() {
  const { busy, run } = useAction()
  const [days, setDays] = useState<string[]>([])
  const [persisted, setPersisted] = useState<boolean | null>(null)
  useEffect(() => { void mode.snapshots!.list().then(setDays); void mode.snapshots!.persisted().then(setPersisted) }, [])
  return (
    <div className="mt-4 border-t border-slate-200 pt-4">
      <h3 className="mb-1 text-sm font-bold text-navy-800">Автоматты ішкі көшірме (соңғы 7 күн)</h3>
      <p className="mb-2 text-sm text-slate-600">Қолданба күніне бір рет осы құрылғыда көшірме жасайды. Деректер қателесіп бұзылса, осы жерден қайтаруға болады. Сақтау қорғанысы: <b>{persisted === null ? '…' : persisted ? 'қосулы' : 'қосылмаған (браузер деректерді тазалауы мүмкін)'}</b>.</p>
      {days.length === 0 ? <p className="text-sm text-slate-500">Әзірге көшірме жоқ (бірінші сатылымнан кейін пайда болады).</p> : (
        <div className="flex flex-wrap gap-2">
          {days.map((d) => (
            <button key={d} className="btn-ghost btn-sm" disabled={busy} onClick={() => { if (!window.confirm(`Қазіргі деректер ${d} күнгі көшірмемен ауыстырылады. Жалғастырамыз ба?`)) return; run(async () => { await mode.snapshots!.restore(d); window.location.reload(); return true }, 'Қалпына келтірілді') }}>{d}</button>
          ))}
        </div>
      )}
    </div>
  )
}

function Backup() {
  const { busy, run } = useAction()
  const toast = useToast()
  const get = () => rpc<Record<string, any>>('export_backup')
  return (
    <Card title="Резервтік көшірме">
      <p className="mb-3 text-sm text-slate-600">Барлық деректерді (сатылым, қойма, қарыз, шығын, тарих) файлға жүктеп алыңыз. Файлды қауіпсіз жерде сақтаңыз — онда құпия қаржылық ақпарат бар.
        {mode.offline ? 'Деректер осы құрылғының браузерінде сақталады: браузер деректерін тазаласаңыз, олар жойылады, сондықтан көшірмені жиі сақтап тұрыңыз.' : 'Сонымен қатар Supabase өз тарапынан деректер базасының автоматты көшірмесін жасайды (Supabase Dashboard → Database → Backups).'}</p>
      <div className="flex flex-wrap gap-2">
        <button className="btn-dark" disabled={busy} onClick={() => run(async () => { const d = await get(); const n = `azs-control-көшірме-${todayISO()}.json`; if (mode.saveFile) await mode.saveFile(n, d); else downloadJson(n, d) }, 'Көшірме сақталды')}><Icon name="download" className="h-4 w-4" /> JSON көшірме</button>
        <button className="btn-ghost" disabled={busy} onClick={() => run(async () => {
          const b = await get()
          const sections: Section[] = Object.entries(b).filter(([, v]) => Array.isArray(v) && (v as any[]).length).map(([k, v]) => {
            const rows = v as Record<string, unknown>[]
            const head = Object.keys(rows[0])
            return { title: k, head, rows: rows.map((r) => head.map((h) => { const x = r[h]; return x == null ? '' : typeof x === 'object' ? JSON.stringify(x) : String(x) })) }
          })
          if (!sections.length) { toast('err', 'Деректер жоқ'); return }
          await exportExcel(`azs-control-көшірме-${todayISO()}`, sections)
        }, 'Excel көшірме жүктелді')}><Icon name="download" className="h-4 w-4" /> Excel көшірме</button>
      </div>
      {mode.snapshots && <Snapshots />}
      {mode.importBackup && (
        <div className="mt-4 border-t border-slate-200 pt-4">
          <h3 className="mb-1 text-sm font-bold text-navy-800">Көшірмеден қалпына келтіру (басқа құрылғыдан)</h3>
          <p className="mb-2 text-sm text-slate-600">JSON көшірме файлын таңдасаңыз, осы құрылғыдағы <b>барлық қазіргі деректер ауыстырылады</b>.</p>
          <input type="file" accept=".json,application/json" className="text-sm" disabled={busy} onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            if (!window.confirm('Қазіргі барлық деректер жойылып, файлдағы деректермен ауыстырылады. Жалғастырамыз ба?')) return
            run(async () => { await mode.importBackup!(JSON.parse(await f.text())); window.location.reload(); return true }, 'Деректер қалпына келтірілді')
          }} />
        </div>
      )}
    </Card>
  )
}

function Audit() {
  const { data, error, loading, reload } = useData(async () => {
    const { data, error } = await sb().from('audit_logs').select('*').order('created_at', { ascending: false }).limit(100)
    if (error) throw new Error(error.message)
    return data as any[]
  })
  const [open, setOpen] = useState<number | null>(null)
  const when = (iso: string) => { const d = new Date(iso); return `${fmtDate(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
  return (
    <Card title="Өзгерістер тарихы (соңғы 100)" right={<button className="btn-ghost btn-sm" onClick={reload}>Жаңарту</button>}>
      {loading && !data ? <Loading /> : error ? <ErrorBox error={error} /> : !data?.length ? <Empty text="Тарих бос" /> : (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>Уақыты</th><th>Бөлім</th><th>Әрекет</th><th /></tr></thead>
            <tbody>
              {data.map((l) => (
                <>
                  <tr key={l.id}>
                    <td className="whitespace-nowrap">{when(l.created_at)}</td><td>{TABLE_LABEL[l.table_name] ?? l.table_name}</td>
                    <td><Chip tone={l.action === 'DELETE' ? 'red' : l.action === 'INSERT' ? 'green' : 'orange'}>{ACTION_LABEL[l.action] ?? l.action}</Chip></td>
                    <td className="text-right"><button className="btn-ghost btn-sm" onClick={() => setOpen(open === l.id ? null : l.id)}>{open === l.id ? 'Жасыру' : 'Мәліметі'}</button></td>
                  </tr>
                  {open === l.id && <tr key={l.id + 'd'}><td colSpan={4}><pre className="max-h-64 overflow-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-700">{JSON.stringify({ ескі: l.old_data, жаңа: l.new_data }, null, 2)}</pre></td></tr>}
                </>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}
