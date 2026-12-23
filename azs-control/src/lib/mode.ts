// Жұмыс режимі: онлайн (Supabase) немесе офлайн (бір HTML файл, деректер браузерде)
export const mode: {
  offline: boolean
  importBackup?: (data: unknown) => Promise<void>
  saveFile?: (name: string, data: unknown) => Promise<void>
  snapshots?: { list: () => Promise<string[]>; restore: (day: string) => Promise<void>; persisted: () => Promise<boolean> }
} = { offline: false }
