import { describe, expect, it } from 'vitest'
import { formatCurrency } from '@/utils/currency'

describe('Currency formatting', () => {
  it('formats INR amounts in Crores and Lakhs', () => {
    expect(formatCurrency(100000000, 'INR')).toBe('₹10 Cr')
    expect(formatCurrency(2500000, 'INR')).toBe('₹25 L')
    expect(formatCurrency(550000, 'INR')).toBe('₹5.5 L')
  })

  it('formats USD amounts cleanly', () => {
    expect(formatCurrency(250000, 'USD')).toBe('$250,000')
  })
})
