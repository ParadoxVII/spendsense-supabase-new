import { createHash } from "node:crypto"
import { toCents } from "./money"
import type { ParsedTransaction } from "./types"

export function normalizeDescription(description: string): string {
  return description
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

/**
 * Stable identity for a transaction within one account, so the same
 * transaction appearing in two overlapping statements is stored once.
 *
 * Identical transactions on the same day (two £3.50 coffees) are told apart
 * by their order of occurrence, which is the same in every statement that
 * contains both of them.
 */
export function withDedupeKeys<T extends ParsedTransaction>(transactions: T[]): (T & { dedupeKey: string })[] {
  const seen = new Map<string, number>()
  return transactions.map((tx) => {
    const base = `${tx.date}|${toCents(tx.amount)}|${normalizeDescription(tx.description)}`
    const occurrence = seen.get(base) ?? 0
    seen.set(base, occurrence + 1)
    const dedupeKey = createHash("sha256").update(`${base}|${occurrence}`).digest("hex").slice(0, 32)
    return { ...tx, dedupeKey }
  })
}
