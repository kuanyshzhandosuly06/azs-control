// Бір реттік: бекет иесінің аккаунтын құру (Supabase Admin API).
// Қолдану: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... OWNER_LOGIN=admin OWNER_PASSWORD=... npm run create-owner
import { createClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
const login = (process.env.OWNER_LOGIN || '').trim().toLowerCase()
const password = process.env.OWNER_PASSWORD || ''
if (!url || !key || !login || password.length < 8) {
  console.error('Қажет: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OWNER_LOGIN, OWNER_PASSWORD (кемінде 8 таңба)')
  process.exit(1)
}
const email = login.includes('@') ? login : `${login}@azs.local`
const sb = createClient(url, key, { auth: { persistSession: false } })
const { data, error } = await sb.auth.admin.createUser({ email, password, email_confirm: true })
if (error) { console.error('Қате:', error.message); process.exit(1) }
const { data: prof } = await sb.from('profiles').select('role').eq('id', data.user.id).maybeSingle()
console.log(prof ? `Дайын! Иесі құрылды. Логин: ${login}` : 'Ескерту: аккаунт құрылды, бірақ OWNER рөлі берілмеді (иесі бұрын құрылған болуы мүмкін).')
