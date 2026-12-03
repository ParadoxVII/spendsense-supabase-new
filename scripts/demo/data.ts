// Synthetic demo data: three fictional people with realistic, deterministic
// activity. Used to seed demo accounts and to build test fixtures.
// Every name, merchant and figure here is made up.

import type { AccountKind } from "../../lib/banks"
import type { Category } from "../../lib/categories"

export interface DemoTx {
  date: string
  description: string
  /** Signed, account currency. Negative = money out. */
  amount: number
  category: Category
  /** Bank's transaction type line, e.g. "Purchase", "Direct Debit". */
  type: string
  fx?: { currency: string; amount: number }
}

export interface DemoStatement {
  periodStart: string
  periodEnd: string
  openingBalance: number
  closingBalance: number
  transactions: DemoTx[]
}

export interface DemoAccount {
  key: string
  bankType: "chase_uk" | "amex_uk" | "other"
  name: string
  /** Shown on "other bank" statements. */
  institution?: string
  currency: string
  kind: AccountKind
  statements: DemoStatement[]
}

export interface DemoProfile {
  email: string
  password: string
  fullName: string
  homeCurrency: string
  blurb: string
  accounts: DemoAccount[]
}

// ---------------------------------------------------------------------------
// Deterministic randomness
// ---------------------------------------------------------------------------

function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Rng = () => number
const pick = <T>(rng: Rng, items: readonly T[]): T => items[Math.floor(rng() * items.length)]
const between = (rng: Rng, min: number, max: number) => Math.round((min + rng() * (max - min)) * 100) / 100

// ---------------------------------------------------------------------------
// Calendar helpers
// ---------------------------------------------------------------------------

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10)
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

export interface Month {
  year: number
  month: number
}

/** The `count` full months before `anchor` (oldest first), plus `anchor` itself if `includeAnchor`. */
export function monthsBefore(anchor: Month, count: number, includeAnchor = false): Month[] {
  const out: Month[] = []
  for (let i = count; i >= (includeAnchor ? 0 : 1); i--) {
    const d = new Date(Date.UTC(anchor.year, anchor.month - 1 - i, 1))
    out.push({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 })
  }
  return out
}

// ---------------------------------------------------------------------------
// Activity generator
// ---------------------------------------------------------------------------

interface Recurring {
  day: number
  description: string
  amount: number | [number, number]
  category: Category
  type: string
}

interface Pool {
  category: Category
  merchants: readonly string[]
  range: [number, number]
  /** Expected purchases per month. */
  perMonth: number
  type?: string
  fx?: { currency: string; rate: number; probability: number }
}

interface AccountSpec {
  seed: number
  recurring: Recurring[]
  pools: Pool[]
  /** Last day of the month is clamped to the month's length. */
}

function generateMonth(spec: AccountSpec, m: Month, rng: Rng, lastDay: number): DemoTx[] {
  const txs: DemoTx[] = []
  for (const r of spec.recurring) {
    const day = Math.min(r.day, daysIn(m.year, m.month))
    if (day > lastDay) continue
    const amount = typeof r.amount === "number" ? r.amount : between(rng, r.amount[0], r.amount[1])
    txs.push({ date: iso(m.year, m.month, day), description: r.description, amount, category: r.category, type: r.type })
  }
  for (const pool of spec.pools) {
    const count = Math.max(0, Math.round(pool.perMonth * (0.7 + rng() * 0.6) * (lastDay / daysIn(m.year, m.month))))
    for (let i = 0; i < count; i++) {
      const day = 1 + Math.floor(rng() * lastDay)
      const description = pick(rng, pool.merchants)
      const magnitude = between(rng, pool.range[0], pool.range[1])
      const tx: DemoTx = {
        date: iso(m.year, m.month, day),
        description,
        amount: -magnitude,
        category: pool.category,
        type: pool.type ?? "Purchase",
      }
      if (pool.fx && rng() < pool.fx.probability) {
        tx.fx = { currency: pool.fx.currency, amount: -Math.round(magnitude * pool.fx.rate * 100) / 100 }
      }
      txs.push(tx)
      // Occasionally the same purchase twice in a day (two coffees).
      if (pool.category === "Eating out" && rng() < 0.08) txs.push({ ...tx })
    }
  }
  // Stable order: by date, then as generated.
  return txs.map((t, i) => [t, i] as const).sort((a, b) => a[0].date.localeCompare(b[0].date) || a[1] - b[1]).map(([t]) => t)
}

function buildStatements(spec: AccountSpec, months: Month[], openingBalance: number, today: string): DemoStatement[] {
  const rng = mulberry32(spec.seed)
  const statements: DemoStatement[] = []
  let balance = openingBalance
  for (const m of months) {
    const start = iso(m.year, m.month, 1)
    if (start > today) break
    const monthEnd = iso(m.year, m.month, daysIn(m.year, m.month))
    const end = monthEnd < today ? monthEnd : today
    const lastDay = Number(end.slice(8, 10))
    const transactions = generateMonth(spec, m, rng, lastDay)
    const opening = balance
    balance = Math.round((balance + transactions.reduce((s, t) => s + t.amount, 0)) * 100) / 100
    statements.push({ periodStart: start, periodEnd: end, openingBalance: opening, closingBalance: balance, transactions })
  }
  return statements
}

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

