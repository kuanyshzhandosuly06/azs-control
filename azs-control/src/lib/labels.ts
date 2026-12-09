// Барлық қазақша жапсырмалар бір жерде
export type PayMethod = 'cash' | 'card' | 'debt'

export const PAY_LABEL: Record<PayMethod, string> = {
  cash: 'Қолма-қол ақша',
  card: 'Kaspi / банк картасы',
  debt: 'Қарызға сату',
}

export const REPAY_LABEL: Record<'cash' | 'card', string> = {
  cash: 'Қолма-қол',
  card: 'Kaspi / карта',
}

export const EXPENSE_CATEGORIES: Record<string, string> = {
  salary: 'Қызметкерлердің жалақысы',
  electricity: 'Электр энергиясы',
  repair: 'Жөндеу жұмыстары',
  transport: 'Тасымалдау',
  rent: 'Жалға алу',
  tax: 'Салықтар',
  other: 'Басқа шығындар',
}

export const KIND_LABEL: Record<string, string> = { fuel: 'Жанармай', oil: 'Автомай' }

export const MOVEMENT_LABEL: Record<string, string> = {
  opening: 'Бастапқы қалдық',
  purchase: 'Сатып алу (келу)',
  sale: 'Сатылым',
  adjustment: 'Түзету',
}

export const ACTION_LABEL: Record<string, string> = { INSERT: 'Қосылды', UPDATE: 'Өзгертілді', DELETE: 'Жойылды' }

export const TABLE_LABEL: Record<string, string> = {
  products: 'Өнімдер', dispensers: 'Колонкалар', dispenser_readings: 'Есептегіш', customers: 'Клиенттер',
  sales: 'Сатылым', sale_payments: 'Сатылым төлемі', purchases: 'Сатып алу', customer_debts: 'Қарыз',
  debt_payments: 'Қарыз қайтарымы', expenses: 'Шығын', cash_transactions: 'Касса',
}
