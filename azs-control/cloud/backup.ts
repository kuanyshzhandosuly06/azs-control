import { sb } from './client'

const LAST_KEY = 'azs-last-backup'
export async function getBackupData(): Promise<unknown> {
  const { data, error } = await sb().rpc('export_backup')
  if (error) throw new Error(error.message)
  return data
}
export async function importBackup(data: unknown) {
  const { error } = await sb().rpc('import_backup', { p_data: data })
  if (error) throw new Error(error.message)
}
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
