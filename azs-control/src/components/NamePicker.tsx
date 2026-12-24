'use client'
import { useState } from 'react'
import { exactMatch, rankCustomers, type Findable } from '@/lib/fuzzy'
import { fmtMoney } from '@/lib/format'

type P = Findable & { balance?: number }

/**
 * Аты-жөні өрісі: жазған сайын ұқсас клиенттерді көрсетеді (қате жазылса да табады).
 * mode 'existing' — тек бар клиентті таңдау керек (қарыз қайтару),
 * mode 'any' — жаңа адам болуы да мүмкін (қарыз беру): ұқсас адам болса, соны таңдауға ұсынады.
 */
export default function NamePicker({ value, id, pool, mode, onChange, placeholder = 'Аты-жөні', ariaLabel, className = '', autoFocus, disabled, required, inputClass = 'inp' }: {
  value: string; id: string; pool: P[]; mode: 'existing' | 'any'
  onChange: (name: string, id: string) => void
  placeholder?: string; ariaLabel?: string; className?: string; autoFocus?: boolean; disabled?: boolean; required?: boolean; inputClass?: string
}) {
  const [focus, setFocus] = useState(false)
  const text = value.trim()
  const chosen = id ? pool.find((c) => c.id === id) : undefined
  const sugg = text && !chosen ? rankCustomers(pool, text, 5) : []
  const exact = text ? exactMatch(pool, text) : null
  const type = (v: string) => { const ex = exactMatch(pool, v); onChange(v, ex ? ex.id : '') }
  const showList = !chosen && sugg.length > 0 && (focus || mode === 'any' || !exact)
  return (
    <div className={className}>
      <input className={inputClass} placeholder={placeholder} aria-label={ariaLabel ?? placeholder} autoFocus={autoFocus} disabled={disabled} required={required}
        value={value} onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 150)} onChange={(e) => type(e.target.value)} />
      {chosen && <div className="mt-1 text-xs text-profit">✓ {chosen.full_name}{chosen.balance != null && chosen.balance !== 0 ? ` · ${chosen.balance > 0 ? 'қарызы' : 'артық ақшасы'} ${fmtMoney(Math.abs(chosen.balance))}` : ''}</div>}
      {showList && (
        <div className="mt-1 rounded-lg border border-slate-200 bg-white p-1 text-sm shadow-sm" role="listbox" aria-label="Ұқсас клиенттер">
          <div className="px-2 py-1 text-xs text-slate-500">{mode === 'any' ? 'Осы адам бұрын жазылған ба? Таңдаңыз, әйтпесе жаңа адам болып жазылады:' : 'Қайсысы? Басып таңдаңыз:'}</div>
          {sugg.map((c) => (
            <button type="button" key={c.id} role="option" aria-selected="false" className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent-soft"
              onMouseDown={(e) => { e.preventDefault(); onChange(c.full_name, c.id); setFocus(false) }}>
              <span className="font-semibold text-navy-800">{c.full_name}{c.phone ? <span className="ml-2 font-normal text-slate-500">{c.phone}</span> : null}</span>
              {c.balance != null && c.balance !== 0 && <span className={`tabular-nums ${c.balance > 0 ? 'text-loss' : 'text-profit'}`}>{fmtMoney(Math.abs(c.balance))}</span>}
            </button>
          ))}
        </div>
      )}
      {mode === 'existing' && text && !chosen && sugg.length === 0 && <div className="mt-1 text-xs text-loss">Бұндай адам табылмады. Аты қате болса, басқаша жазып көріңіз</div>}
      {mode === 'any' && text && !chosen && !exact && sugg.length === 0 && <div className="mt-1 text-xs text-slate-500">Жаңа адам болып жазылады</div>}
    </div>
  )
}