const LONDON_EATING = ["Pret A Manger", "Dishoom Shoreditch", "Franco Manca", "Leon", "Deliveroo", "Monmouth Coffee"]

const mayaChase: AccountSpec = {
  seed: 101,
  recurring: [
    { day: 1, description: "Greenwood Lettings", amount: -1350, category: "Housing", type: "Standing order" },
    { day: 2, description: "GoCardless - GYMFLEX-P42K1", amount: -45, category: "Health & fitness", type: "Direct Debit" },
    { day: 5, description: "Octopus Energy", amount: [-58, -92], category: "Bills & utilities", type: "Direct Debit" },
    { day: 8, description: "giffgaff", amount: -12, category: "Bills & utilities", type: "Direct Debit" },
    { day: 12, description: "Spotify", amount: -11.99, category: "Subscriptions", type: "Purchase" },
    { day: 18, description: "American Express", amount: [-320, -540], category: "Transfers", type: "Direct Debit" },
    { day: 25, description: "Northwind Design Ltd - Salary", amount: 2840, category: "Income", type: "Payment" },
  ],
  pools: [
    { category: "Groceries", merchants: ["Sainsbury's", "Tesco Express", "Lidl", "Waitrose"], range: [6, 68], perMonth: 9 },
    { category: "Eating out", merchants: LONDON_EATING, range: [3.2, 38], perMonth: 12 },
    { category: "Transport", merchants: ["TfL Travel Charge", "Uber", "Lime"], range: [2.8, 19], perMonth: 14 },
    { category: "Personal care", merchants: ["Boots", "Superdrug"], range: [4, 26], perMonth: 2 },
    {
      category: "Eating out",
      merchants: ["Taqueria Luna", "Mercado Roma"],
      range: [6, 24],
      perMonth: 0.6,
      fx: { currency: "MXN", rate: 24.8, probability: 1 },
    },
  ],
}

const mayaAmex: AccountSpec = {
  seed: 102,
  recurring: [{ day: 20, description: "PAYMENT RECEIVED - THANK YOU", amount: [320, 540], category: "Transfers", type: "Payment" }],
  pools: [
    { category: "Shopping", merchants: ["AMAZON.CO.UK", "UNIQLO OXFORD ST", "WATERSTONES", "JOHN LEWIS"], range: [9, 120], perMonth: 4 },
    { category: "Travel", merchants: ["TRAINLINE.COM", "BRITISH AIRWAYS", "AIRBNB"], range: [24, 260], perMonth: 1.2 },
    { category: "Entertainment", merchants: ["EVERYMAN CINEMAS", "BARBICAN CENTRE", "DICE.FM"], range: [9, 48], perMonth: 2 },
    {
      category: "Transport",
      merchants: ["MOVIBIKE SRL MILANO"],
      range: [1.5, 6],
      perMonth: 1,
      fx: { currency: "EUR", rate: 1.16, probability: 1 },
    },
  ],
}

const leoChase: AccountSpec = {
  seed: 201,
  recurring: [
    { day: 3, description: "Vodafone UK", amount: -18, category: "Bills & utilities", type: "Direct Debit" },
    { day: 15, description: "To L Martins - Wise", amount: [-150, -300], category: "Transfers", type: "Transfer" },
  ],
  pools: [
    { category: "Subscriptions", merchants: ["BBC iPlayer", "Netflix"], range: [5.99, 10.99], perMonth: 1 },
    { category: "Shopping", merchants: ["Amazon Marketplace"], range: [8, 45], perMonth: 1 },
  ],
}

const leoLisbon: AccountSpec = {
  seed: 202,
  recurring: [
    { day: 1, description: "Renda - Sr. Almeida", amount: -1100, category: "Housing", type: "Transferência" },
    { day: 6, description: "EDP Comercial", amount: [-38, -71], category: "Bills & utilities", type: "Débito direto" },
    { day: 9, description: "MEO Fibra", amount: -34.99, category: "Bills & utilities", type: "Débito direto" },
    { day: 14, description: "Spotify", amount: -10.99, category: "Subscriptions", type: "Compra" },
    { day: 16, description: "Transferência de L Martins (Wise)", amount: [170, 340], category: "Transfers", type: "Transferência" },
    { day: 28, description: "Atlântico Labs Lda - Vencimento", amount: 2650, category: "Income", type: "Transferência" },
  ],
  pools: [
    { category: "Groceries", merchants: ["Pingo Doce", "Continente", "Mercadona"], range: [5, 74], perMonth: 9, type: "Compra" },
    { category: "Eating out", merchants: ["Time Out Market", "Pastelaria Aloma", "Café Tati", "Glovo"], range: [2.1, 32], perMonth: 13, type: "Compra" },
    { category: "Transport", merchants: ["Carris Metro", "Bolt", "CP Comboios"], range: [1.65, 14], perMonth: 10, type: "Compra" },
    { category: "Travel", merchants: ["TAP Air Portugal", "Booking.com"], range: [60, 240], perMonth: 0.5, type: "Compra" },
  ],
}

