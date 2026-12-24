// Жергілікті деректер қабаты: Supabase клиентінің қолданылатын бөлігін
// браузердегі PostgreSQL (PGlite, IndexedDB-де сақталады) үстінде қайталайды.
import { PGlite, types } from '@electric-sql/pglite'
import migration from '../supabase/migrations/0001_init.sql?raw'
import migration2 from '../supabase/migrations/0002_features.sql?raw'
import migration3 from '../supabase/migrations/0003_debt_batch.sql?raw'
import migration4 from '../supabase/migrations/0004_advance.sql?raw'
import migration5 from '../supabase/migrations/0005_day_report.sql?raw'
import migration6 from '../supabase/migrations/0006_day_report_v2.sql?raw'
import migration7 from '../supabase/migrations/0007_shift_reports.sql?raw'
import migration8 from '../supabase/migrations/0008_shift_cash.sql?raw'
import migration9 from '../supabase/migrations/0009_unnamed_repay.sql?raw'
import migration10 from '../supabase/migrations/0010_handover.sql?raw'
import migration13 from '../supabase/migrations/0013_repay_method_later.sql?raw'
import wasmB64 from './generated/pglite.wasm.gz.b64?raw'
import dataB64 from './generated/pglite.data.gz.b64?raw'
import initdbB64 from './generated/initdb.wasm.gz.b64?raw'
import { mode } from '../src/lib/mode'

const OWNER = '11111111-1111-1111-1111-111111111111'
const CRED_KEY = 'azs_cred'
const SESSION_KEY = 'azs_session'

export const isConfigured = () => true
export const loginToEmail = (l: string) => l.trim().toLowerCase()

// ---------- Жүктеу ----------
async function gunzip(b64: string): Promise<ArrayBuffer> {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).arrayBuffer()
}

export const dbState: { persistent: boolean; error?: string } = { persistent: true }
let dbPromise: Promise<PGlite> | null = null

export function getDb(): Promise<PGlite> {
  if (!dbPromise) dbPromise = boot()
  return dbPromise
}

async function boot(): Promise<PGlite> {
  const [wasm, data, initdb] = await Promise.all([gunzip(wasmB64), gunzip(dataB64), gunzip(initdbB64)])
  const [pgliteWasmModule, initdbWasmModule] = await Promise.all([WebAssembly.compile(wasm), WebAssembly.compile(initdb)])
  const parsers = {
    [types.DATE]: (v: string) => v,
    [types.NUMERIC]: (v: string) => Number(v),
    [types.TIMESTAMPTZ]: (v: string) => new Date(v).toISOString(),
    [types.TIMESTAMP]: (v: string) => new Date(v).toISOString(),
  }
  const mk = (dataDir: string) => PGlite.create({ dataDir, parsers, pgliteWasmModule, initdbWasmModule, fsBundle: new Blob([data]) })
  let db: PGlite
  try {
    db = await mk('idb://azs-control')
  } catch (e) {
    dbState.persistent = false
    dbState.error = (e as Error).message
    db = await mk('memory://')
  }
  const has = await db.query<{ r: string | null }>(`select to_regclass('public.products') as r`)
  if (!has.rows[0].r) {
    await db.exec(`
      create role anon nologin; create role authenticated nologin;
      create schema auth; create table auth.users (id uuid primary key, email text);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to anon, authenticated;
    `)
    await db.exec(migration)
    await db.exec(`insert into auth.users (id, email) values ('${OWNER}','owner@azs.local')`)
  }
  // Бұрыннан бар деректерге жаңа миграцияны қолдану
  const has2 = await db.query<{ r: string | null }>(`select to_regclass('public.app_settings') as r`)
  if (!has2.rows[0].r) await db.exec(migration2)
  const has3 = await db.query<{ r: string | null }>(`select to_regprocedure('public.cash_balance(date)') as r`)
  if (!has3.rows[0].r) await db.exec(migration3)
  const has4 = await db.query<{ r: string | null }>(`select to_regprocedure('public.create_customer_advance(text,numeric,date,text,uuid,text)') as r`)
  if (!has4.rows[0].r) await db.exec(migration4)
  const has5 = await db.query<{ r: string | null }>(`select to_regprocedure('public.save_day_report(date,jsonb,numeric,numeric,text)') as r`)
  if (!has5.rows[0].r) await db.exec(migration5)
  const has6 = await db.query<{ r: string | null }>(`select to_regprocedure('public.delete_day_report(date)') as r`)
  if (!has6.rows[0].r) await db.exec(migration6)
  const has7 = await db.query<{ r: string | null }>(`select to_regprocedure('public.delete_shift_report(date,text)') as r`)
  if (!has7.rows[0].r) await db.exec(migration7)
  const has8 = await db.query<{ r: string | null }>(`select to_regclass('public.shift_floats') as r`)
  if (!has8.rows[0].r) await db.exec(migration8)
  const has9 = await db.query<{ r: string | null }>(`select to_regprocedure('public.assign_unnamed_repayment(uuid,jsonb)') as r`)
  if (!has9.rows[0].r) await db.exec(migration9)
  const has10 = await db.query<{ r: string | null }>(`select to_regclass('public.shift_handovers') as r`)
  if (!has10.rows[0].r) await db.exec(migration10)
  const has13 = await db.query<{ n: string }>(`select is_nullable as n from information_schema.columns where table_schema='public' and table_name='debt_payments' and column_name='method'`)
  if (has13.rows[0]?.n === 'NO') await db.exec(migration13)
  mode.offline = true
  mode.importBackup = importBackup
  return db
}

