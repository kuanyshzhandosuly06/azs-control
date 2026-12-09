// Жұмыс режимі: онлайн (Supabase) немесе офлайн (бір HTML файл, деректер браузерде)
export const mode: {
  offline: boolean
  importBackup?: (data: unknown) => Promise<void>
} = { offline: false }
