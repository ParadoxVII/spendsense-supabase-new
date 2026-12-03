import { cleanDescription, currencyFromName, isoDate, monthNumber, parseAmount } from "../money"
import type { ParsedTransaction, ParseResult, StatementParser } from "../types"

// American Express UK "Account Activity" pages saved as PDF from the website.
// Text extracted from the PDF looks like:
//
//   Card Activity from 14 Apr to 13 May
//   Transactions 3 Transactions
//   DATE DESCRIPTION AMOUNT
//   9 May CAFE NERO
//   12 HIGH STREET
//   LONDON
//   Will appear on your 13 May 2025 statement as
//   CAFE NERO LONDON
//   £4.20
//   <reference numbers, payment method, card holder...>
//   FOREIGN TRANSACTION DETAILS
//   Original Amount 9,99 European Union Euro
//   ...
//   13/05/2025, 18:02 American Express - Account Activity
//   https://global.americanexpress.com/activity/search?from=2025-04-14&to=2025-05-13 1/1
//
// Entries carry no year, so it comes from "Will appear on your <date>
// statement", the activity URL, or the print date in the footer.
// Purchases are money out (negative); payments and refunds show as -£ or CR.

const MONTH = "(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)"
const ENTRY_START = new RegExp(String.raw`^(\d{1,2}) ${MONTH}\s+(.+)$`)
const AMOUNT_LINE = /^(-|−)?£([\d,]+\.\d{2})(\s*CR)?$/
const STATEMENT_AS = new RegExp(String.raw`^Will appear on your (\d{1,2}) ${MONTH} (\d{4}) statement as$`)
const ORIGINAL_AMOUNT = /^Original Amount\s+([\d.,]+)\s+(.+)$/
const COUNT = /Transactions\s+(\d+)\s+Transactions?/
const PERIOD = new RegExp(String.raw`Card Activity from (\d{1,2}) ${MONTH} to (\d{1,2}) ${MONTH}`)
const URL_RANGE = /from=(\d{4})-(\d{2})-(\d{2})&to=(\d{4})-(\d{2})-(\d{2})/
const PRINT_DATE = /(\d{2})\/(\d{2})\/(\d{4}), \d{2}:\d{2} American Express/

interface Entry {
  day: number
  month: number
  lines: string[]
  statementYear?: number
  statementMonth?: number
  descriptor?: string
}

export const amexUkActivityParser: StatementParser = {
  id: "amex_uk_activity",

  detect(text) {
    return /American Express/.test(text) && /(Card|Account) Activity/.test(text)
  },

  parse(text) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    const warnings: string[] = []
    const fallbackYear = inferFallbackYear(text)

    const transactions: ParsedTransaction[] = []
    let current: Entry | null = null
    let expectDescriptor = false
    let last: ParsedTransaction | null = null

    for (const line of lines) {
      const fx = line.match(ORIGINAL_AMOUNT)
      if (fx && last) {
        const original = parseAmount(fx[1], { decimalComma: /,\d{2}$/.test(fx[1]) })
        const currency = currencyFromName(fx[2])
        if (original !== null && currency) {
          last.originalAmount = last.amount < 0 ? -original : original
          last.originalCurrency = currency
        }
        continue
      }

      if (!current) {
        const start = line.match(ENTRY_START)
        if (start && !STATEMENT_AS.test(line)) {
          current = { day: Number(start[1]), month: monthNumber(start[2]) ?? 0, lines: [start[3]] }
        }
        continue
      }

      if (expectDescriptor) {
        current.descriptor = line
        expectDescriptor = false
        continue
      }

      const statementAs = line.match(STATEMENT_AS)
      if (statementAs) {
        current.statementYear = Number(statementAs[3])
        current.statementMonth = monthNumber(statementAs[2]) ?? undefined
        expectDescriptor = true
        continue
      }

      const amount = line.match(AMOUNT_LINE)
      if (amount) {
        const magnitude = parseAmount(amount[2]) ?? 0
        const isCredit = Boolean(amount[1] || amount[3])
        const year = resolveYear(current, fallbackYear)
        const date = year ? isoDate(year, current.month, current.day) : null
        if (!date) {
          warnings.push(`Couldn't work out the date of "${cleanDescription(current.lines[0])}".`)
        } else {
          last = {
            date,
            description: cleanDescription(current.descriptor ?? current.lines[0]),
            amount: isCredit ? magnitude : -magnitude,
          }
          transactions.push(last)
        }
        current = null
        continue
      }

      current.lines.push(line)
    }
    if (current) warnings.push(`Skipped an incomplete entry: "${cleanDescription(current.lines[0])}".`)

    const stated = text.match(COUNT)
    const statedCount = stated ? Number(stated[1]) : undefined
    const countCheck = statedCount === undefined ? "unavailable" : statedCount === transactions.length ? "passed" : "failed"
    if (countCheck === "failed") {
      warnings.push(`The page lists ${statedCount} transactions but ${transactions.length} were read.`)
    }

    const sorted = [...transactions].sort((a, b) => a.date.localeCompare(b.date))
    return {
      parser: "amex_uk_activity",
      currency: "GBP",
      transactions,
      ...periodFromText(text, sorted),
      balanceCheck: "unavailable",
      countCheck,
      warnings,
    } satisfies ParseResult
  },
}

function resolveYear(entry: Entry, fallbackYear: number | undefined): number | undefined {
  if (entry.statementYear && entry.statementMonth) {
    // A transaction posts on or before its statement date; a December
    // purchase on a January statement belongs to the previous year.
    return entry.month > entry.statementMonth ? entry.statementYear - 1 : entry.statementYear
  }
  return fallbackYear
}

function inferFallbackYear(text: string): number | undefined {
  const url = text.match(URL_RANGE)
  if (url) return Number(url[4])
  const printed = text.match(PRINT_DATE)
  if (printed) return Number(printed[3])
  return undefined
}

function periodFromText(text: string, sorted: ParsedTransaction[]): Pick<ParseResult, "periodStart" | "periodEnd"> {
  const url = text.match(URL_RANGE)
  if (url) {
    return {
      periodStart: isoDate(Number(url[1]), Number(url[2]), Number(url[3])) ?? undefined,
      periodEnd: isoDate(Number(url[4]), Number(url[5]), Number(url[6])) ?? undefined,
    }
  }
  const period = text.match(PERIOD)
  const endYear = sorted.at(-1)?.date.slice(0, 4)
  if (period && endYear) {
    const startMonth = monthNumber(period[2]) ?? 1
    const endMonth = monthNumber(period[4]) ?? 12
    const end = isoDate(Number(endYear), endMonth, Number(period[3]))
    const start = isoDate(startMonth > endMonth ? Number(endYear) - 1 : Number(endYear), startMonth, Number(period[1]))
    return { periodStart: start ?? undefined, periodEnd: end ?? undefined }
  }
  return { periodStart: sorted[0]?.date, periodEnd: sorted.at(-1)?.date }
}
