import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../src/app/globals.css'
import { getDb, dbState } from './localdb'
import { ParamsContext, parseHash, usePathname } from './shims/next-navigation'
import { ToastProvider } from '../src/lib/hooks'
import KazakhValidation from '../src/components/KazakhValidation'
import { fontUrls } from '../src/lib/export'
import regular from '../public/fonts/DejaVuSans.ttf?inline'
import bold from '../public/fonts/DejaVuSans-Bold.ttf?inline'
import AppLayout from '../src/app/(app)/layout'
import LoginScreen from './LoginScreen'
import Dashboard from '../src/app/(app)/page'
import Sales from '../src/app/(app)/sales/page'
import Dispensers from '../src/app/(app)/dispensers/page'
import Inventory from '../src/app/(app)/inventory/page'
import Purchases from '../src/app/(app)/purchases/page'
import Oils from '../src/app/(app)/oils/page'
import Income from '../src/app/(app)/income/page'
import Expenses from '../src/app/(app)/expenses/page'
import Debts from '../src/app/(app)/debts/page'
import Customer from '../src/app/(app)/debts/[id]/page'
import Finance from '../src/app/(app)/finance/page'
import Daily from '../src/app/(app)/reports/daily/page'
import Monthly from '../src/app/(app)/reports/monthly/page'
import Yearly from '../src/app/(app)/reports/yearly/page'
import Settings from '../src/app/(app)/settings/page'
import Shifts from '../src/app/(app)/shifts/page'
import Analytics from '../src/app/(app)/analytics/page'
import DayReport from '../src/app/(app)/day-report/page'

fontUrls.regular = regular
fontUrls.bold = bold

const ROUTES: [RegExp, React.ComponentType, string[]][] = [
  [/^\/$/, Dashboard, []], [/^\/sales$/, Sales, []], [/^\/dispensers$/, Dispensers, []], [/^\/inventory$/, Inventory, []],
  [/^\/purchases$/, Purchases, []], [/^\/oils$/, Oils, []], [/^\/income$/, Income, []], [/^\/expenses$/, Expenses, []],
  [/^\/debts$/, Debts, []], [/^\/debts\/([^/]+)$/, Customer, ['id']], [/^\/finance$/, Finance, []],
  [/^\/reports\/daily$/, Daily, []], [/^\/reports\/monthly$/, Monthly, []], [/^\/reports\/yearly$/, Yearly, []], [/^\/settings$/, Settings, []], [/^\/shifts$/, Shifts, []], [/^\/analytics$/, Analytics, []], [/^\/day-report$/, DayReport, []],
]

function Router() {
  const path = usePathname()
  if (path === '/login') return <LoginScreen />
  for (const [re, Comp, keys] of ROUTES) {
    const m = re.exec(path)
    if (m) {
      const params = Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]))
      return <ParamsContext.Provider value={params}><AppLayout><Comp /></AppLayout></ParamsContext.Provider>
    }
  }
  return <ParamsContext.Provider value={{}}><AppLayout><div className="panel panel-pad">Бет табылмады</div></AppLayout></ParamsContext.Provider>
}


// iPhone/Android: басты экранға орнату баннері
function InstallBanner() {
  const [show, setShow] = useState(false)
  const [ev, setEv] = useState<Event & { prompt?: () => Promise<void> } | null>(null)
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  useEffect(() => {
    const standalone = (navigator as unknown as { standalone?: boolean }).standalone || window.matchMedia('(display-mode: standalone)').matches
    if (standalone || window.location.protocol === 'file:' || localStorage.getItem('azs-install-dismissed')) return
    const h = (e: Event) => { e.preventDefault(); setEv(e as Event & { prompt?: () => Promise<void> }); setShow(true) }
    window.addEventListener('beforeinstallprompt', h)
    if (ios) setShow(true)
    return () => window.removeEventListener('beforeinstallprompt', h)
  }, [ios])
  if (!show) return null
  const close = () => { localStorage.setItem('azs-install-dismissed', '1'); setShow(false) }
  return (
    <div className="fixed inset-x-3 bottom-40 z-50 rounded-xl bg-white p-4 text-sm text-navy-800 shadow-xl">
      <div className="mb-1 font-bold">Қолданба ретінде орнату</div>
      {ev ? (
        <button className="btn-primary" onClick={async () => { await ev.prompt?.(); close() }}>Телефонға орнату</button>
      ) : (
        <p>Safari-де төменгі <b>«Бөлісу»</b> батырмасын (□↑) басыңыз → <b>«Басты экранға қосу»</b> таңдаңыз. Сонда AZS белгішесі пайда болады.</p>
      )}
      <button className="mt-2 text-slate-500 underline" onClick={close}>Жабу</button>
    </div>
  )
}

