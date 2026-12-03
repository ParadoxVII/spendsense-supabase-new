import { describe, expect, it } from "vitest"
import { buildConverter, rateOn, type Fetcher, type RateSeries } from "./fx"

const series: RateSeries = [
  ["2025-09-04", 1.15],
  ["2025-09-05", 1.16],
  ["2025-09-08", 1.17],
]

describe("rateOn", () => {
  it("uses the rate of the day", () => {
    expect(rateOn(series, "2025-09-05")).toBe(1.16)
  })
  it("uses the previous business day on weekends", () => {
    expect(rateOn(series, "2025-09-06")).toBe(1.16)
    expect(rateOn(series, "2025-09-07")).toBe(1.16)
  })
  it("uses the earliest rate before the series starts", () => {
    expect(rateOn(series, "2025-09-01")).toBe(1.15)
  })
  it("returns undefined for an empty series", () => {
    expect(rateOn([], "2025-09-01")).toBeUndefined()
  })
})

describe("buildConverter", () => {
  const fakeFetch: Fetcher = async (url) => {
    if (url.includes("/latest")) return Response.json({ rates: { EUR: 1.2 } })
    if (url.includes("base=GBP")) return Response.json({ rates: { "2025-09-05": { EUR: 1.16 } } })
    return new Response("not found", { status: 404 })
  }

  it("converts foreign amounts by date and balances at the latest rate", async () => {
    const c = await buildConverter("EUR", [{ currency: "GBP", minDate: "2025-09-05", maxDate: "2025-09-05" }], fakeFetch)
    expect(c.convert(-10, "GBP", "2025-09-06")).toBeCloseTo(-11.6)
    expect(c.convertLatest(100, "GBP")).toBeCloseTo(120)
    expect(c.convert(5, "EUR", "2025-09-06")).toBe(5)
    expect(c.missing).toEqual([])
  })

  it("reports currencies it couldn't get rates for instead of throwing", async () => {
    const c = await buildConverter("EUR", [{ currency: "USD", minDate: "2025-09-05", maxDate: "2025-09-05" }], fakeFetch)
    expect(c.missing).toEqual(["USD"])
    expect(c.convert(10, "USD", "2025-09-05")).toBeUndefined()
  })
})
