import { describe, expect, it } from "vitest"
import { buildProfiles } from "@/scripts/demo/data"
import { renderChaseUk } from "@/scripts/demo/render"
import { extractPdfText } from "../extract-text"
import { chaseUkParser } from "./chase-uk"

// Same shape as text extracted from a real Chase UK statement (values made up):
// items on one visual line are joined without spaces, the type line sits
// between the merchant and the amount/balance, headers repeat on every page.
const REAL_SHAPED = `
The best way to call or chat with us is via the
'Support' section of the Chase app.
Alex Example
1 Sample Street
London
E1 1AA
Account number: 12345678
Sort code: 60-84-07
DateTransaction detailsAmountBalance
01 Sep 2025Opening balance£2,000.00
02 Sep 2025GoCardless - GYMFLEX-P42K1
Direct Debit
-£45.00£1,955.00
02 Sep 2025Pret A Manger
Purchase
-£3.85£1,951.15
02 Sep 2025Pret A Manger
Purchase
-£3.85£1,947.30
05 Sep 2025From A Patel - Concert tickets
Payment
+£62.50£2,009.80
Alex's Spending statement
01 September 2025 - 30 September 2025
Opening balance
£2,000.00
+
Money in
£2,902.50
−
Money out
£85.75
=
Closing balance
£4,816.75
Page 1 of 2

Account number: 12345678
Sort code: 60-84-07
DateTransaction detailsAmountBalance
09 Sep 2025Taqueria Luna
Purchase | MXN 820.00 | FX rate £1 = MXN 24.8100
-£33.05£1,976.75
25 Sep 2025Northwind Design Ltd - Salary
Payment
+£2,840.00£4,816.75
30 Sep 2025Closing balance£4,816.75
Chase is a registered trademark and trading name of J.P. Morgan Europe Limited.
Alex's Spending statement
01 September 2025 - 30 September 2025
Page 2 of 2
`

describe("chaseUkParser", () => {
  it("recognises Chase statements and nothing else", () => {
    expect(chaseUkParser.detect(REAL_SHAPED)).toBe(true)
    expect(chaseUkParser.detect("American Express Card Activity")).toBe(false)
  })

  it("parses a real-shaped statement and passes the balance check", () => {
    const r = chaseUkParser.parse(REAL_SHAPED)
    expect(r.transactions).toHaveLength(6)
    expect(r.openingBalance).toBe(2000)
    expect(r.closingBalance).toBe(4816.75)
    expect(r.balanceCheck).toBe("passed")
    expect(r.periodStart).toBe("2025-09-01")
    expect(r.periodEnd).toBe("2025-09-30")
    expect(r.warnings).toEqual([])
    expect(r.transactions[0]).toEqual({ date: "2025-09-02", description: "GoCardless - GYMFLEX-P42K1", amount: -45 })
    expect(r.transactions[3]).toMatchObject({ description: "From A Patel - Concert tickets", amount: 62.5 })
  })

  it("keeps same-day duplicate purchases as separate transactions", () => {
    const pret = chaseUkParser.parse(REAL_SHAPED).transactions.filter((t) => t.description === "Pret A Manger")
    expect(pret).toHaveLength(2)
  })

  it("reads foreign currency details", () => {
    const fx = chaseUkParser.parse(REAL_SHAPED).transactions.find((t) => t.description === "Taqueria Luna")
    expect(fx).toMatchObject({ amount: -33.05, originalCurrency: "MXN", originalAmount: -820 })
  })

  it("fails the balance check when a row is missing", () => {
    const missingRow = REAL_SHAPED.replace("05 Sep 2025From A Patel - Concert tickets\nPayment\n+£62.50£2,009.80\n", "")
    const r = chaseUkParser.parse(missingRow)
    expect(r.transactions).toHaveLength(5)
    expect(r.balanceCheck).toBe("failed")
    expect(r.warnings.join(" ")).toMatch(/running balance|closing balance/)
  })

  it("handles amounts on the same line as the merchant", () => {
    const inline = "Transaction details Chase\n01 Sep 2025Opening balance£10.00\n02 Sep 2025Cafe Purchase -£2.50£7.50\nClosing balance £7.50"
    const r = chaseUkParser.parse(inline)
    expect(r.transactions).toEqual([{ date: "2025-09-02", description: "Cafe Purchase", amount: -2.5 }])
    expect(r.balanceCheck).toBe("passed")
  })

  it("handles an overdrawn (negative) running balance", () => {
    const overdrawn = "Transaction details Chase\n01 Sep 2025Opening balance£5.00\n02 Sep 2025Rent\nStanding order\n-£15.00-£10.00\nClosing balance -£10.00"
    const r = chaseUkParser.parse(overdrawn)
    expect(r.closingBalance).toBe(-10)
    expect(r.balanceCheck).toBe("passed")
  })

  it("parses every generated demo statement end to end from PDF", async () => {
    const profiles = buildProfiles("2025-11-20")
    const statements = profiles.flatMap((p) => p.accounts.filter((a) => a.bankType === "chase_uk").flatMap((a) => a.statements))
    expect(statements.length).toBeGreaterThan(5)
    for (const statement of statements) {
      const pdf = await renderChaseUk(statement, {
        holder: "Test Person",
        addressLines: ["1 Test Road", "London"],
        accountNumber: "00000000",
        sortCode: "00-00-00",
      })
      const { text } = await extractPdfText(pdf)
      const r = chaseUkParser.parse(text)
      expect(r.balanceCheck).toBe("passed")
      expect(r.transactions.map((t) => [t.date, t.description, t.amount])).toEqual(
        statement.transactions.map((t) => [t.date, t.description, t.amount]),
      )
    }
  })
})
