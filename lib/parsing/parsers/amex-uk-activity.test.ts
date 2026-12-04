import { describe, expect, it } from "vitest"
import { buildProfiles } from "@/scripts/demo/data"
import { renderAmexActivity } from "@/scripts/demo/render"
import { extractPdfText } from "../extract-text"
import { amexUkActivityParser } from "./amex-uk-activity"

// Same shape as an Amex UK "Account Activity" page saved as PDF (values made up).
const REAL_SHAPED = `ACCOUNT ENDING - 00000
American Express® Preferred Rewards Gold Credit Card
CARD MEMBER
ALEX EXAMPLE
Card Activity from 14 Dec to 13 Jan
Transactions 3 Transactions
DATE DESCRIPTION AMOUNT
9 Jan MOVIBIKE SRL
VIA ESEMPIO 1
MILANO
MOVIBIKE.COM MILANO
Will appear on your 13 Jan 2026 statement as
MOVIBIKE.COM MILANO
£2.61
12345
0000 0000 0000
METHOD
Paid for with Apple Pay
CARD
ALEX EXAMPLE
FOREIGN TRANSACTION DETAILS
Original Amount 2,99 European Union Euro
Exchange Rate 1.1456
Commission 0.08
2 Jan PAYMENT RECEIVED
Will appear on your 13 Jan 2026 statement as
PAYMENT RECEIVED - THANK YOU
-£150.00
20 Dec WATERSTONES
LONDON
Will appear on your 13 Jan 2026 statement as
WATERSTONES LONDON
£18.99
13/01/2026, 18:02 American Express - Account Activity
https://global.americanexpress.com/activity/search?from=2025-12-14&to=2026-01-13 1/1`

describe("amexUkActivityParser", () => {
  it("recognises Amex activity exports", () => {
    expect(amexUkActivityParser.detect(REAL_SHAPED)).toBe(true)
    expect(amexUkActivityParser.detect("DateTransaction detailsAmountBalance Chase")).toBe(false)
  })

  it("parses entries, using the statement descriptor as the description", () => {
    const r = amexUkActivityParser.parse(REAL_SHAPED)
    expect(r.countCheck).toBe("passed")
    expect(r.balanceCheck).toBe("unavailable")
    expect(r.transactions.map((t) => t.description)).toEqual([
      "MOVIBIKE.COM MILANO",
      "PAYMENT RECEIVED - THANK YOU",
      "WATERSTONES LONDON",
    ])
  })

  it("puts a December purchase on a January statement in the previous year", () => {
    const r = amexUkActivityParser.parse(REAL_SHAPED)
    expect(r.transactions.find((t) => t.description === "WATERSTONES LONDON")?.date).toBe("2025-12-20")
    expect(r.transactions[0].date).toBe("2026-01-09")
    expect(r.periodStart).toBe("2025-12-14")
    expect(r.periodEnd).toBe("2026-01-13")
  })

  it("treats charges as money out and payments as money in", () => {
    const [ride, payment] = amexUkActivityParser.parse(REAL_SHAPED).transactions
    expect(ride.amount).toBe(-2.61)
    expect(payment.amount).toBe(150)
  })

  it("reads foreign amounts written with a decimal comma", () => {
    const [ride] = amexUkActivityParser.parse(REAL_SHAPED).transactions
    expect(ride).toMatchObject({ originalAmount: -2.99, originalCurrency: "EUR" })
  })

  it("accepts the CR suffix for credits", () => {
    const r = amexUkActivityParser.parse(REAL_SHAPED.replace("-£150.00", "£150.00 CR"))
    expect(r.transactions[1].amount).toBe(150)
  })

  it("fails the count check when an entry is missing", () => {
    const r = amexUkActivityParser.parse(REAL_SHAPED.replace("Transactions 3 Transactions", "Transactions 4 Transactions"))
    expect(r.countCheck).toBe("failed")
    expect(r.warnings[0]).toMatch(/4 transactions but 3/)
  })

  it("parses every generated demo export end to end from PDF", async () => {
    const profiles = buildProfiles("2025-11-20")
    const statements = profiles.flatMap((p) => p.accounts.filter((a) => a.bankType === "amex_uk").flatMap((a) => a.statements))
    expect(statements.length).toBeGreaterThan(5)
    for (const statement of statements) {
      const pdf = await renderAmexActivity(statement, {
        holder: "Test Person",
        accountEnding: "00000",
        cardName: "American Express Card",
        printedAt: new Date(`${statement.periodEnd}T18:00:00Z`),
      })
      const { text } = await extractPdfText(pdf)
      const r = amexUkActivityParser.parse(text)
      expect(r.countCheck).toBe("passed")
      const byKey = (t: { date: string; description: string; amount: number }) => `${t.date}|${t.description}|${t.amount}`
      expect(r.transactions.map(byKey).sort()).toEqual(statement.transactions.map(byKey).sort())
    }
  })
})
