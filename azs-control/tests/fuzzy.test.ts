import { describe, it, expect } from 'vitest'
import { fold, matchScore, rankCustomers, exactMatch } from '../src/lib/fuzzy'
import { searchCustomers, type DebtRow } from '../src/lib/calc'

const C = (id: string, full_name: string, phone: string | null = null, car: string | null = null) => ({ id, full_name, phone, car_number: car })
const pool = [C('1', 'Ербол Күндік', '+7 701 123 45 67', '123 ABC 02'), C('2', 'Бақыт Сәкенұлы'), C('3', 'Айгүл Нұрланқызы'), C('4', 'Серік Жақсыбеков'), C('5', 'Ерболат Қалиев')]

describe('аты-жөнді еркін іздеу', () => {
  it('қазақ/орыс әріптері мен латын әріптері біріктіріледі', () => {
    expect(fold('Қүндүк')).toBe(fold('Кундук'))
    expect(fold('Ербол')).toBe(fold('Epбoл')) // латын p, o
    expect(fold('  Бақыт-  Сәкен ұлы ')).toBe('бакит сакен ули')
  })
  it('әріп қатесі бар атты табады', () => {
    expect(rankCustomers(pool, 'Ербул Кундик')[0].id).toBe('1')
    expect(rankCustomers(pool, 'Бакыт')[0].id).toBe('2')
    expect(rankCustomers(pool, 'Сәкенулы Бақыт')[0].id).toBe('2') // аты мен әкесінің аты ауысқан
    expect(rankCustomers(pool, 'Жаксибеков')[0].id).toBe('4')
  })
  it('аттың басы, бір бөлігі, телефон және көлік нөмірі бойынша табады', () => {
    expect(rankCustomers(pool, 'Айг')[0].id).toBe('3')
    expect(rankCustomers(pool, '8 701 123')[0].id).toBe('1')
    expect(rankCustomers(pool, 'abc 02')[0].id).toBe('1')
  })
  it('ұқсамайтын атты таппайды', () => {
    expect(rankCustomers(pool, 'Мұрат Төлеген')).toHaveLength(0)
    expect(matchScore(pool[0], 'Қ')).toBe(0)
  })
  it('дәл сәйкес тек біреу болғанда ғана автоматты таңдалады', () => {
    expect(exactMatch(pool, 'ербол күндік')?.id).toBe('1')
    expect(exactMatch(pool, 'Ербол')).toBeNull() // толық емес, ауытқитын жоқ
    expect(exactMatch([...pool, C('9', 'Ербол Күндік')], 'Ербол Күндік')).toBeNull() // екі бірдей ат
  })
  it('қарыздар бетіндегі іздеу қатесі бар атты да табады', () => {
    const rows = pool.map((p) => ({ ...p, total_debt: 0, total_paid: 0, balance: 0, liters: 0, last_debt_date: null, last_payment_date: null })) as unknown as DebtRow[]
    expect(searchCustomers(rows, 'Ербол').length).toBeGreaterThan(0) // қатаң іздеу бұрынғыдай
    expect(searchCustomers(rows, 'Ербул кундик')[0].id).toBe('1') // қатаң іздеу таппағанда
    expect(searchCustomers(rows, '')).toHaveLength(rows.length)
  })
})
