'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import Icon from '@/components/Icon'
import { isConfigured, sb } from '@/lib/supabase/client'
import SetupNotice from '@/components/SetupNotice'
import { Loading } from '@/components/ui'
import { mode } from '@/lib/mode'

const NAV = [
  { href: '/', label: 'Басты бет', icon: 'home' },
  { href: '/sales', label: 'Ауысым', icon: 'plus' },
  { href: '/dispensers', label: 'Колонкалар', icon: 'pump' },
  { href: '/inventory', label: 'Жанармай қоймасы', icon: 'box' },
  { href: '/purchases', label: 'Жанармай сатып алу', icon: 'truck' },
  { href: '/oils', label: 'Автомайлар', icon: 'drop' },
  { href: '/income', label: 'Кірістер', icon: 'up' },
  { href: '/expenses', label: 'Шығындар', icon: 'down' },
  { href: '/debts', label: 'Қарыздар', icon: 'users' },
  { href: '/kaspi', label: 'Kaspi QR', icon: 'wallet', cloudOnly: true },
  { href: '/finance', label: 'Қаржылық есеп', icon: 'wallet' },
  { href: '/analytics', label: 'Талдау', icon: 'up' },
  { href: '/reports/daily', label: 'Күндік есеп', icon: 'cal' },
  { href: '/reports/monthly', label: 'Айлық есеп', icon: 'file' },
  { href: '/reports/yearly', label: 'Жылдық есеп', icon: 'file' },
  { href: '/settings', label: 'Баптаулар', icon: 'gear' },
]

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const [pending, setPending] = useState(false)
  const configured = isConfigured()

  useEffect(() => {
    if (!configured) return
    let alive = true
    ;(async () => {
      const { data } = await sb().auth.getUser()
      if (!data.user) { router.replace('/login'); return }
      const { data: prof } = await sb().from('profiles').select('role').eq('id', data.user.id).maybeSingle()
      if (!prof) { await sb().auth.signOut(); router.replace('/login'); return }
      if (alive) { setPending((prof as { role: string }).role === 'pending'); setReady(true) }
    })()
    const { data: sub } = sb().auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') router.replace('/login') })
    return () => { alive = false; sub.subscription.unsubscribe() }
  }, [configured, router])

  useEffect(() => setOpen(false), [pathname])

  if (!configured) return <SetupNotice />
  if (!ready) return <div className="p-10"><Loading text="Тексерілуде…" /></div>

  if (pending) return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="panel w-full max-w-sm space-y-4 p-6 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-navy-900 text-2xl font-black text-accent">AZS</div>
        <h1 className="text-xl font-extrabold text-navy-800">Растауды күтіңіз</h1>
        <p className="text-sm text-slate-600">Аккаунтыңыз тіркелді. Бекет иесі растағаннан кейін қолданба ашылады.</p>
        <button className="btn-primary w-full" onClick={() => window.location.reload()}>Тексеру</button>
        <button className="btn-ghost w-full" onClick={async () => { await sb().auth.signOut(); router.replace('/login') }}>Шығу</button>
      </div>
    </main>
  )

  const active = (href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(href + '/'))

  const menu = (
    <nav className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-sm font-black text-white">AZS</div>
        <div>
          <div className="text-base font-extrabold leading-tight text-white">AZS CONTROL</div>
          <div className="text-[11px] text-slate-400">Бекетті басқару жүйесі</div>
        </div>
      </div>
      <ul className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-3">
        {NAV.filter((n) => !('cloudOnly' in n) || mode.lock).map((n) => (
          <li key={n.href}>
            <Link href={n.href} className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${active(n.href) ? 'bg-accent text-white shadow' : 'text-slate-300 hover:bg-navy-700 hover:text-white'}`}>
              <Icon name={n.icon} className="h-[18px] w-[18px]" />{n.label}
            </Link>
          </li>
        ))}
      </ul>
      <div className="border-t border-navy-700 p-3">
        <button className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300 hover:bg-navy-700 hover:text-white"
          onClick={async () => { await sb().auth.signOut(); router.replace('/login') }}>
          <Icon name="logout" className="h-[18px] w-[18px]" /> Шығу
        </button>
      </div>
    </nav>
  )

  return (
    <div className="min-h-screen lg:flex">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-navy-700 bg-navy-900 lg:block">{menu}</aside>

      <header className="sticky top-0 z-40 flex items-center justify-between border-b border-navy-700 bg-navy-900/95 px-4 py-3 backdrop-blur lg:hidden">
        <button onClick={() => setOpen(true)} className="rounded-lg p-1.5 text-white" aria-label="Мәзір"><Icon name="menu" /></button>
        <div className="text-sm font-extrabold text-white">AZS <span className="text-accent">CONTROL</span></div>
        <div className="w-8" />
      </header>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-navy-950/70" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-navy-900 shadow-panel">{menu}</aside>
        </div>
      )}

      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
    </div>
  )
}
