import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const OWNER = '11111111-1111-1111-1111-111111111111'
export const STRANGER = '22222222-2222-2222-2222-222222222222'

export async function makeDb() {
  const db = new PGlite()
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
  `)
  const sql = readFileSync(join(__dirname, '../supabase/migrations/0001_init.sql'), 'utf8')
  await db.exec(sql)
  await db.exec(readFileSync(join(__dirname, '../supabase/migrations/0002_features.sql'), 'utf8'))
  await db.exec(readFileSync(join(__dirname, '../supabase/migrations/0003_debt_batch.sql'), 'utf8'))
  await db.exec(readFileSync(join(__dirname, '../supabase/migrations/0004_advance.sql'), 'utf8'))
  await db.exec(readFileSync(join(__dirname, '../supabase/migrations/0005_day_report.sql'), 'utf8'))
  await db.exec(readFileSync(join(__dirname, '../supabase/migrations/0006_day_report_v2.sql'), 'utf8'))
  await db.exec(readFileSync(join(__dirname, '../supabase/migrations/0007_shift_reports.sql'), 'utf8'))
  await db.exec(readFileSync(join(__dirname, '../supabase/migrations/0008_shift_cash.sql'), 'utf8'))
  await db.exec(readFileSync(join(__dirname, '../supabase/migrations/0009_unnamed_repay.sql'), 'utf8'))
  await db.exec(readFileSync(join(__dirname, '../supabase/migrations/0010_handover.sql'), 'utf8'))
  await db.exec(readFileSync(join(__dirname, '../supabase/migrations/0011_import_backup.sql'), 'utf8'))
  await db.exec(`insert into auth.users (id, email) values ('${OWNER}','owner@azs.local'),('${STRANGER}','x@azs.local')`)
  await db.exec(readFileSync(join(__dirname, '../supabase/migrations/0012_lockdown.sql'), 'utf8'))
  await db.exec(readFileSync(join(__dirname, '../supabase/migrations/0013_repay_method_later.sql'), 'utf8'))
  await db.exec(readFileSync(join(__dirname, '../supabase/migrations/0014_users.sql'), 'utf8'))
  await db.exec(readFileSync(join(__dirname, '../supabase/migrations/0015_kaspi.sql'), 'utf8'))
  return db
}

/** Сұранысты Supabase "authenticated" рөлінде, берілген пайдаланушы атынан орындау */
export async function as<T = any>(db: PGlite, uid: string | null, sql: string, params: any[] = []): Promise<T[]> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role authenticated;`)
  try {
    const r = await db.query<T>(sql, params)
    return r.rows
  } finally {
    await db.exec('reset role')
  }
}

export const num = (v: any) => Number(v)
