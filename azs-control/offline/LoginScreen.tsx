import { useEffect, useState } from 'react'
import { hasOwner, sb, setupOwner, dbState, unlockSession } from './localdb'
import { bioEnabled, bioVerify } from './safety'
import { navigate } from './shims/next-navigation'
import { kzError } from '../src/lib/api'
import { Alert } from '../src/components/ui'

export default function LoginScreen() {
  const first = !hasOwner()
  const [login, setLogin] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const bio = !first && bioEnabled()
  const bioLogin = async () => { if (await bioVerify()) { unlockSession(); navigate('/', true) } else setError('Биометриялық тексеру өтпеді') }
  useEffect(() => { if (bio) void bioLogin() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true)
    try {
      if (first) {
        if (pw.length < 8) throw new Error('Құпиясөз кемінде 8 таңбадан тұруы керек')
        if (pw !== pw2) throw new Error('Құпиясөздер сәйкес емес')
        await setupOwner(login, pw)
      } else {
        const { error: err } = await sb().auth.signInWithPassword({ email: login, password: pw })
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
          <p className="mt-1 text-sm text-slate-500">{first ? 'Алғашқы іске қосу: логин мен құпиясөз құрыңыз' : 'Бекетті басқару жүйесі · тек иесі үшін'}</p>
        </div>
        {!dbState.persistent && <Alert tone="warn">Бұл браузер деректерді сақтауға рұқсат бермейді. Жұмыс біткенде «Баптаулар → Резервтік көшірме» арқылы файлға сақтаңыз!</Alert>}
        {error && <Alert tone="error">{error}</Alert>}
        <label className="block"><span className="lbl">Логин</span><input className="inp" value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" required autoFocus /></label>
        <label className="block"><span className="lbl">Құпиясөз</span><input className="inp" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={first ? 'new-password' : 'current-password'} required /></label>
        {first && <label className="block"><span className="lbl">Құпиясөзді қайталаңыз</span><input className="inp" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" required /></label>}
        {bio && <button type="button" className="btn-dark w-full" onClick={bioLogin}>Face ID / саусақ ізімен кіру</button>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Күтіңіз…' : first ? 'Жүйені бастау' : 'Кіру'}</button>
        <p className="text-center text-xs text-slate-400">Деректер тек осы құрылғының браузерінде сақталады.</p>
      </form>
    </main>
  )
}