import { mode } from '@/lib/mode'
import { bioSupported, bioEnabled, bioEnable, bioDisable } from './safety'
import { hasSession, sb } from './localdb'
import { navigate } from './shims/next-navigation'
import { getSettings } from '../src/lib/settings'
import { requestPersist, isPersisted, takeSnapshot, listSnapshots, restoreSnapshot, saveFile, daysSinceBackup, hasData, getBackupData } from './safety'
mode.saveFile = saveFile
mode.biometric = { supported: bioSupported, enabled: bioEnabled, enable: bioEnable, disable: bioDisable }
mode.snapshots = { list: listSnapshots, restore: restoreSnapshot, persisted: isPersisted }

// Автоматты құлыптау: қозғалыс болмаса (немесе қолданба фонда ұзақ тұрса) құпиясөз қайта сұралады
function AutoLock() {
  useEffect(() => {
    let mins = 5, last = Date.now(), timer: ReturnType<typeof setTimeout> | undefined
    const lock = async () => { if (mins > 0 && hasSession()) { await sb().auth.signOut(); navigate('/login', true) } }
    const arm = () => { last = Date.now(); clearTimeout(timer); if (mins > 0) timer = setTimeout(lock, mins * 60000) }
    const load = () => getSettings().then((c) => { mins = c.lock_minutes; arm() }).catch(() => arm())
    const vis = () => { if (document.visibilityState === 'visible') { if (mins > 0 && Date.now() - last > mins * 60000) void lock(); else void load() } }
    const evs = ['pointerdown', 'keydown', 'touchstart', 'scroll']
    evs.forEach((e) => window.addEventListener(e, arm, { passive: true }))
    document.addEventListener('visibilitychange', vis)
    void load()
    return () => { clearTimeout(timer); evs.forEach((e) => window.removeEventListener(e, arm)); document.removeEventListener('visibilitychange', vis) }
  }, [])
  return null
}

// Көшірме жасау туралы еске салу (1 күннен ескі болса)
function BackupReminder() {
  const [show, setShow] = useState(false)
  useEffect(() => {
    const f = () => { void hasData().then((d) => setShow(d && daysSinceBackup() >= 1)) }
    f(); window.addEventListener('azs-saved', f)
    return () => window.removeEventListener('azs-saved', f)
  }, [])
  if (!show) return null
  return (
    <div className="fixed inset-x-3 bottom-3 z-50 rounded-xl bg-orange-50 p-3 text-sm text-navy-800 shadow-xl">
      <b>Деректер көшірмесін сақтаңыз.</b> Соңғы көшірмеден бері бір күннен астам өтті.
      <div className="mt-2 flex gap-3">
        <button className="btn-primary btn-sm" onClick={async () => { await saveFile(`azs-control-көшірме-${new Date().toISOString().slice(0, 10)}.json`, await getBackupData()); setShow(daysSinceBackup() >= 1) }}>Қазір сақтау</button>
        <button className="text-slate-500 underline" onClick={() => setShow(false)}>Кейін</button>
      </div>
    </div>
  )
}

function Boot() {
  const [ready, setReady] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { getDb().then(() => { ;(window as unknown as Record<string, unknown>).__azsReady = true; void requestPersist(); void takeSnapshot(); setReady(true) }).catch((e) => setErr(String(e?.message ?? e))) }, [])
  useEffect(() => { if (!window.location.hash) history.replaceState(null, '', '#/') }, [])
  if (err) return <div className="m-6 max-w-xl rounded-xl bg-red-50 p-5 text-red-800">Деректер базасын іске қосу мүмкін болмады: {err}. Chrome, Edge, Safari немесе Firefox-тың жаңа нұсқасын қолданыңыз.</div>
  if (!ready) return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 text-slate-300">
      <span className="h-8 w-8 animate-spin rounded-full border-4 border-accent border-t-transparent" />
      <div className="text-sm">AZS CONTROL іске қосылуда… (алғашқы ашылуда бірнеше секунд кетеді)</div>
    </div>
  )
  return <><Router /><AutoLock /><BackupReminder /><InstallBanner /></>
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><KazakhValidation /><ToastProvider><Boot /></ToastProvider></StrictMode>,
)
void dbState; void parseHash
