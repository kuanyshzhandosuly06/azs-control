// Жергілікті тексеруге арналған шағын Supabase (Auth + PostgREST) имитациясы.
// Нақты миграцияны PGlite-та жүргізеді, сондықтан RLS, RPC және есептеулер нағыз.
import http from 'node:http'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { PGlite, types } from '@electric-sql/pglite'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OWNER = '11111111-1111-1111-1111-111111111111'
const PORT = Number(process.env.PORT || 54321)
const db = new PGlite({ parsers: { [types.DATE]: (v) => v, [types.NUMERIC]: (v) => Number(v) } })
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth; create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
`)
await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/0001_init.sql'), 'utf8'))
await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/0002_features.sql'), 'utf8'))
await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/0003_debt_batch.sql'), 'utf8'))
await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/0004_advance.sql'), 'utf8'))
await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/0005_day_report.sql'), 'utf8'))
await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/0006_day_report_v2.sql'), 'utf8'))
await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/0007_shift_reports.sql'), 'utf8'))
await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/0008_shift_cash.sql'), 'utf8'))
await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/0009_unnamed_repay.sql'), 'utf8'))
await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/0010_handover.sql'), 'utf8'))
await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/0011_import_backup.sql'), 'utf8'))
await db.exec(`insert into auth.users (id, email) values ('${OWNER}','admin@azs.local')`)
await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/0012_lockdown.sql'), 'utf8'))
await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/0013_repay_method_later.sql'), 'utf8'))
await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/0014_users.sql'), 'utf8'))
await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/0015_kaspi.sql'), 'utf8'))

let queue = Promise.resolve()
const serial = (fn) => (queue = queue.then(fn, fn))

async function asOwner(sql, params = []) {
  return serial(async () => {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub','${OWNER}',false); set role authenticated;`)
    try {
      return (await db.query(sql, params)).rows
    } finally {
      await db.exec('reset role')
    }
  })
}

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const jwt = () =>
  `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: OWNER, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 86400 * 30, email: 'admin@azs.local' })}.sig`
const user = { id: OWNER, aud: 'authenticated', role: 'authenticated', email: 'admin@azs.local', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() }
const session = () => ({ access_token: jwt(), token_type: 'bearer', expires_in: 86400 * 30, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, refresh_token: 'r', user })

// embed: аты -> [fk баған, көп/бір]
const EMBED = { products: ['product_id', 'one'], dispensers: ['dispenser_id', 'one'], sale_payments: ['sale_id', 'many'], customers: ['customer_id', 'one'] }
const q = (s) => `"${s}"`

function splitTop(s) {
  const out = []
  let d = 0
  let cur = ''
  for (const ch of s) {
    if (ch === '(') d++
    if (ch === ')') d--
    if (ch === ',' && d === 0) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  if (cur) out.push(cur)
  return out
}

function buildSelect(table, sel) {
  const parts = splitTop(sel || '*').map((p) => {
    const m = /^(\w+)\((.*)\)$/.exec(p)
    if (!m) return p === '*' ? 't.*' : `t.${q(p)}`
    const [, name, cols] = m
    const [fk, kind] = EMBED[name]
    const colList = cols.split(',').map((c) => q(c)).join(',')
    if (kind === 'one') return `(select to_jsonb(x) from (select ${colList} from ${name} where id = t.${q(fk)}) x) as ${q(name)}`
    return `coalesce((select jsonb_agg(to_jsonb(x)) from (select ${colList} from ${name} where ${q(fk)} = t.id) x), '[]'::jsonb) as ${q(name)}`
  })
  return parts.join(', ')
}

function buildWhere(params, vals, alias = 't.') {
  const w = []
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue
    const m = /^(eq|neq|gte|lte|gt|lt)\.(.*)$/.exec(v)
    if (!m) continue
    const op = { eq: '=', neq: '<>', gte: '>=', lte: '<=', gt: '>', lt: '<' }[m[1]]
    vals.push(m[2])
    w.push(`${alias}${q(k)} ${op} $${vals.length}`)
  }
  return w.length ? 'where ' + w.join(' and ') : ''
}

