import { createClient, type SupabaseClient } from '@supabase/supabase-js'

declare const __SUPABASE_URL__: string
declare const __SUPABASE_KEY__: string

let client: SupabaseClient | null = null
export const isConfigured = () => true
export const loginToEmail = (l: string) => { const x = l.trim().toLowerCase(); return x.includes('@') ? x : `${x}@azs.local` }

/** Бұлттық нұсқа: деректер Supabase базасында (барлық құрылғыға ортақ). Кілт — жария (publishable), RLS иесінен басқаға ештеңе бермейді. */
export function sb(): SupabaseClient {
  if (!client) client = createClient(__SUPABASE_URL__, __SUPABASE_KEY__, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'azs-cloud-auth' } })
  return client
}
