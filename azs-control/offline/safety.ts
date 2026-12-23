// Деректерді қорғау: тұрақты сақтау сұрауы, күнделікті ішкі көшірме (7 күн), файлға сақтау, еске салу
import { sb, importBackup, getDb } from './localdb'

const LAST_KEY = 'azs-last-backup' // файлға соңғы сақтау уақыты
const DB = 'azs-safety'

export async function requestPersist(): Promise<boolean> {
  try { return (await navigator.storage?.persist?.()) ?? false } catch { return false }
}
export async function isPersisted(): Promise<boolean> {
  try { return (await navigator.storage?.persisted?.()) ?? false } catch { return false }
}

function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore('snap')
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}
const tx = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const d = await idb()
  return new Promise((res, rej) => { const q = fn(d.transaction('snap', mode).objectStore('snap')); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error) })
}

const today = () => new Date().toISOString().slice(0, 10)
const hasData = async () => {
  const db = await getDb()
  const r = await db.query<{ n: number }>('select (select count(*) from public.sales) + (select count(*) from public.purchases) + (select count(*) from public.expenses) as n')
  return Number(r.rows[0].n) > 0
}

export async function getBackupData(): Promise<unknown> {
  const { data, error } = await sb().rpc('export_backup')
  if (error) throw new Error(error.message)
  return data
}

// Күніне бір рет браузер ішінде көшірме сақтайды (соңғы 7 күн)
export async function takeSnapshot() {
  try {
    const keys = (await tx('readonly', (s) => s.getAllKeys())) as string[]
    if (keys.includes(today()) || !(await hasData())) return
    const snap = JSON.stringify(await getBackupData())
    await tx('readwrite', (s) => s.put(snap, today()))
    const all = ((await tx('readonly', (s) => s.getAllKeys())) as string[]).sort()
    for (const k of all.slice(0, Math.max(0, all.length - 7))) await tx('readwrite', (s) => s.delete(k))
  } catch { /* маңызды емес */ }
}

export async function listSnapshots(): Promise<string[]> {
  try { return ((await tx('readonly', (s) => s.getAllKeys())) as string[]).sort().reverse() } catch { return [] }
}
export async function restoreSnapshot(day: string) {
  const raw = (await tx('readonly', (s) => s.get(day))) as string | undefined
  if (!raw) throw new Error('Көшірме табылмады')
  await importBackup(JSON.parse(raw))
}

// Файлға сақтау: iPhone-да «Бөлісу» терезесі (Файлдар / iCloud Drive), басқа жерде жүктеу
export async function saveFile(name: string, data: unknown) {
  const file = new File([JSON.stringify(data, null, 2)], name, { type: 'application/json' })
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: 'AZS CONTROL көшірме' }); localStorage.setItem(LAST_KEY, String(Date.now())); return }
    catch (e) { if ((e as Error).name === 'AbortError') return }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href) }, 1000)
  localStorage.setItem(LAST_KEY, String(Date.now()))
}

export const daysSinceBackup = () => {
  const t = Number(localStorage.getItem(LAST_KEY) || 0)
  return t ? Math.floor((Date.now() - t) / 86400000) : Infinity
}
export { hasData }

// ---------- Face ID / Touch ID (WebAuthn): құрылғыда ғана, құпиясөз бұрынғыша қалады ----------
const BIO_KEY = 'azs-bio'
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const chal = () => crypto.getRandomValues(new Uint8Array(32))

export async function bioSupported(): Promise<boolean> {
  try {
    return location.protocol === 'https:' && !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
  } catch { return false }
}
export const bioEnabled = () => !!localStorage.getItem(BIO_KEY)
export async function bioEnable() {
  const cred = (await navigator.credentials.create({ publicKey: {
    challenge: chal(), rp: { name: 'AZS CONTROL' },
    user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'owner', displayName: 'Бекет иесі' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' }, timeout: 60000,
  } })) as PublicKeyCredential | null
  if (!cred) throw new Error('Биометрия қосылмады')
  localStorage.setItem(BIO_KEY, b64(cred.rawId))
}
export const bioDisable = () => localStorage.removeItem(BIO_KEY)
export async function bioVerify(): Promise<boolean> {
  const id = localStorage.getItem(BIO_KEY)
  if (!id) return false
  try {
    const r = await navigator.credentials.get({ publicKey: { challenge: chal(), allowCredentials: [{ type: 'public-key', id: unb64(id) }], userVerification: 'required', timeout: 60000 } })
    return !!r
  } catch { return false }
}