let queue: Promise<unknown> = Promise.resolve()
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const p = queue.then(fn, fn)
  queue = p.catch(() => {})
  return p
}

// PostgREST сияқты JSON нәтиже (Date, bigint → мәтін/сан)
const plain = (rows: unknown) => JSON.parse(JSON.stringify(rows, (_, v) => (typeof v === 'bigint' ? Number(v) : v)))

async function asOwner(sql: string, params: unknown[] = []) {
  const db = await getDb()
  return serial(async () => {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub','${OWNER}',false); set role authenticated;`)
    try { return plain((await db.query(sql, params as any[])).rows) as any[] } finally { await db.exec('reset role') }
  })
}

// ---------- Сұраныс құрастырушы ----------
const EMBED: Record<string, [string, 'one' | 'many']> = { products: ['product_id', 'one'], dispensers: ['dispenser_id', 'one'], sale_payments: ['sale_id', 'many'], customers: ['customer_id', 'one'] }
const q = (s: string) => `"${s.replace(/"/g, '')}"`

function splitTop(s: string) {
  const out: string[] = []; let d = 0; let cur = ''
  for (const ch of s) {
    if (ch === '(') d++
    if (ch === ')') d--
    if (ch === ',' && d === 0) { out.push(cur); cur = '' } else cur += ch
  }
  if (cur) out.push(cur)
  return out
}

function buildSelect(sel: string) {
  return splitTop(sel || '*').map((p) => {
    p = p.trim()
    const m = /^(\w+)\((.*)\)$/.exec(p)
    if (!m) return p === '*' ? 't.*' : `t.${q(p)}`
    const [, name, cols] = m
    const [fk, kind] = EMBED[name]
    const list = cols.split(',').map((c) => q(c.trim())).join(',')
    return kind === 'one'
      ? `(select to_jsonb(x) from (select ${list} from ${name} where id = t.${q(fk)}) x) as ${q(name)}`
      : `coalesce((select jsonb_agg(to_jsonb(x)) from (select ${list} from ${name} where ${q(fk)} = t.id) x), '[]'::jsonb) as ${q(name)}`
  }).join(', ')
}

type Res = { data: any; error: { message: string; code?: string } | null }

