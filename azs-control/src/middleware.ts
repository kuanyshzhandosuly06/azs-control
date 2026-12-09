import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

// Жүйеге тек кірген иесі ғана қол жеткізе алады. Ашық тіркелу жоқ.
export async function middleware(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return NextResponse.next()

  let response = NextResponse.next({ request })
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value))
        response = NextResponse.next({ request })
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
      },
    },
  })
  const { data: { user } } = await supabase.auth.getUser()
  const onLogin = request.nextUrl.pathname.startsWith('/login')

  if (!user && !onLogin) {
    const u = request.nextUrl.clone()
    u.pathname = '/login'
    return NextResponse.redirect(u)
  }
  if (user && onLogin) {
    const u = request.nextUrl.clone()
    u.pathname = '/'
    return NextResponse.redirect(u)
  }
  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|fonts/|.*\\.(?:svg|png|jpg|jpeg|ico|ttf)$).*)'],
}
