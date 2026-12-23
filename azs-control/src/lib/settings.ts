import { sb } from './supabase/client'

export type AppSettings = { overdue_days: number; monthly_goal: number; lock_minutes: number }
export const DEFAULT_SETTINGS: AppSettings = { overdue_days: 30, monthly_goal: 0, lock_minutes: 5 }

export async function getSettings(): Promise<AppSettings> {
  const { data, error } = await sb().from('app_settings').select('*')
  if (error) return DEFAULT_SETTINGS // 0002 миграциясы әлі орындалмаған болуы мүмкін
  const m = Object.fromEntries((data as { key: string; value: unknown }[]).map((r) => [r.key, Number(r.value)]))
  return { ...DEFAULT_SETTINGS, ...Object.fromEntries(Object.entries(m).filter(([, v]) => Number.isFinite(v))) } as AppSettings
}

export async function setSetting(key: keyof AppSettings, value: number) {
  const { error } = await sb().from('app_settings').upsert({ key, value, updated_at: new Date().toISOString() })
  if (error) throw new Error(error.message)
}
