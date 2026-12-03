import { describe, expect, it } from "vitest"
import { withDedupeKeys } from "./dedupe"
import { parseAmount, parseDayMonthYear } from "./money"

describe("parseAmount", () => {
  it.each([
    ["£1,234.56", 1234.56],
    ["-£12.00", -12],
    ["£-12.00", -12],
    ["−£3.10", -3.1],
    ["+£62.50", 62.5],
    ["0.99", 0.99],
  ])("%s -> %d", (raw, expected) => {
    expect(parseAmount(raw)).toBe(expected)
  })

  it("supports decimal commas", () => {
    expect(parseAmount("1.234,56", { decimalComma: true })).toBe(1234.56)
    expect(parseAmount("9,99", { decimalComma: true })).toBe(9.99)
  })

  it("rejects non-numbers", () => {
    expect(parseAmount("n/a")).toBeNull()
  })
})

describe("parseDayMonthYear", () => {
  it("parses short and long month names", () => {
    expect(parseDayMonthYear("01 Sep 2025")).toBe("2025-09-01")
    expect(parseDayMonthYear("1 September 2025")).toBe("2025-09-01")
  })
  it("rejects impossible dates", () => {
    expect(parseDayMonthYear("31 Feb 2025")).toBeNull()
  })
})

describe("withDedupeKeys", () => {
  const coffee = { date: "2025-09-02", description: "Pret A Manger", amount: -3.85 }

  it("gives identical same-day transactions different keys", () => {
    const [a, b] = withDedupeKeys([coffee, { ...coffee }])
    expect(a.dedupeKey).not.toBe(b.dedupeKey)
  })

  it("gives the same transaction the same key in overlapping statements", () => {
    const rent = { date: "2025-09-01", description: "Greenwood Lettings", amount: -1350 }
    const september = withDedupeKeys([rent, coffee, { ...coffee }])
    const overlap = withDedupeKeys([coffee, { ...coffee }, { date: "2025-09-03", description: "Lidl", amount: -12 }])
    expect(overlap[0].dedupeKey).toBe(september[1].dedupeKey)
    expect(overlap[1].dedupeKey).toBe(september[2].dedupeKey)
  })

  it("ignores punctuation and case differences in descriptions", () => {
    const [a] = withDedupeKeys([{ ...coffee, description: "PRET A MANGER" }])
    const [b] = withDedupeKeys([{ ...coffee, description: "Pret-a-Manger" }])
    expect(a.dedupeKey).toBe(b.dedupeKey)
  })
})
