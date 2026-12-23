export type Product = {
  id: string; code: string; name: string; kind: 'fuel' | 'oil'; brand: string | null; unit: string
  sell_price: number; purchase_price: number; cost_price: number; min_stock: number
  is_active: boolean; sort_order: number
}
export type Dispenser = {
  id: string; number: number; name: string; product_id: string
  meter_start: number; meter_last: number; is_active: boolean
}
export type Inventory = {
  product_id: string; opening_qty: number; received_qty: number; sold_qty: number
  adjustment_qty: number; balance: number
}
export type ProductStat = {
  product_id: string; code: string; name: string; kind: 'fuel' | 'oil'
  liters: number; revenue: number; cogs: number; profit: number; purchased_liters: number; purchased_total: number
}
export type DispenserStat = {
  dispenser_id: string; number: number; name: string; product_id: string
  liters: number; revenue: number; cogs: number; profit: number; meter_liters: number
}
export type Summary = {
  revenue: number; liters: number; cogs: number; cash: number; card: number; debt_sales: number
  gross_profit: number; other_income: number; expenses: number; expenses_by_category: Record<string, number>
  net_profit: number; purchases_total: number; purchases_liters: number
  debt_repaid: number; debt_repaid_cash: number; debt_repaid_card: number; advances?: number
  by_product: ProductStat[]; by_dispenser: DispenserStat[]
}
export type SeriesPoint = {
  bucket: string; revenue: number; cogs: number; liters: number; cash: number; card: number
  debt_sales: number; expenses: number; other_income: number; debt_repaid: number
}
export type SaleRow = {
  id: string; sale_date: string; product_id: string; dispenser_id: string | null
  liters: number; price: number; total: number; cost_price: number
  customer_id: string | null; customer_name: string | null; note: string | null; created_at: string
  products: { name: string; kind: string } | null
  dispensers: { number: number; name: string } | null
  sale_payments: { method: 'cash' | 'card' | 'debt'; amount: number }[]
}
export type Expense = {
  id: string; title: string; amount: number; expense_date: string; category: string; method: 'cash' | 'card'; note: string | null
}
export type Income = { id: string; tx_date: string; amount: number; method: 'cash' | 'card'; title: string | null; note: string | null }
export type Purchase = {
  id: string; purchase_date: string; product_id: string; liters: number; unit_price: number; total: number
  supplier: string | null; note: string | null; products: { name: string } | null
}
export type Movement = {
  id: string; product_id: string; mv_date: string; type: string; qty: number; note: string | null; created_at: string
  products: { name: string } | null
}
export type Reading = {
  id: string; dispenser_id: string; reading_date: string; start_reading: number; end_reading: number
  liters: number; note: string | null; created_at: string
}