const samChecking: AccountSpec = {
  seed: 301,
  recurring: [
    { day: 1, description: "Hudson Property Mgmt - Rent", amount: -2450, category: "Housing", type: "ACH debit" },
    { day: 4, description: "Con Edison", amount: [-64, -118], category: "Bills & utilities", type: "ACH debit" },
    { day: 7, description: "Verizon Wireless", amount: -70, category: "Bills & utilities", type: "ACH debit" },
    { day: 10, description: "Stripe Transfer - Client invoices", amount: [3200, 5200], category: "Income", type: "ACH credit" },
    { day: 11, description: "Adobe Creative Cloud", amount: -59.99, category: "Subscriptions", type: "Card" },
    { day: 22, description: "Upwork Escrow Payout", amount: [600, 1400], category: "Income", type: "ACH credit" },
    { day: 23, description: "GitHub", amount: -4, category: "Subscriptions", type: "Card" },
  ],
  pools: [
    { category: "Groceries", merchants: ["Trader Joe's", "Whole Foods Market", "Key Food"], range: [9, 96], perMonth: 8, type: "Card" },
    { category: "Eating out", merchants: ["Joe Coffee", "Sweetgreen", "DoorDash", "Joe's Pizza"], range: [4.5, 48], perMonth: 14, type: "Card" },
    { category: "Transport", merchants: ["MTA OMNY", "Uber", "Citi Bike"], range: [2.9, 34], perMonth: 12, type: "Card" },
    { category: "Health & fitness", merchants: ["Equinox Day Pass", "CVS Pharmacy"], range: [8, 40], perMonth: 2, type: "Card" },
  ],
}

const samAmex: AccountSpec = {
  seed: 302,
  recurring: [{ day: 21, description: "PAYMENT RECEIVED - THANK YOU", amount: [80, 160], category: "Transfers", type: "Payment" }],
  pools: [
    { category: "Subscriptions", merchants: ["THE GUARDIAN", "AUDIBLE UK"], range: [7.99, 12.99], perMonth: 1.5 },
    { category: "Shopping", merchants: ["AMAZON.CO.UK", "MUJI LONDON"], range: [12, 60], perMonth: 1.2 },
  ],
}

/**
 * All demo profiles, with activity for the 6 full months before `today`
 * plus the current month to date.
 */
export function buildProfiles(today: string): DemoProfile[] {
  const anchor = { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }
  const months = monthsBefore(anchor, 6, true)

  return [
    {
      email: "maya@demo.spendsense.test",
      password: "spendsense-demo",
      fullName: "Maya Chen",
      homeCurrency: "GBP",
      blurb: "Designer in London. Chase current account plus an Amex card she pays off monthly.",
      accounts: [
        { key: "maya-chase", bankType: "chase_uk", name: "Chase UK", currency: "GBP", kind: "current", statements: buildStatements(mayaChase, months, 2240.18, today) },
        { key: "maya-amex", bankType: "amex_uk", name: "Amex Gold", currency: "GBP", kind: "credit_card", statements: buildStatements(mayaAmex, months, -212.4, today) },
      ],
    },
    {
      email: "leo@demo.spendsense.test",
      password: "spendsense-demo",
      fullName: "Leo Martins",
      homeCurrency: "EUR",
      blurb: "Moved from London to Lisbon. Still has his UK Chase account; salary now lands in a Portuguese bank.",
      accounts: [
        { key: "leo-atlantico", bankType: "other", name: "Banco Atlântico", institution: "Banco Atlântico", currency: "EUR", kind: "current", statements: buildStatements(leoLisbon, months, 3120.55, today) },
        { key: "leo-chase", bankType: "chase_uk", name: "Chase UK", currency: "GBP", kind: "current", statements: buildStatements(leoChase, months, 2480, today) },
      ],
    },
    {
      email: "sam@demo.spendsense.test",
      password: "spendsense-demo",
      fullName: "Sam Rivera",
      homeCurrency: "USD",
      blurb: "Freelance developer in New York, paid by clients via Stripe and Upwork. Kept a UK Amex from a year in London.",
      accounts: [
        { key: "sam-hudson", bankType: "other", name: "Hudson Community Checking", institution: "Hudson Community Bank", currency: "USD", kind: "current", statements: buildStatements(samChecking, months, 8420.31, today) },
        { key: "sam-amex", bankType: "amex_uk", name: "Amex Everyday", currency: "GBP", kind: "credit_card", statements: buildStatements(samAmex, months, -96.2, today) },
      ],
    },
  ]
}