async function rpc(fn, args) {
  const meta = (await db.query(`select p.proargnames names, p.proargtypes::oid[] types from pg_proc p where p.proname=$1 and p.pronamespace='public'::regnamespace`, [fn])).rows[0]
  if (!meta) return { status: 404, body: { message: `function ${fn} not found` } }
  const types = (await db.query(`select oid, typname from pg_type where oid = any($1::oid[])`, [meta.types])).rows
  const tn = Object.fromEntries(types.map((t) => [t.oid, t.typname]))
  const names = (meta.names ?? []).slice(0, meta.types.length)
  const vals = []
  const parts = []
  for (const k of Object.keys(args || {})) {
    const i = names.indexOf(k)
    if (i < 0) return { status: 400, body: { message: `Could not find the function ${fn} with argument ${k}` } }
    const t = tn[meta.types[i]]
    const v = args[k]
    vals.push(v === null ? null : t === 'jsonb' || t === 'json' ? JSON.stringify(v) : String(v))
    parts.push(`${k} => $${vals.length}::${t}`)
  }
  try {
    const rows = await asOwner(`select * from public.${fn}(${parts.join(', ')}) as r`, vals)
    const first = rows[0]
    if (!first) return { status: 200, body: null }
    const cols = Object.keys(first)
    if (cols.length === 1 && cols[0] === 'r') return { status: 200, body: rows.length === 1 ? first.r : rows.map((r) => r.r) }
    return { status: 200, body: rows }
  } catch (e) {
    return { status: 400, body: { message: e.message, code: 'P0001' } }
  }
}

const server = http.createServer(async (req, res) => {
  const cors = {
    'access-control-allow-origin': req.headers.origin || '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': '*',
    'access-control-allow-credentials': 'true',
    'access-control-expose-headers': '*',
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors)
    return res.end()
  }
  const url = new URL(req.url, `http://localhost:${PORT}`)
  let raw = ''
  for await (const c of req) raw += c
  const body = raw ? JSON.parse(raw) : null
  const send = (status, obj) => {
    res.writeHead(status, { 'content-type': 'application/json', ...cors })
    res.end(obj === undefined ? '' : JSON.stringify(obj))
  }
  const wantsObject = (req.headers.accept || '').includes('vnd.pgrst.object')
  try {
    if (url.pathname === '/auth/v1/token') {
      if (body?.password === 'wrong') return send(400, { error: 'invalid_grant', error_description: 'Invalid login credentials', message: 'Invalid login credentials' })
      return send(200, session())
    }
    if (url.pathname === '/auth/v1/user') return send(200, user)
    if (url.pathname === '/auth/v1/logout') return send(204)
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const r = await rpc(url.pathname.split('/').pop(), body || {})
      return send(r.status, r.body)
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').pop()
      const params = [...url.searchParams.entries()]
      const sel = url.searchParams.get('select')
      if (req.method === 'GET') {
        const vals = []
        const where = buildWhere(params, vals)
        const order = (url.searchParams.get('order') || '')
          .split(',')
          .filter(Boolean)
          .map((o) => {
            const [c, d] = o.split('.')
            return `t.${q(c)} ${d === 'desc' ? 'desc' : 'asc'}`
          })
          .join(', ')
        const limit = url.searchParams.get('limit')
        const sql = `select ${buildSelect(table, sel)} from ${table} t ${where} ${order ? 'order by ' + order : ''} ${limit ? 'limit ' + Number(limit) : ''}`
        const rows = await asOwner(sql, vals)
        if (wantsObject) {
          if (rows.length === 0) return send(406, { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' })
          return send(200, rows[0])
        }
        return send(200, rows)
      }
      if (req.method === 'POST') {
        const rowsIn = Array.isArray(body) ? body : [body]
        const out = []
        for (const r of rowsIn) {
          const cols = Object.keys(r)
          out.push(...(await asOwner(`insert into ${table} (${cols.map(q).join(',')}) values (${cols.map((_, i) => '$' + (i + 1)).join(',')}) returning *`, cols.map((c) => r[c]))))
        }
        if (!(req.headers.prefer || '').includes('return=representation')) return send(201)
        return send(201, wantsObject ? out[0] : out)
      }
      if (req.method === 'PATCH') {
        const vals = []
        const sets = Object.keys(body).map((c) => {
          vals.push(body[c])
          return `${q(c)} = $${vals.length}`
        })
        const where = buildWhere(params, vals, '')
        await asOwner(`update ${table} set ${sets.join(', ')} ${where}`, vals)
        return send(204)
      }
    }
    send(404, { message: 'not found ' + url.pathname })
  } catch (e) {
    send(400, { message: e.message, code: 'ERR' })
  }
})
server.listen(PORT, () => console.log('mock supabase on', PORT))
