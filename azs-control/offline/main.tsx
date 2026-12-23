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

fontUrls.regular = regular
fontUrls.bold = bold

const ROUTES: [RegExp, React.ComponentType, string[]][] = [
  [/^\/$/, Dashboard, []], [/^\/sales$/, Sales, []], [/^\/dispensers$/, Dispensers, []], [/^\/inventory$/, Inventory, []],
  [/^\/purchases$/, Purchases, []], [/^\/oils$/, Oils, []], [/^\/income$/, Income, []], [/^\/expenses$/, Expenses, []],
  [/^\/debts$/, Debts, []], [/^\/debts\/([^/]+)$/, Customer, ['id']], [/^\/finance$/, Finance, []],
  [/^\/reports\/daily$/, Daily, []], [/^\/reports\/monthly$/, Monthly, []], [/^\/reports\/yearly$/, Yearly, []], [/^\/settings$/, Settings, []],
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
    <div className="fixed inset-x-3 bottom-3 z-50 rounded-xl bg-white p-4 text-sm text-navy-800 shadow-xl">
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

function Boot() {
  const [ready, setReady] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { getDb().then(() => { ;(window as unknown as Record<string, unknown>).__azsReady = true; setReady(true) }).catch((e) => setErr(String(e?.message ?? e))) }, [])
  useEffect(() => { if (!window.location.hash) history.replaceState(null, '', '#/') }, [])
  if (err) return <div className="m-6 max-w-xl rounded-xl bg-red-50 p-5 text-red-800">Деректер базасын іске қосу мүмкін болмады: {err}. Chrome, Edge, Safari немесе Firefox-тың жаңа нұсқасын қолданыңыз.</div>
  if (!ready) return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 text-slate-300">
      <span className="h-8 w-8 animate-spin rounded-full border-4 border-accent border-t-transparent" />
      <div className="text-sm">AZS CONTROL іске қосылуда… (алғашқы ашылуда бірнеше секунд кетеді)</div>
    </div>
  )
  return <><Router /><InstallBanner /></>
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><KazakhValidation /><ToastProvider><Boot /></ToastProvider></StrictMode>,
)
void dbState; void parseHash
