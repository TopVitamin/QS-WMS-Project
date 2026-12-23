import { describe, expect, it } from 'vitest'
import { convertMoney, formatMoney, sumMoney } from './format'

const plain = (s: string) => s.replace(/\s/g, ' ')

describe('多币别', () => {
  it('用三位代码区分同符号币别，日元没有小数', () => {
    expect(plain(formatMoney({ amount: 12.5, currency: 'HKD' }, 'en-US'))).toBe('HKD 12.50')
    expect(plain(formatMoney({ amount: 1500, currency: 'JPY' }, 'en-US'))).toBe('JPY 1,500')
    expect(plain(formatMoney({ amount: 1234.5, currency: 'EUR' }, 'de-DE'))).toBe('1.234,50 EUR')
  })
  it('不同币别分开合计', () => {
    expect(
      sumMoney([
        { value: { amount: 10, currency: 'USD' }, qty: 2 },
        { value: { amount: 5, currency: 'EUR' }, qty: 1 },
        { value: { amount: 1, currency: 'USD' }, qty: 3 },
        { value: undefined, qty: 9 },
      ]),
    ).toEqual([
      { currency: 'USD', amount: 23 },
      { currency: 'EUR', amount: 5 },
    ])
  })
  it('同币别不折算', () => {
    const m = { amount: 1, currency: 'EUR' as const }
    expect(convertMoney(m, 'EUR')).toBe(m)
  })
})
