import { createBrowserClient } from '@supabase/ssr'
import type { SupabaseClient } from '@supabase/supabase-js'

let client: SupabaseClient | null = null

export const isConfigured = () => !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

export function sb(): SupabaseClient {
  if (!client) {
    client = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
  }
  return client
}

/** Логин → Supabase email. Логинде «@» болмаса ішкі домен қосылады. */
export const loginToEmail = (login: string) => {
  const l = login.trim().toLowerCase()
  return l.includes('@') ? l : `${l}@azs.local`
}
