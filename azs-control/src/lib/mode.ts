// Жұмыс режимі: онлайн (Supabase) немесе офлайн (бір HTML файл, деректер браузерде)
export const mode: {
  offline: boolean
  lock?: boolean // құлыптау уақытын баптауда көрсету (бұлттық нұсқа)
  importBackup?: (data: unknown) => Promise<void>
  saveFile?: (name: string, data: unknown) => Promise<void>
  snapshots?: { list: () => Promise<string[]>; restore: (day: string) => Promise<void>; persisted: () => Promise<boolean> }
  biometric?: { supported: () => Promise<boolean>; enabled: () => boolean; enable: () => Promise<void>; disable: () => void }
} = { offline: false }
