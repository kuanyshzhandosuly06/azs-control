'use client'
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { fmtMoney, fmtNum } from '@/lib/format'

export const COLORS = { revenue: '#f97316', profit: '#16a34a', loss: '#dc2626', navy: '#243a7a', gray: '#94a3b8' }
export const PRODUCT_COLORS: Record<string, string> = { ai92: '#f97316', diesel: '#2563eb', gas: '#0d9488', oil: '#7c3aed' }
const FALLBACK = ['#f97316', '#2563eb', '#0d9488', '#7c3aed', '#db2777', '#ca8a04']

export const compact = (v: number) => {
  const a = Math.abs(v)
  if (a >= 1e6) return fmtNum(v / 1e6, 1) + ' млн'
  if (a >= 1e3) return fmtNum(v / 1e3, 0) + ' мың'
  return fmtNum(v, 0)
}

export function Empty({ h = 260 }: { h?: number }) {
  return <div style={{ height: h }} className="flex items-center justify-center text-sm text-slate-400">Бұл кезеңде деректер жоқ</div>
}

type Series = { key: string; name: string; color: string }
export function BarsChart({ data, series, h = 280, money = true }: { data: Record<string, any>[]; series: Series[]; h?: number; money?: boolean }) {
  const has = data.some((d) => series.some((s) => Number(d[s.key]) !== 0))
  if (!has) return <Empty h={h} />
  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} interval="preserveStartEnd" />
        <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={compact} width={70} />
        <Tooltip formatter={(v, n) => [money ? fmtMoney(Number(v)) : fmtNum(Number(v), 2), String(n)]} contentStyle={{ borderRadius: 10, fontSize: 12 }} />
        {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
        {series.map((s) => <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[4, 4, 0, 0]} />)}
      </BarChart>
    </ResponsiveContainer>
  )
}

export function LinesChart({ data, series, h = 280 }: { data: Record<string, any>[]; series: Series[]; h?: number }) {
  const has = data.some((d) => series.some((s) => Number(d[s.key]) !== 0))
  if (!has) return <Empty h={h} />
  return (
    <ResponsiveContainer width="100%" height={h}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
        <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={compact} width={70} />
        <Tooltip formatter={(v, n) => [fmtMoney(Number(v)), String(n)]} contentStyle={{ borderRadius: 10, fontSize: 12 }} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {series.map((s) => <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2.5} dot={{ r: 3 }} />)}
      </LineChart>
    </ResponsiveContainer>
  )
}

export function Donut({ data, h = 240 }: { data: { name: string; value: number; code?: string }[]; h?: number }) {
  const rows = data.filter((d) => d.value > 0)
  if (!rows.length) return <Empty h={h} />
  const total = rows.reduce((a, d) => a + d.value, 0)
  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row">
      <div className="w-full sm:w-1/2">
        <ResponsiveContainer width="100%" height={h}>
          <PieChart>
            <Pie data={rows} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="90%" paddingAngle={2} stroke="none">
              {rows.map((d, i) => <Cell key={d.name} fill={PRODUCT_COLORS[d.code ?? ''] ?? FALLBACK[i % FALLBACK.length]} />)}
            </Pie>
            <Tooltip formatter={(v) => fmtMoney(Number(v))} contentStyle={{ borderRadius: 10, fontSize: 12 }} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="w-full space-y-2 text-sm sm:w-1/2">
        {rows.map((d, i) => (
          <li key={d.name} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2"><i className="h-3 w-3 rounded-full" style={{ background: PRODUCT_COLORS[d.code ?? ''] ?? FALLBACK[i % FALLBACK.length] }} />{d.name}</span>
            <span className="tabular-nums text-slate-600">{fmtMoney(d.value)} <b className="text-slate-400">· {fmtNum((d.value / total) * 100, 0)}%</b></span>
          </li>
        ))}
      </ul>
    </div>
  )
}
