// Spending categories. AI categorisation (Claude Haiku) picks from exactly
// this list; users can override any transaction's category by hand.

export const CATEGORIES = [
  "Groceries",
  "Eating out",
  "Transport",
  "Travel",
  "Shopping",
  "Bills & utilities",
  "Housing",
  "Subscriptions",
  "Entertainment",
  "Health & fitness",
  "Personal care",
  "Education",
  "Gifts & donations",
  "Fees & interest",
  "Cash",
  "Income",
  "Transfers",
  "Other",
] as const

export type Category = (typeof CATEGORIES)[number]

export const isCategory = (value: string): value is Category => (CATEGORIES as readonly string[]).includes(value)

/** Categories that move money around rather than spend or earn it. */
export const NON_SPENDING_CATEGORIES: readonly Category[] = ["Transfers", "Income"]
