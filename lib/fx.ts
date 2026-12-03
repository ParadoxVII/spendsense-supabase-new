// Currency conversion using Frankfurter (https://frankfurter.dev): free, no
// API key, European Central Bank reference rates published on business days.
//
// Transactions are converted at the rate of their own date (the previous
// business day's rate on weekends/holidays). Balances are converted at the
// latest rate, i.e. "what is it worth today".

const API = "https://api.frankfurter.dev/v1"

/** Currencies Frankfurter (ECB) publishes rates for. */
export const CURRENCIES: Record<string, string> = {
  AUD: "Australian Dollar",
  BRL: "Brazilian Real",
  CAD: "Canadian Dollar",
  CHF: "Swiss Franc",
  CNY: "Chinese Yuan",
  CZK: "Czech Koruna",
  DKK: "Danish Krone",
  EUR: "Euro",
  GBP: "British Pound",
  HKD: "Hong Kong Dollar",
  HUF: "Hungarian Forint",
  IDR: "Indonesian Rupiah",
  ILS: "Israeli New Shekel",
  INR: "Indian Rupee",
  ISK: "Icelandic Króna",
  JPY: "Japanese Yen",
  KRW: "South Korean Won",
  MXN: "Mexican Peso",
  MYR: "Malaysian Ringgit",
  NOK: "Norwegian Krone",
  NZD: "New Zealand Dollar",
  PHP: "Philippine Peso",
  PLN: "Polish Złoty",
  RON: "Romanian Leu",
  SEK: "Swedish Krona",
  SGD: "Singapore Dollar",
  THB: "Thai Baht",
  TRY: "Turkish Lira",
  USD: "US Dollar",
  ZAR: "South African Rand",
}

export const isSupportedCurrency = (code: string): boolean => code in CURRENCIES

/** Sorted [date, rate] pairs for one currency pair. */
export type RateSeries = [string, number][]

export type Fetcher = (url: string, init?: RequestInit & { next?: { revalidate?: number } }) => Promise<Response>

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

/**
 * Daily rates to convert `from` into `to` for every date in [start, end].
 * Starts a week early so a Monday-after-holiday still finds a rate.
 */
export async function fetchRateSeries(
  from: string,
  to: string,
  start: string,
  end: string,
  fetcher: Fetcher = fetch,
): Promise<RateSeries> {
  if (from === to) return []
  const rangeStart = addDays(start, -7)
  const rangeEnd = end > today() ? today() : end
  const historical = rangeEnd < addDays(today(), -7)
  const res = await fetcher(`${API}/${rangeStart}..${rangeEnd}?base=${from}&symbols=${to}`, {
    // Past rates never change; recent ones can still be revised/published.
    next: { revalidate: historical ? 60 * 60 * 24 * 30 : 60 * 60 * 6 },
  })
  if (!res.ok) throw new Error(`Exchange rates unavailable (${res.status})`)
  const body = (await res.json()) as { rates?: Record<string, Record<string, number>> }
  return Object.entries(body.rates ?? {})
    .map(([date, rates]) => [date, rates[to]] as [string, number])
    .filter(([, rate]) => typeof rate === "number")
    .sort(([a], [b]) => a.localeCompare(b))
}

export async function fetchLatestRate(from: string, to: string, fetcher: Fetcher = fetch): Promise<number> {
  if (from === to) return 1
  const res = await fetcher(`${API}/latest?base=${from}&symbols=${to}`, { next: { revalidate: 60 * 60 * 6 } })
  if (!res.ok) throw new Error(`Exchange rates unavailable (${res.status})`)
  const body = (await res.json()) as { rates?: Record<string, number> }
  const rate = body.rates?.[to]
  if (typeof rate !== "number") throw new Error(`No rate for ${from}→${to}`)
  return rate
}

/** Rate on `date`, or the closest earlier published rate. */
export function rateOn(series: RateSeries, date: string): number | undefined {
  let lo = 0
  let hi = series.length - 1
  let found: number | undefined
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (series[mid][0] <= date) {
      found = series[mid][1]
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  // Before the first known rate: use the earliest one rather than nothing.
  return found ?? series[0]?.[1]
}

export interface Converter {
  home: string
  /** Convert an amount on a date; undefined if no rate is known. */
  convert(amount: number, currency: string, date: string): number | undefined
  /** Convert at today's rate (for balances). */
  convertLatest(amount: number, currency: string): number | undefined
  /** Currencies we couldn't get rates for. */
  missing: string[]
}

/**
 * Builds a converter for everything the dashboard needs in one go: one
 * request per foreign currency for the transaction date range, plus one for
 * today's rate.
 */
export async function buildConverter(
  home: string,
  needs: { currency: string; minDate: string; maxDate: string }[],
  fetcher: Fetcher = fetch,
): Promise<Converter> {
  const series = new Map<string, RateSeries>()
  const latest = new Map<string, number>()
  const missing: string[] = []

  await Promise.all(
    needs
      .filter((n) => n.currency !== home)
      .map(async (n) => {
        try {
          const [s, l] = await Promise.all([
            fetchRateSeries(n.currency, home, n.minDate, n.maxDate, fetcher),
            fetchLatestRate(n.currency, home, fetcher),
          ])
          series.set(n.currency, s)
          latest.set(n.currency, l)
        } catch {
          missing.push(n.currency)
        }
      }),
  )

  return {
    home,
    missing,
    convert(amount, currency, date) {
      if (currency === home) return amount
      const s = series.get(currency)
      const rate = s ? rateOn(s, date) : undefined
      return rate === undefined ? undefined : amount * rate
    },
    convertLatest(amount, currency) {
      if (currency === home) return amount
      const rate = latest.get(currency)
      return rate === undefined ? undefined : amount * rate
    },
  }
}

export function formatMoney(amount: number, currency: string, opts: { signDisplay?: "auto" | "always" | "exceptZero"; compact?: boolean } = {}): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    signDisplay: opts.signDisplay ?? "auto",
    notation: opts.compact ? "compact" : "standard",
    maximumFractionDigits: opts.compact ? 1 : 2,
    minimumFractionDigits: opts.compact ? 0 : 2,
  }).format(amount)
}
