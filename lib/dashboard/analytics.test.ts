import { describe, expect, it } from "vitest"
import { classify, lastMonths, monthlyFlows, spendingByCategory, topMerchants, type TxIn } from "./analytics"

const tx = (over: Partial<TxIn>): TxIn => ({
  id: Math.random().toString(36),
  date: "2025-09-10",
  description: "Shop",
  amount: -10,
  category: null,
  accountKind: "current",
  ...over,
})

describe("classify", () => {
  it("treats paying off a card as a transfer on both sides", () => {
    expect(classify(tx({ description: "American Express", amount: -400 }))).toBe("transfer")
    expect(classify(tx({ description: "PAYMENT RECEIVED - THANK YOU", amount: 400, accountKind: "credit_card" }))).toBe("transfer")
  })
  it("treats card credits that aren't payments as refunds", () => {
    expect(classify(tx({ description: "AMAZON REFUND", amount: 20, accountKind: "credit_card" }))).toBe("refund")
  })
  it("trusts categories", () => {
    expect(classify(tx({ amount: 2800, category: "Income" }))).toBe("income")
    expect(classify(tx({ amount: -50, category: "Transfers" }))).toBe("transfer")
    expect(classify(tx({ amount: 19.99, category: "Shopping" }))).toBe("refund")
  })
  it("defaults uncategorised money in on a current account to income", () => {
    expect(classify(tx({ amount: 62.5 }))).toBe("income")
  })
})

describe("monthlyFlows", () => {
  it("nets refunds against spending and ignores transfers", () => {
    const flows = monthlyFlows(
      [
        tx({ amount: -100 }),
        tx({ amount: 20, category: "Shopping" }),
        tx({ amount: 2000, category: "Income" }),
        tx({ description: "American Express", amount: -300 }),
        tx({ date: "2025-08-31", amount: -5 }),
      ],
      ["2025-09"],
    )
    expect(flows).toEqual([{ month: "2025-09", income: 2000, spending: 80, net: 1920 }])
  })
})

describe("spendingByCategory", () => {
  it("groups by category, uncategorised included, largest first", () => {
    const result = spendingByCategory([
      tx({ amount: -30, category: "Groceries" }),
      tx({ amount: -60, category: "Groceries" }),
      tx({ amount: -40 }),
      tx({ amount: 500, category: "Income" }),
    ])
    expect(result).toEqual([
      { category: "Groceries", amount: 90, count: 2 },
      { category: "Uncategorised", amount: 40, count: 1 },
    ])
  })
})

describe("topMerchants", () => {
  it("merges spelling variants of the same merchant", () => {
    const [top] = topMerchants([tx({ description: "PRET A MANGER" }), tx({ description: "Pret-a-Manger" })])
    expect(top).toMatchObject({ amount: 20, count: 2 })
  })
})

describe("lastMonths", () => {
  it("crosses year boundaries", () => {
    expect(lastMonths("2026-02-10", 3)).toEqual(["2025-12", "2026-01", "2026-02"])
  })
})