class QB implements PromiseLike<Res> {
  private cols = '*'
  private filters: [string, string, unknown][] = []
  private orders: [string, boolean][] = []
  private lim?: number
  private op: 'select' | 'insert' | 'update' | 'upsert' = 'select'
  private payload: any
  private returning = false
  private one: 'single' | 'maybe' | null = null
  constructor(private table: string) {}
  select(cols = '*') { if (this.op === 'select') this.cols = cols; else { this.returning = true; this.cols = cols } return this }
  insert(p: any) { this.op = 'insert'; this.payload = p; return this }
  update(p: any) { this.op = 'update'; this.payload = p; return this }
  upsert(p: any) { this.op = 'upsert'; this.payload = p; return this }
  is(c: string, v: null) { this.filters.push([c, 'is', v]); return this }
  eq(c: string, v: unknown) { this.filters.push([c, '=', v]); return this }
  neq(c: string, v: unknown) { this.filters.push([c, '<>', v]); return this }
  gte(c: string, v: unknown) { this.filters.push([c, '>=', v]); return this }
  lte(c: string, v: unknown) { this.filters.push([c, '<=', v]); return this }
  order(c: string, o: { ascending?: boolean } = {}) { this.orders.push([c, o.ascending !== false]); return this }
  limit(n: number) { this.lim = n; return this }
  maybeSingle() { this.one = 'maybe'; return this }
  single() { this.one = 'single'; return this }
  then<A, B>(ok?: ((v: Res) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null) { return this.exec().then(ok, bad) }

  private where(vals: unknown[], alias: string) {
    const w = this.filters.map(([c, op, v]) => { if (op === 'is') return `${alias}${q(c)} is null`; vals.push(v); return `${alias}${q(c)} ${op} $${vals.length}` })
    return w.length ? 'where ' + w.join(' and ') : ''
  }

  private async exec(): Promise<Res> {
    try {
      let rows: any[]
      const vals: unknown[] = []
      if (this.op === 'select') {
        const order = this.orders.map(([c, asc]) => `t.${q(c)} ${asc ? 'asc' : 'desc'}`).join(', ')
        rows = await asOwner(`select ${buildSelect(this.cols)} from ${q(this.table)} t ${this.where(vals, 't.')} ${order ? 'order by ' + order : ''} ${this.lim ? 'limit ' + Number(this.lim) : ''}`, vals)
      } else if (this.op === 'insert' || this.op === 'upsert') {
        rows = []
        for (const r of Array.isArray(this.payload) ? this.payload : [this.payload]) {
          const cols = Object.keys(r)
          rows.push(...(await asOwner(`insert into ${q(this.table)} (${cols.map(q).join(',')}) values (${cols.map((_, i) => '$' + (i + 1)).join(',')}) ${this.op === 'upsert' ? `on conflict (key) do update set ${cols.filter((c) => c !== 'key').map((c) => `${q(c)} = excluded.${q(c)}`).join(', ')}` : ''} returning *`, cols.map((c) => r[c]))))
        }
        if (!this.returning) return { data: null, error: null }
      } else {
        const sets = Object.keys(this.payload).map((c) => { vals.push(this.payload[c]); return `${q(c)} = $${vals.length}` })
        rows = await asOwner(`update ${q(this.table)} set ${sets.join(', ')} ${this.where(vals, '')} returning *`, vals)
        if (!this.returning) return { data: null, error: null }
      }
      if (this.one) {
        if (rows.length === 1) return { data: rows[0], error: null }
        if (rows.length === 0 && this.one === 'maybe') return { data: null, error: null }
        return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' } }
      }
      return { data: rows, error: null }
    } catch (e) {
      return { data: null, error: { message: (e as Error).message } }
    }
  }
}

const metaCache = new Map<string, { names: string[]; types: string[] }>()
async function rpc(fn: string, args: Record<string, unknown> = {}): Promise<Res> {
  try {
    const db = await getDb()
    let meta = metaCache.get(fn)
    if (!meta) {
      const m = await db.query<{ names: string[]; types: number[] }>(`select p.proargnames names, p.proargtypes::oid[] types from pg_proc p where p.proname=$1 and p.pronamespace='public'::regnamespace`, [fn])
      if (!m.rows[0]) return { data: null, error: { message: `function ${fn} not found` } }
      const t = await db.query<{ oid: number; typname: string }>(`select oid, typname from pg_type where oid = any($1::oid[])`, [m.rows[0].types])
      const tn = Object.fromEntries(t.rows.map((r) => [r.oid, r.typname]))
      meta = { names: (m.rows[0].names ?? []).slice(0, m.rows[0].types.length), types: m.rows[0].types.map((o) => tn[o]) }
      metaCache.set(fn, meta)
    }
    const vals: unknown[] = []; const parts: string[] = []
    for (const k of Object.keys(args)) {
      const i = meta.names.indexOf(k)
      if (i < 0) return { data: null, error: { message: `Could not find the function ${fn} with argument ${k}` } }
      const t = meta.types[i]; const v = args[k]
      vals.push(v === null || v === undefined ? null : t === 'jsonb' || t === 'json' ? JSON.stringify(v) : String(v))
      parts.push(`${k} => $${vals.length}::${t}`)
    }
    const rows = await asOwner(`select * from public.${fn}(${parts.join(', ')}) as r`, vals)
    if (!rows[0]) return { data: null, error: null }
    const cols = Object.keys(rows[0])
    if (cols.length === 1 && cols[0] === 'r') return { data: rows.length === 1 ? rows[0].r : rows.map((r) => r.r), error: null }
    return { data: rows, error: null }
  } catch (e) {
    return { data: null, error: { message: (e as Error).message } }
  }
}

// ---------- Кіру (жергілікті құпиясөз) ----------
async function hash(password: string, salt: string): Promise<string> {
  const enc = new TextEncoder().encode(salt + '|' + password)
  if (globalThis.crypto?.subtle) {
    const key = await crypto.subtle.importKey('raw', enc, 'PBKDF2', false, ['deriveBits'])
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100000 }, key, 256)
    return Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, '0')).join('')
  }
  let h = 5381; for (const b of enc) h = ((h * 33) ^ b) >>> 0
  return 'weak' + h.toString(16)
}
const randSalt = () => Array.from(crypto.getRandomValues(new Uint8Array(16))).map((b) => b.toString(16).padStart(2, '0')).join('')

