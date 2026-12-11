export type CurrencyCode = 'INR' | 'USD' | 'GBP' | 'AED' | 'AUD' | string

export function formatCurrency(amount: number, currency: CurrencyCode = 'INR'): string {
  if (!Number.isFinite(amount)) return '—'
  if (currency === 'INR') {
    const abs = Math.abs(amount)
    const sign = amount < 0 ? '-' : ''
    if (abs >= 10000000) {
      const crores = abs / 10000000
      return `${sign}₹${crores % 1 === 0 ? crores.toFixed(0) : crores.toFixed(2)} Cr`
    }
    if (abs >= 100000) {
      const lakhs = abs / 100000
      return `${sign}₹${lakhs % 1 === 0 ? lakhs.toFixed(0) : lakhs.toFixed(1)} L`
    }
    return `${sign}₹${abs.toLocaleString('en-IN')}`
  }

  const symbolMap: Record<string, string> = {
    USD: '$',
    GBP: '£',
    EUR: '€',
    AED: 'AED ',
    AUD: 'A$',
  }
  const prefix = symbolMap[currency] ?? `${currency} `
  return `${prefix}${amount.toLocaleString('en-US')}`
}

export function formatExactCurrency(amount: number, currency: CurrencyCode = 'INR'): string {
  if (!Number.isFinite(amount)) return '—'
  if (currency === 'INR') {
    return `₹${amount.toLocaleString('en-IN')}`
  }
  return formatCurrency(amount, currency)
}
