import { sb } from './supabase/client'
import type { Dispenser, Inventory, Product, Summary, SeriesPoint } from './types'
import type { DebtRow } from './calc'

/** Қателерді қазақшаға аудару */
export function kzError(msg: string): string {
  const m = msg || ''
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Интернет байланысы жоқ немесе сервер жауап бермейді. Қайта көріңіз'
  if (/JWT|expired|not authenticated/i.test(m)) return 'Сессия аяқталды. Жүйеге қайта кіріңіз'
  if (/row-level security|permission denied/i.test(m)) return 'Рұқсат жоқ: бұл әрекетті тек бекет иесі орындай алады'
  if (/violates foreign key/i.test(m)) return 'Бұл жазба басқа деректермен байланысты, сондықтан жою мүмкін емес'
  if (/violates check constraint/i.test(m)) return 'Енгізілген мәндер дұрыс емес. Сандарды тексеріңіз'
  if (/duplicate key/i.test(m)) return 'Мұндай жазба бұрыннан бар'
  if (/Invalid login credentials/i.test(m)) return 'Логин немесе құпиясөз қате'
  if (/Password should be at least/i.test(m)) return 'Құпиясөз кемінде 8 таңбадан тұруы керек'
  if (/same password/i.test(m)) return 'Жаңа құпиясөз ескісімен бірдей болмауы керек'
  return m
}

export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await sb().rpc(fn, args)
  if (error) throw new Error(kzError(error.message))
  return data as T
}

async function must<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p
  if (error) throw new Error(kzError(error.message))
  return data as T
}

const n = (v: unknown) => Number(v ?? 0)

export async function getProducts(): Promise<Product[]> {
  const rows = await must(sb().from('products').select('*').order('sort_order').order('name'))
  return rows.map((r: any) => ({ ...r, sell_price: n(r.sell_price), purchase_price: n(r.purchase_price), cost_price: n(r.cost_price), min_stock: n(r.min_stock) }))
}
export async function getDispensers(): Promise<Dispenser[]> {
  const rows = await must(sb().from('dispensers').select('*').order('number'))
  return rows.map((r: any) => ({ ...r, meter_start: n(r.meter_start), meter_last: n(r.meter_last) }))
}
export async function getInventory(): Promise<Inventory[]> {
  const rows = await must(sb().from('inventory').select('*'))
  return rows.map((r: any) => ({ product_id: r.product_id, opening_qty: n(r.opening_qty), received_qty: n(r.received_qty), sold_qty: n(r.sold_qty), adjustment_qty: n(r.adjustment_qty), balance: n(r.balance) }))
}

export const getSummary = (from: string, to: string) => rpc<Summary>('report_summary', { p_from: from, p_to: to })

export async function getSeries(from: string, to: string, bucket: 'day' | 'month' | 'year'): Promise<SeriesPoint[]> {
  const rows = await rpc<any[]>('report_series', { p_from: from, p_to: to, p_bucket: bucket })
  return rows.map((r) => ({ bucket: String(r.bucket).slice(0, 10), revenue: n(r.revenue), cogs: n(r.cogs), liters: n(r.liters), cash: n(r.cash), card: n(r.card), debt_sales: n(r.debt_sales), expenses: n(r.expenses), other_income: n(r.other_income), debt_repaid: n(r.debt_repaid) }))
}

export async function getStockAsOf(date: string): Promise<Record<string, number>> {
  const rows = await rpc<{ product_id: string; balance: number }[]>('stock_as_of', { p_date: date })
  return Object.fromEntries(rows.map((r) => [r.product_id, n(r.balance)]))
}

export const getDebtAsOf = async (date: string) => n(await rpc<number>('debt_as_of', { p_date: date }))

export async function getCustomerBalances(): Promise<DebtRow[]> {
  const rows = await must(sb().from('customer_balances').select('*').limit(10000))
  return rows.map((r: any) => ({ ...r, total_debt: n(r.total_debt), total_paid: n(r.total_paid), balance: n(r.balance), liters: n(r.liters), oldest_unpaid_date: r.oldest_unpaid_date ? String(r.oldest_unpaid_date).slice(0, 10) : null }))
}
