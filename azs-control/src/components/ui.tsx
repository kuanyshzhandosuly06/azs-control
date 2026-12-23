'use client'
import { useEffect, type ReactNode } from 'react'
import Icon from './Icon'
import { fmtMoney } from '@/lib/format'

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="h-title">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-400">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}

export function Card({ title, right, children, className = '' }: { title?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`panel panel-pad ${className}`}>
      {(title || right) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-base font-bold text-navy-800">{title}</h2>}
          {right}
        </div>
      )}
      {children}
    </section>
  )
}

const TONES = {
  default: 'text-navy-800',
  profit: 'text-profit',
  loss: 'text-loss',
  accent: 'text-accent',
} as const

export function Stat({ label, value, tone = 'default', hint, big }: { label: string; value: ReactNode; tone?: keyof typeof TONES; hint?: ReactNode; big?: boolean }) {
  return (
    <div className="panel p-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 font-extrabold tabular-nums ${big ? 'text-3xl' : 'text-xl sm:text-2xl'} ${TONES[tone]}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  )
}

export const Money = ({ v, signed }: { v: number; signed?: boolean }) => (
  <span className={signed ? (v < 0 ? 'text-loss' : v > 0 ? 'text-profit' : '') : ''}>{fmtMoney(v)}</span>
)

export function Modal({ open, title, onClose, children, wide }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', h)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', h); document.body.style.overflow = '' }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy-950/70 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`panel max-h-[92vh] w-full overflow-y-auto rounded-b-none sm:rounded-b-2xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`} role="dialog" aria-modal>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3">
          <h3 className="text-lg font-bold text-navy-800">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100" aria-label="Жабу"><Icon name="x" /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="lbl">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}

export function Alert({ tone = 'warn', children }: { tone?: 'warn' | 'error' | 'ok' | 'info'; children: ReactNode }) {
  const c = {
    warn: 'border-amber-300 bg-amber-50 text-amber-900',
    error: 'border-red-300 bg-red-50 text-red-800',
    ok: 'border-green-300 bg-green-50 text-green-800',
    info: 'border-sky-300 bg-sky-50 text-sky-900',
  }[tone]
  return (
    <div className={`flex gap-2 rounded-lg border px-3 py-2 text-sm ${c}`}>
      <Icon name={tone === 'ok' ? 'check' : 'alert'} className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{children}</div>
    </div>
  )
}

export const Loading = ({ text = 'Жүктелуде…' }: { text?: string }) => (
  <div className="flex items-center gap-3 p-6 text-sm text-slate-400">
    <span className="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent" /> {text}
  </div>
)

export const Empty = ({ text }: { text: string }) => <div className="p-8 text-center text-sm text-slate-500">{text}</div>

export function ErrorBox({ error, retry }: { error: string; retry?: () => void }) {
  return (
    <div className="panel panel-pad">
      <Alert tone="error">{error}</Alert>
      {retry && <button className="btn-ghost btn-sm mt-3" onClick={retry}>Қайта жүктеу</button>}
    </div>
  )
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: string }[] }) {
  return (
    <div className="inline-flex rounded-lg bg-slate-100 p-1">
      {items.map((i) => (
        <button key={i.id} onClick={() => onChange(i.id)}
          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${value === i.id ? 'bg-white text-navy-800 shadow' : 'text-slate-500 hover:text-slate-800'}`}>
          {i.label}
        </button>
      ))}
    </div>
  )
}

export const Chip = ({ tone, children }: { tone: 'red' | 'green' | 'gray' | 'orange'; children: ReactNode }) => {
  const c = { red: 'bg-loss-soft text-loss', green: 'bg-profit-soft text-profit', gray: 'bg-slate-100 text-slate-600', orange: 'bg-accent-soft text-accent-dark' }[tone]
  return <span className={`chip ${c}`}>{children}</span>
}

/** Растау терезесі */
export function Confirm({ open, title, text, confirmText = 'Иә, жою', onYes, onNo, busy }: { open: boolean; title: string; text: ReactNode; confirmText?: string; onYes: () => void; onNo: () => void; busy?: boolean }) {
  return (
    <Modal open={open} title={title} onClose={onNo}>
      <div className="space-y-4">
        <div className="text-sm text-slate-700">{text}</div>
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onNo} disabled={busy}>Бас тарту</button>
          <button className="btn-danger" onClick={onYes} disabled={busy}>{busy ? 'Күтіңіз…' : confirmText}</button>
        </div>
      </div>
    </Modal>
  )
}
