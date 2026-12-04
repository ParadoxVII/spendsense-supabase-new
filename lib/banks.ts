// Catalog of account types a user can add. `bank_type` in the banks table
// must be one of these ids (enforced by a check constraint).

export type AccountKind = "current" | "savings" | "credit_card"

export interface BankDefinition {
  id: "chase_uk" | "amex_uk" | "other"
  label: string
  description: string
  defaultKind: AccountKind
  defaultCurrency: string
  /** Parser in lib/parsing that reads this bank's PDFs without AI, if any. */
  parserId: string | null
}

export const BANKS: readonly BankDefinition[] = [
  {
    id: "chase_uk",
    label: "Chase UK",
    description: "Current account statements (PDF from the Chase app).",
    defaultKind: "current",
    defaultCurrency: "GBP",
    parserId: "chase_uk",
  },
  {
    id: "amex_uk",
    label: "American Express UK",
    description: "Card activity exported as PDF from the Amex website.",
    defaultKind: "credit_card",
    defaultCurrency: "GBP",
    parserId: "amex_uk_activity",
  },
  {
    id: "other",
    label: "Other bank",
    description: "Any bank or card. Needs your Anthropic API key to read the statement.",
    defaultKind: "current",
    defaultCurrency: "GBP",
    parserId: null,
  },
] as const

export const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  current: "Current account",
  savings: "Savings account",
  credit_card: "Credit card",
}

export function getBank(id: string): BankDefinition {
  return BANKS.find((b) => b.id === id) ?? BANKS[BANKS.length - 1]
}

export function isBankType(id: string): id is BankDefinition["id"] {
  return BANKS.some((b) => b.id === id)
}
