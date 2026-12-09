'use client'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { kzError } from './api'

export function useData<T>(loader: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const seq = useRef(0)
  const load = useCallback(async () => {
    const id = ++seq.current
    setLoading(true)
    try {
      const r = await loader()
      if (id === seq.current) { setData(r); setError(null) }
    } catch (e) {
      if (id === seq.current) setError(kzError((e as Error).message))
    } finally {
      if (id === seq.current) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { load() }, [load])
  return { data, error, loading, reload: load }
}

type Toast = { id: number; kind: 'ok' | 'err'; text: string }
const ToastCtx = createContext<(kind: 'ok' | 'err', text: string) => void>(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([])
  const push = useCallback((kind: 'ok' | 'err', text: string) => {
    const id = Date.now() + Math.random()
    setList((l) => [...l, { id, kind, text }])
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), kind === 'err' ? 7000 : 3500)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-4 right-4 z-[60] flex max-w-[92vw] flex-col gap-2 sm:max-w-sm">
        {list.map((t) => (
          <div key={t.id} role="status" className={`rounded-xl px-4 py-3 text-sm font-medium text-white shadow-panel ${t.kind === 'ok' ? 'bg-profit' : 'bg-loss'}`}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

/** Әрекетті орындап, табыс/қате хабарламасын көрсету */
export function useAction() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = useCallback(async <T,>(fn: () => Promise<T>, okText?: string): Promise<T | undefined> => {
    setBusy(true)
    try {
      const r = await fn()
      if (okText) toast('ok', okText)
      return r
    } catch (e) {
      toast('err', kzError((e as Error).message))
      return undefined
    } finally {
      setBusy(false)
    }
  }, [toast])
  return { busy, run }
}
