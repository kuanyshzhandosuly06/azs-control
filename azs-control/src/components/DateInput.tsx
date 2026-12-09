'use client'
import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { fmtDate, MONTHS, parseDate, thisYear } from '@/lib/format'

type ChangeLike = { target: { value: string } }
type Props = {
  value: string; onChange: (e: ChangeLike) => void; className?: string; required?: boolean; id?: string; disabled?: boolean
}

/** Күн өрісі: КК.АА.ЖЖЖЖ форматында теру + күнтізбе. Мәні ISO (ЖЖЖЖ-АА-КК). */
export function DateInput({ value, onChange, className = 'inp', required, id, disabled }: Props) {
  const [text, setText] = useState(fmtDate(value) === '—' ? '' : fmtDate(value))
  const [bad, setBad] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  useEffect(() => { setText(value ? fmtDate(value) : ''); setBad(false) }, [value])

  const mask = (raw: string) => {
    const d = raw.replace(/\D/g, '').slice(0, 8)
    return [d.slice(0, 2), d.slice(2, 4), d.slice(4, 8)].filter(Boolean).join('.')
  }

  return (
    <span className="relative block">
      <input id={id} type="text" inputMode="numeric" placeholder="КК.АА.ЖЖЖЖ" maxLength={10} disabled={disabled} required={required}
        className={`${className} pr-10 ${bad ? '!border-loss !ring-2 !ring-loss/25' : ''}`} value={text}
        onChange={(e) => {
          const t = mask(e.target.value)
          setText(t)
          if (t.length === 10) {
            const iso = parseDate(t)
            setBad(!iso)
            if (iso) onChange({ target: { value: iso } })
          } else setBad(false)
        }}
        onBlur={() => { if (text && text.length < 10) setBad(true) }} />
      <button type="button" tabIndex={-1} disabled={disabled} aria-label="Күнтізбені ашу" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-accent"
        onClick={() => (picker.current as any)?.showPicker?.()}>
        <Icon name="cal" className="h-4 w-4" />
      </button>
      <input ref={picker} type="date" tabIndex={-1} aria-hidden value={value || ''} onChange={(e) => e.target.value && onChange({ target: { value: e.target.value } })}
        className="pointer-events-none absolute bottom-0 right-0 h-0 w-0 opacity-0" />
    </span>
  )
}

/** Ай өрісі: қазақша ай атауы + жыл. Мәні ЖЖЖЖ-АА. */
export function MonthInput({ value, onChange, className = 'inp' }: Omit<Props, 'required' | 'id' | 'disabled'>) {
  const [y, m] = value.split('-').map(Number)
  const years = Array.from({ length: 10 }, (_, i) => thisYear() + 1 - i)
  if (!years.includes(y)) years.push(y)
  years.sort((a, b) => b - a)
  const set = (yy: number, mm: number) => onChange({ target: { value: `${yy}-${String(mm).padStart(2, '0')}` } })
  return (
    <span className="inline-flex gap-2">
      <select aria-label="Ай" className={className} value={m} onChange={(e) => set(y, Number(e.target.value))}>
        {MONTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
      </select>
      <select aria-label="Жыл" className={className} value={y} onChange={(e) => set(Number(e.target.value), m)}>
        {years.map((yy) => <option key={yy} value={yy}>{yy}</option>)}
      </select>
    </span>
  )
}
