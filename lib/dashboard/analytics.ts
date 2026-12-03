// Pure functions that turn stored transactions into dashboard numbers.
// Everything here works in the user's home currency (amounts converted by the
// caller), so it's easy to test.

import type { AccountKind } from "@/lib/banks"
import { NON_SPENDING_CATEGORIES } from "@/lib/categories"
import { normalizeDescription } from "@/lib/parsing/dedupe"

export interface TxIn {
  id: string
  date: string
  description: string
  /** Signed, in home currency. */
  amount: number
  category: string | null
  accountKind: AccountKind
}

export type Flow = "income" | "spending" | "refund" | "transfer"

// Paying off a card shows up twice: money out of the current account and
// money into the card. Neither is spending or income.
const CARD_PAYMENT_OUT = /\b(american express|amex|barclaycard|credit card|card repayment)\b/i
const CARD_PAYMENT_IN = /\b(payment received|thank you|direct debit payment|payment - thank)\b/i

export function classify(tx: Pick<TxIn, "amount" | "category" | "description" | "accountKind">): Flow {
  if (tx.category === "Transfers") return "transfer"
  if (tx.amount < 0) {
    if (!tx.category && tx.accountKind !== "credit_card" && CARD_PAYMENT_OUT.test(tx.description)) return "transfer"
    return "spending"
  }
  // Money in
  if (tx.category === "Income") return "income"
  if (tx.accountKind === "credit_card") return CARD_PAYMENT_IN.test(tx.description) ? "transfer" : "refund"
  if (tx.category && !(NON_SPENDING_CATEGORIES as readonly string[]).includes(tx.category)) return "refund"
  return "income"
}

export const monthKey = (date: string) => date.slice(0, 7)

export function lastMonths(today: string, count: number): string[] {
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7))
  const out: string[] = []
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1))
    out.push(d.toISOString().slice(0, 7))
  }
  return out
}

export interface MonthFlow {
  month: string
  income: number
  /** Positive number: spending net of refunds. */
  spending: number
  net: number
}

export function monthlyFlows(txs: TxIn[], months: string[]): MonthFlow[] {
  const rows = new Map(months.map((m) => [m, { month: m, income: 0, spending: 0, net: 0 }]))
  for (const tx of txs) {
    const row = rows.get(monthKey(tx.date))
    if (!row) continue
    const flow = classify(tx)
    if (flow === "income") row.income += tx.amount
    else if (flow === "spending") row.spending -= tx.amount
    else if (flow === "refund") row.spending -= tx.amount
  }
  return [...rows.values()].map((r) => ({ ...r, net: r.income - r.spending }))
}

export interface CategoryTotal {
  category: string
  amount: number
  count: number
}

/** Spending (net of refunds) per category, largest first. */
export function spendingByCategory(txs: TxIn[]): CategoryTotal[] {
  const totals = new Map<string, CategoryTotal>()
  for (const tx of txs) {
    const flow = classify(tx)
    if (flow !== "spending" && flow !== "refund") continue
    const key = tx.category ?? "Uncategorised"
    const t = totals.get(key) ?? { category: key, amount: 0, count: 0 }
    t.amount -= tx.amount
    t.count += flow === "spending" ? 1 : 0
    totals.set(key, t)
  }
  return [...totals.values()].filter((t) => t.amount > 0.005).sort((a, b) => b.amount - a.amount)
}

export interface MerchantTotal {
  name: string
  amount: number
  count: number
}

/** Where the money goes: spending grouped by merchant, largest first. */
export function topMerchants(txs: TxIn[], limit = 8): MerchantTotal[] {
  const totals = new Map<string, MerchantTotal>()
  for (const tx of txs) {
    if (classify(tx) !== "spending") continue
    const key = normalizeDescription(tx.description)
    const t = totals.get(key) ?? { name: tx.description, amount: 0, count: 0 }
    t.amount -= tx.amount
    t.count += 1
    totals.set(key, t)
  }
  return [...totals.values()].sort((a, b) => b.amount - a.amount).slice(0, limit)
}

export function withinDays(txs: TxIn[], today: string, days: number): TxIn[] {
  const from = new Date(`${today}T00:00:00Z`)
  from.setUTCDate(from.getUTCDate() - days + 1)
  const start = from.toISOString().slice(0, 10)
  return txs.filter((t) => t.date >= start && t.date <= today)
}
