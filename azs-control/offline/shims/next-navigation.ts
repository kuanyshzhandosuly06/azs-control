import { createContext, useContext, useMemo, useSyncExternalStore } from 'react'

const subscribe = (cb: () => void) => { window.addEventListener('hashchange', cb); return () => window.removeEventListener('hashchange', cb) }
const snapshot = () => window.location.hash.slice(1) || '/'

export function navigate(to: string, replace = false) {
  if (replace) { history.replaceState(null, '', '#' + to); window.dispatchEvent(new Event('hashchange')) }
  else window.location.hash = to
}
export const parseHash = (h: string) => { const i = h.indexOf('?'); return { path: i < 0 ? h : h.slice(0, i), query: i < 0 ? '' : h.slice(i + 1) } }

export const ParamsContext = createContext<Record<string, string>>({})

export function usePathname() { return parseHash(useSyncExternalStore(subscribe, snapshot, snapshot)).path }
export function useSearchParams() {
  const h = useSyncExternalStore(subscribe, snapshot, snapshot)
  return useMemo(() => new URLSearchParams(parseHash(h).query), [h])
}
export function useParams<T extends Record<string, string>>() { return useContext(ParamsContext) as T }
export function useRouter() {
  return useMemo(() => ({ push: (to: string) => navigate(to), replace: (to: string) => navigate(to, true), refresh: () => {}, back: () => history.back() }), [])
}