export const hasOwner = () => !!localStorage.getItem(CRED_KEY)
export const hasSession = () => !!localStorage.getItem(SESSION_KEY) && hasOwner()
/** Биометриялық тексеруден кейін сессияны ашу */
export const unlockSession = () => localStorage.setItem(SESSION_KEY, '1')
const listeners = new Set<(ev: string) => void>()
const emit = (ev: string) => listeners.forEach((l) => l(ev))
const user = () => ({ id: OWNER, email: JSON.parse(localStorage.getItem(CRED_KEY) || '{}').login ?? 'owner' })

export async function setupOwner(login: string, password: string) {
  const salt = randSalt()
  localStorage.setItem(CRED_KEY, JSON.stringify({ login: login.trim().toLowerCase(), salt, hash: await hash(password, salt) }))
  localStorage.setItem(SESSION_KEY, '1')
}

const auth = {
  async getUser() { return { data: { user: localStorage.getItem(SESSION_KEY) && hasOwner() ? user() : null }, error: null } },
  async signInWithPassword({ email, password }: { email: string; password: string }) {
    const c = JSON.parse(localStorage.getItem(CRED_KEY) || 'null')
    if (!c || c.login !== email.trim().toLowerCase() || (await hash(password, c.salt)) !== c.hash) return { data: { user: null }, error: { message: 'Invalid login credentials' } }
    localStorage.setItem(SESSION_KEY, '1')
    return { data: { user: user() }, error: null }
  },
  async signOut() { localStorage.removeItem(SESSION_KEY); emit('SIGNED_OUT'); return { error: null } },
  async updateUser({ password }: { password: string }) {
    const c = JSON.parse(localStorage.getItem(CRED_KEY) || '{}')
    if (password.length < 8) return { data: null, error: { message: 'Password should be at least 8 characters' } }
    const salt = randSalt()
    localStorage.setItem(CRED_KEY, JSON.stringify({ ...c, salt, hash: await hash(password, salt) }))
    return { data: { user: user() }, error: null }
  },
  onAuthStateChange(cb: (ev: string) => void) {
    listeners.add(cb)
    return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } }
  },
}

export function sb() {
  return { from: (t: string) => new QB(t), rpc: (fn: string, args?: Record<string, unknown>) => rpc(fn, args), auth }
}

// ---------- Деректерді импорттау (басқа құрылғыдан келген көшірме) ----------
const TABLES = ['shift_handovers', 'shift_floats', 'stock_checks', 'shifts', 'day_closures', 'app_settings', 'audit_logs', 'cash_transactions', 'debt_payments', 'customer_debts', 'inventory_movements', 'inventory', 'purchases', 'sale_payments', 'sales', 'customers', 'dispenser_readings', 'dispensers', 'products']

export async function importBackup(data: unknown) {
  const b = data as Record<string, unknown[]>
  if (!b || typeof b !== 'object' || !Array.isArray(b.products) || !Array.isArray(b.sales) || !Array.isArray(b.customers)) {
    throw new Error('Бұл AZS CONTROL көшірме файлы емес')
  }
  const db = await getDb()
  await serial(async () => {
    await db.exec('reset role')
    await db.transaction(async (tx) => {
      await tx.exec('set local session_replication_role = replica')
      await tx.exec(`truncate ${TABLES.map((t) => 'public.' + t).join(', ')} restart identity cascade`)
      for (const t of [...TABLES].reverse()) {
        const rows = b[t]
        if (!Array.isArray(rows) || rows.length === 0) continue
        const cols = (await tx.query<{ column_name: string }>(`select column_name from information_schema.columns where table_schema='public' and table_name=$1 and is_generated='NEVER' order by ordinal_position`, [t])).rows.map((r) => q(r.column_name)).join(',')
        await tx.query(`insert into public.${t} (${cols}) ${t === 'audit_logs' ? 'overriding system value' : ''} select ${cols} from jsonb_populate_recordset(null::public.${t}, $1::jsonb)`, [JSON.stringify(rows)])
      }
      await tx.exec(`insert into public.app_settings (key, value) values ('overdue_days','30'),('monthly_goal','0'),('lock_minutes','5') on conflict (key) do nothing`)
      await tx.exec(`select setval(pg_get_serial_sequence('public.audit_logs','id'), greatest((select coalesce(max(id),0) from public.audit_logs), 1))`)
    })
    await db.syncToFs()
  })
}
