import { useState } from 'react'
import { sb, loginToEmail } from './client'
import { navigate } from '../offline/shims/next-navigation'
import { kzError } from '../src/lib/api'
import { Alert } from '../src/components/ui'

export default function LoginScreen() {
  const [login, setLogin] = useState('')
  const [pw, setPw] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true)
    try {
      const { error: err } = await sb().auth.signInWithPassword({ email: loginToEmail(login), password: pw })
      if (err) throw new Error(err.message)
      navigate('/', true)
    } catch (er) { setError(kzError((er as Error).message)); setBusy(false) }
  }
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="panel w-full max-w-sm space-y-4 p-6 sm:p-8">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-navy-900 text-2xl font-black text-accent">AZS</div>
          <h1 className="text-2xl font-extrabold text-navy-800">AZS CONTROL</h1>
          <p className="mt-1 text-sm text-slate-500">Бекетті басқару жүйесі · деректер барлық құрылғыға ортақ</p>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <label className="block"><span className="lbl">Логин</span><input className="inp" value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" autoCapitalize="none" required autoFocus /></label>
        <label className="block"><span className="lbl">Құпиясөз</span><input className="inp" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" required /></label>
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Күтіңіз…' : 'Кіру'}</button>
      </form>
    </main>
  )
}
