// Small, dependency-free helpers shared by the statement parsers.
// All money arithmetic is done in integer minor units (pence/cents) to
// avoid floating point drift when summing hundreds of rows.

export const toCents = (amount: number): number => Math.round(amount * 100)
export const fromCents = (cents: number): number => cents / 100

export function sumCents(amounts: number[]): number {
  return amounts.reduce((acc, a) => acc + toCents(a), 0)
}

/**
 * Parse "1,234.56", "£1,234.56", "-£12.00", "£-12.00", "−£3.10" (unicode
 * minus) or European "9,99" (when `decimalComma` is set). Returns null when
 * the string is not a number.
 */
export function parseAmount(raw: string, { decimalComma = false } = {}): number | null {
  let s = raw.trim().replace(/[−–—]/g, "-").replace(/\s/g, "")
  const negative = /^-|^[^\d]*-/.test(s)
  s = s.replace(/[^\d.,]/g, "")
  if (!s) return null
  if (decimalComma) {
    s = s.replace(/\./g, "").replace(",", ".")
  } else {
    s = s.replace(/,/g, "")
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const value = Number(s)
  return negative ? -value : value
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
}

export function monthNumber(name: string): number | null {
  return MONTHS[name.slice(0, 3).toLowerCase()] ?? null
}

export function isoDate(year: number, month: number, day: number): string | null {
  const d = new Date(Date.UTC(year, month - 1, day))
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null
  return d.toISOString().slice(0, 10)
}

/** "01 Sep 2025" / "1 September 2025" -> "2025-09-01" */
export function parseDayMonthYear(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/)
  if (!m) return null
  const month = monthNumber(m[2])
  return month ? isoDate(Number(m[3]), month, Number(m[1])) : null
}

export function cleanDescription(raw: string): string {
  return raw.replace(/\s+/g, " ").trim()
}

// Currency names that appear in statements' foreign-transaction details.
const CURRENCY_NAMES: Record<string, string> = {
  euro: "EUR",
  "european union euro": "EUR",
  "us dollar": "USD",
  "united states dollar": "USD",
  "pound sterling": "GBP",
  "british pound": "GBP",
  "swiss franc": "CHF",
  "japanese yen": "JPY",
  "canadian dollar": "CAD",
  "australian dollar": "AUD",
  "mexican peso": "MXN",
  "danish krone": "DKK",
  "swedish krona": "SEK",
  "norwegian krone": "NOK",
  "polish zloty": "PLN",
  "czech koruna": "CZK",
  "hungarian forint": "HUF",
  "turkish lira": "TRY",
  "colombian peso": "COP",
}

export function currencyFromName(name: string): string | undefined {
  const key = name.trim().toLowerCase()
  if (/^[a-z]{3}$/.test(key)) return key.toUpperCase()
  return CURRENCY_NAMES[key]
}
