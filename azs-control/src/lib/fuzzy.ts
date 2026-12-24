// Аты-жөнді еркін іздеу: қате жазылған, әріптері ауысқан, қазақша/орысша әріптері араласқан аттарды табады

const MAP: Record<string, string> = {
  ё: 'е', э: 'е', ә: 'а', і: 'и', ы: 'и', й: 'и', ү: 'у', ұ: 'у', қ: 'к', ғ: 'г', ң: 'н', ө: 'о', һ: 'х',
  // латын әріптері орысшаға ұқсас болса
  a: 'а', e: 'е', o: 'о', p: 'р', c: 'с', x: 'х', y: 'у', k: 'к', m: 'м', t: 'т', h: 'н', b: 'в', i: 'и', u: 'у',
}

export function fold(s: string | null | undefined): string {
  const low = (s ?? '').toLowerCase()
  let out = ''
  for (const ch of low) {
    if (ch === 'ъ' || ch === 'ь') continue
    const m = MAP[ch] ?? ch
    out += /[a-zа-я0-9]/.test(m) ? m : ' '
  }
  return out.replace(/(.)\1+/g, '$1').replace(/\s+/g, ' ').trim()
}

function lev(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let last = prev[0]
    prev[0] = i
    let rowMin = prev[0]
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1))
      last = tmp
      if (prev[j] < rowMin) rowMin = prev[j]
    }
    if (rowMin > max) return max + 1
  }
  return prev[b.length]
}

const allowed = (n: number) => (n <= 3 ? 0 : n <= 6 ? 1 : 2)

function tokenScore(q: string, t: string): number {
  if (q === t) return 1
  if (q.length >= 2 && t.startsWith(q)) return 0.9
  if (q.length >= 3 && t.includes(q)) return 0.75
  const k = allowed(q.length)
  if (k > 0) {
    if (lev(q, t, k) <= k) return 0.65
    const p = t.slice(0, q.length)
    if (q.length >= 4 && lev(q, p, 1) <= 1) return 0.55
  }
  return 0
}

export type Findable = { id: string; full_name: string; phone?: string | null; car_number?: string | null }

/** Сәйкестік бағасы 0…1 (0 = сәйкес емес) */
export function matchScore(c: Findable, query: string): number {
  const q = fold(query)
  if (!q) return 0
  const qd = query.replace(/\D/g, '')
  if (qd.length >= 4) {
    const pk = (c.phone ?? '').replace(/\D/g, '')
    if (pk && (pk.includes(qd) || (/^[78]/.test(qd) && pk.includes(qd.slice(1))))) return 0.95
  }
  const car = fold(c.car_number).replace(/\s/g, '')
  const qc = q.replace(/\s/g, '')
  if (qc.length >= 4 && car && car.includes(qc)) return 0.9
  const nameTokens = fold(c.full_name).split(' ').filter(Boolean)
  const qTokens = q.split(' ').filter(Boolean)
  let sum = 0
  for (const qt of qTokens) {
    let best = 0
    for (const nt of nameTokens) best = Math.max(best, tokenScore(qt, nt))
    if (best === 0) return 0
    sum += best
  }
  return sum / qTokens.length
}

export function rankCustomers<T extends Findable>(rows: T[], query: string, limit = 6): T[] {
  return rows
    .map((r) => ({ r, s: matchScore(r, query) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.r.full_name.localeCompare(b.r.full_name, 'kk'))
    .slice(0, limit)
    .map((x) => x.r)
}

/** Дәл сәйкес (әріп түрлері ескерілмей) бір ғана адам болса, соны қайтарады */
export function exactMatch<T extends Findable>(rows: T[], name: string): T | null {
  const f = fold(name)
  if (!f) return null
  const hit = rows.filter((r) => fold(r.full_name) === f)
  return hit.length === 1 ? hit[0] : null
}
