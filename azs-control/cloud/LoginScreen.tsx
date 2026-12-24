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
  const [reg, setReg] = useState(false)
  const [name, setName] = useState('')
  const [pw2, setPw2] = useState('')
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true)
    try {
      if (reg) {
        if (!/^[a-zA-Z0-9._-]{3,30}$/.test(login.trim())) throw new Error('Логин: 3–30 таңба, тек латын әріптері, сандар, нүкте, сызықша')
        if (pw.length < 8) throw new Error('Құпиясөз кемінде 8 таңба болуы керек')
        if (pw !== pw2) throw new Error('Құпиясөздер сәйкес емес')
        const { data, error: err } = await sb().auth.signUp({ email: loginToEmail(login.trim()), password: pw, options: { data: { name: name.trim() } } })
        if (err) throw new Error(/already|registered/i.test(err.message) ? 'Бұл логин бос емес, басқасын таңдаңыз' : err.message)
        if (!data.session) throw new Error('Тіркелу аяқталды, бірақ кіру үшін иесіне хабарласыңыз')
      } else {
        const { error: err } = await sb().auth.signInWithPassword({ email: loginToEmail(login.trim()), password: pw })
        if (err) throw new Error(err.message)
      }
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
        {reg && <label className="block"><span className="lbl">Аты-жөніңіз</span><input className="inp" value={name} onChange={(e) => setName(e.target.value)} required /></label>}
        <label className="block"><span className="lbl">Логин</span><input className="inp" value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" autoCapitalize="none" required autoFocus /></label>
        <label className="block"><span className="lbl">Құпиясөз</span><input className="inp" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={reg ? 'new-password' : 'current-password'} required /></label>
        {reg && <label className="block"><span className="lbl">Құпиясөзді қайталаңыз</span><input className="inp" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" required /></label>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Күтіңіз…' : reg ? 'Тіркелу' : 'Кіру'}</button>
        <button type="button" className="w-full text-center text-sm text-slate-600 underline" onClick={() => { setReg(!reg); setError('') }}>{reg ? 'Аккаунтым бар, кіру' : 'Тіркелу (жаңа аккаунт)'}</button>
        {reg && <p className="text-xs text-slate-500">Тіркелгеннен кейін бекет иесі аккаунтты растауы керек. Расталмайынша деректер көрінбейді.</p>}
      </form>
    </main>
  )
}
