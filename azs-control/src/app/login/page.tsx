'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { isConfigured, loginToEmail, sb } from '@/lib/supabase/client'
import { kzError } from '@/lib/api'
import SetupNotice from '@/components/SetupNotice'
import { Alert } from '@/components/ui'

export default function LoginPage() {
  const router = useRouter()
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (!isConfigured()) return <SetupNotice />

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(''); setBusy(true)
    try {
      const { data, error: err } = await sb().auth.signInWithPassword({ email: loginToEmail(login), password })
      if (err) throw new Error(err.message)
      const { data: prof } = await sb().from('profiles').select('role').eq('id', data.user.id).maybeSingle()
      if (!prof) {
        await sb().auth.signOut()
        throw new Error('Бұл аккаунтқа рұқсат жоқ. Жүйеге тек бекет иесі кіре алады')
      }
      router.replace('/')
      router.refresh()
    } catch (e) {
      setError(kzError((e as Error).message))
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="panel w-full max-w-sm space-y-4 p-6 sm:p-8" autoComplete="on">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-navy-900 text-2xl font-black text-accent">AZS</div>
          <h1 className="text-2xl font-extrabold text-navy-800">AZS CONTROL</h1>
          <p className="mt-1 text-sm text-slate-500">Бекетті басқару жүйесі · тек иесі үшін</p>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <label className="block">
          <span className="lbl">Логин</span>
          <input className="inp" value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" required autoFocus />
        </label>
        <label className="block">
          <span className="lbl">Құпиясөз</span>
          <input className="inp" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Кіруде…' : 'Кіру'}</button>
        <p className="text-center text-xs text-slate-400">Тіркелу жоқ. Аккаунтты тек бекет иесі басқарады.</p>
      </form>
    </main>
  )
}
