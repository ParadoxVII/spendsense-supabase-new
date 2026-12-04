import { cleanDescription, fromCents, parseAmount, parseDayMonthYear, sumCents, toCents } from "../money"
import type { CheckResult, ParsedTransaction, ParseResult, StatementParser } from "../types"

// Chase UK current account statements. Text extracted from the PDF looks like:
//
//   DateTransaction detailsAmountBalance
//   01 Sep 2025Opening balance£1,000.00
//   02 Sep 2025Coffee Shop
//   Purchase
//   -£3.50£996.50
//   03 Sep 2025Taqueria
//   Purchase | MXN 250.00 | FX rate £1 = MXN 24.9100
//   -£10.04£986.46
//   ...
//   Opening balance / £1,000.00 / + / Money in / ... / Closing balance / £986.46
//
// Every row prints the running balance, so each row can be checked against
// the previous one, which catches a missed or misread row immediately.

const DATE_LINE = /^(\d{1,2} [A-Z][a-z]{2} \d{4})\s*(.*)$/
const MONEY = String.raw`-?£-?[\d,]+\.\d{2}`
// "-£3.50£996.50" (amount then running balance), possibly at the end of a line.
const AMOUNT_AND_BALANCE = new RegExp(String.raw`([+\-−])\s?£([\d,]+\.\d{2})\s*(${MONEY})\s*$`)
const FX_DETAIL = /\|\s*([A-Z]{3})\s+([\d,]+\.\d{2})\s*\|\s*FX rate/
const PERIOD = /(\d{1,2} [A-Z][a-z]+ \d{4})\s*[-–]\s*(\d{1,2} [A-Z][a-z]+ \d{4})/

const NOISE = [
  /^DateTransaction detailsAmountBalance$/,
  /^Date\s*Transaction details\s*Amount\s*Balance$/,
  /^Account number:/,
  /^Sort code:/,
  /^Page \d+ of \d+$/,
]

interface PendingRow {
  date: string
  lines: string[]
}

export const chaseUkParser: StatementParser = {
  id: "chase_uk",

  detect(text) {
    return /Transaction\s*details/.test(text) && /(Chase|J\.P\. Morgan Europe)/.test(text) && DATE_LINE.test(firstDateLine(text))
  },

  parse(text) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    const transactions: ParsedTransaction[] = []
    const warnings: string[] = []
    let openingBalance: number | undefined
    let closingFromRow: number | undefined
    let lastBalance: number | undefined
    let rowMismatches = 0
    let pending: PendingRow | null = null

    const finishRow = (row: PendingRow, sign: string, amountText: string, balanceText: string) => {
      const magnitude = parseAmount(amountText) ?? 0
      const amount = sign === "+" ? magnitude : -magnitude
      const balance = parseAmount(balanceText)
      const [first = "", ...details] = row.lines
      const typeLine = details.join(" ")
      const description = cleanDescription(first) || cleanDescription(typeLine.split("|")[0]) || "Unknown"

      const tx: ParsedTransaction = { date: row.date, description, amount }
      const fx = typeLine.match(FX_DETAIL)
      if (fx) {
        const original = parseAmount(fx[2])
        if (original !== null) {
          tx.originalCurrency = fx[1]
          tx.originalAmount = amount < 0 ? -original : original
        }
      }
      transactions.push(tx)

      if (balance !== null) {
        if (lastBalance !== undefined && toCents(lastBalance) + toCents(amount) !== toCents(balance)) {
          rowMismatches++
        }
        lastBalance = balance
      }
    }

    for (const line of lines) {
      if (NOISE.some((re) => re.test(line))) continue

      const dateMatch = line.match(DATE_LINE)
      if (dateMatch) {
        const date = parseDayMonthYear(dateMatch[1])
        let rest = dateMatch[2]
        if (!date) continue

        const opening = rest.match(new RegExp(String.raw`^Opening balance\s*(${MONEY})$`))
        if (opening) {
          openingBalance ??= parseAmount(opening[1]) ?? undefined
          lastBalance ??= openingBalance
          pending = null
          continue
        }

        const closingRow = rest.match(new RegExp(String.raw`^Closing balance\s*(${MONEY})$`))
        if (closingRow) {
          closingFromRow = parseAmount(closingRow[1]) ?? undefined
          pending = null
          continue
        }

        if (pending) warnings.push(`Skipped an incomplete row dated ${pending.date}.`)
        pending = { date, lines: [] }

        // Some PDF extractors keep the amount on the same line.
        const inline = rest.match(AMOUNT_AND_BALANCE)
        if (inline) {
          rest = rest.slice(0, inline.index).trim()
          pending.lines.push(rest)
          finishRow(pending, inline[1], inline[2], inline[3])
          pending = null
          continue
        }
        pending.lines.push(rest)
        continue
      }

      if (!pending) continue

      const amountMatch = line.match(AMOUNT_AND_BALANCE)
      if (amountMatch) {
        const before = line.slice(0, amountMatch.index).trim()
        if (before) pending.lines.push(before)
        finishRow(pending, amountMatch[1], amountMatch[2], amountMatch[3])
        pending = null
      } else {
        pending.lines.push(line)
      }
    }
    if (pending) warnings.push(`Skipped an incomplete row dated ${pending.date}.`)

    // Summary box: "Opening balance £X ... Closing balance £Y" (may span lines).
    const summaryOpening = text.match(new RegExp(String.raw`Opening balance\s*(${MONEY})`))
    const summaryClosing = text.match(new RegExp(String.raw`Closing balance\s*(${MONEY})`))
    openingBalance ??= summaryOpening ? parseAmount(summaryOpening[1]) ?? undefined : undefined
    const closingBalance = summaryClosing ? (parseAmount(summaryClosing[1]) ?? undefined) : (closingFromRow ?? lastBalance)
    if (closingFromRow !== undefined && lastBalance !== undefined && toCents(closingFromRow) !== toCents(lastBalance)) {
      rowMismatches++
    }

    let balanceCheck: CheckResult = "unavailable"
    if (openingBalance !== undefined && closingBalance !== undefined) {
      const totalMatches = toCents(openingBalance) + sumCents(transactions.map((t) => t.amount)) === toCents(closingBalance)
      balanceCheck = totalMatches && rowMismatches === 0 ? "passed" : "failed"
      if (!totalMatches) {
        const diff = fromCents(toCents(closingBalance) - toCents(openingBalance) - sumCents(transactions.map((t) => t.amount)))
        warnings.push(`Transactions don't add up to the closing balance (off by ${diff.toFixed(2)}).`)
      }
      if (rowMismatches > 0) warnings.push(`${rowMismatches} row(s) don't match the printed running balance.`)
    }

    const period = text.match(PERIOD)
    return {
      parser: "chase_uk",
      currency: "GBP",
      transactions,
      periodStart: period ? parseDayMonthYear(period[1]) ?? undefined : transactions[0]?.date,
      periodEnd: period ? parseDayMonthYear(period[2]) ?? undefined : transactions.at(-1)?.date,
      openingBalance,
      closingBalance,
      balanceCheck,
      countCheck: "unavailable",
      warnings,
    } satisfies ParseResult
  },
}

function firstDateLine(text: string): string {
  return text.split(/\r?\n/).map((l) => l.trim()).find((l) => DATE_LINE.test(l)) ?? ""
}
