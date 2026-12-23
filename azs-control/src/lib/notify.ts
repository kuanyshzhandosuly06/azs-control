import { fmtMoney } from './format'

/** Қазақстан нөмірін халықаралық пішімге (7701…) келтіру */
export function waPhone(phone: string | null | undefined): string | null {
  const d = (phone ?? '').replace(/\D+/g, '')
  if (d.length === 11 && (d[0] === '7' || d[0] === '8')) return '7' + d.slice(1)
  if (d.length === 10) return '7' + d
  return null
}

/** WhatsApp сілтемесі: қарыз туралы дайын хабарлама */
export function debtReminderLink(name: string, phone: string | null, balance: number): string | null {
  const p = waPhone(phone)
  if (!p) return null
  const text = `Сәлеметсіз бе, ${name}! Жанармай бекетіндегі қарызыңыз: ${fmtMoney(balance)}. Төлем жасауыңызды сұраймыз. Рақмет!`
  return `https://wa.me/${p}?text=${encodeURIComponent(text)}`
}
