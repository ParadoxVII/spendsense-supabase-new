export type CheckResult = "passed" | "failed" | "unavailable"

export interface ParsedTransaction {
  /** ISO date, YYYY-MM-DD */
  date: string
  description: string
  /** Signed amount in the account currency. Negative = money out. */
  amount: number
  originalAmount?: number
  originalCurrency?: string
}

export interface ParseResult {
  /** Which parser produced this, e.g. "chase_uk" or "ai:claude-opus-5-5". */
  parser: string
  currency: string
  transactions: ParsedTransaction[]
  periodStart?: string
  periodEnd?: string
  openingBalance?: number
  closingBalance?: number
  /**
   * Opening balance + transactions = closing balance (and, where the
   * statement prints a running balance, the same check on every row).
   */
  balanceCheck: CheckResult
  /** The statement states how many transactions it holds and we found them all. */
  countCheck: CheckResult
  warnings: string[]
}

export interface StatementParser {
  id: string
  /** Cheap check that the text looks like this parser's format. */
  detect(text: string): boolean
  parse(text: string): ParseResult
}

export function hasFailedCheck(result: Pick<ParseResult, "balanceCheck" | "countCheck">): boolean {
  return result.balanceCheck === "failed" || result.countCheck === "failed"
}
