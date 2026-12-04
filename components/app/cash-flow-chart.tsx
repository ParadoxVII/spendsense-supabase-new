"use client"

import { useState } from "react"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from "recharts"
import { formatMoney } from "@/lib/fx"

export interface CashFlowPoint {
  label: string
  income: number
  spending: number
  partial: boolean
}

const SERIES = [
  { key: "income", label: "Income", color: "var(--series-income)" },
  { key: "spending", label: "Spending", color: "var(--series-spending)" },
] as const

function ChartTooltip({ active, payload, currency }: TooltipProps<number, string> & { currency: string }) {
  if (!active || !payload?.length) return null
  const point = payload[0].payload as CashFlowPoint
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-sm shadow-md">
      <p className="mb-1 font-medium">
        {point.label}
        {point.partial && <span className="font-normal text-muted-foreground"> (so far)</span>}
      </p>
      {SERIES.map((s) => (
        <p key={s.key} className="tabular flex items-center justify-between gap-6">
          <span className="flex items-center gap-2 text-muted-foreground">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
            {s.label}
          </span>
          <span>{formatMoney(point[s.key], currency)}</span>
        </p>
      ))}
      <p className="tabular mt-1 flex justify-between gap-6 border-t pt-1">
        <span className="text-muted-foreground">Net</span>
        <span>{formatMoney(point.income - point.spending, currency, { signDisplay: "exceptZero" })}</span>
      </p>
    </div>
  )
}

export function CashFlowChart({ data, currency }: { data: CashFlowPoint[]; currency: string }) {
  const [asTable, setAsTable] = useState(false)

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <ul className="flex gap-4 text-sm" aria-label="Legend">
          {SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-2 text-muted-foreground">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
              {s.label}
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => setAsTable((v) => !v)}
          className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          {asTable ? "Show chart" : "Show as table"}
        </button>
      </div>

      {asTable ? (
        <table className="tabular w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className="py-2 font-medium">Month</th>
              <th className="py-2 text-right font-medium">Income</th>
              <th className="py-2 text-right font-medium">Spending</th>
              <th className="py-2 text-right font-medium">Net</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.label} className="border-b last:border-0">
                <td className="py-2">
                  {d.label}
                  {d.partial && <span className="text-muted-foreground"> (so far)</span>}
                </td>
                <td className="py-2 text-right">{formatMoney(d.income, currency)}</td>
                <td className="py-2 text-right">{formatMoney(d.spending, currency)}</td>
                <td className="py-2 text-right">{formatMoney(d.income - d.spending, currency, { signDisplay: "exceptZero" })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="h-64" role="img" aria-label="Monthly income and spending chart. Use 'Show as table' for the numbers.">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} barGap={2} barCategoryGap="28%" margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
              <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeWidth={1} />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={{ stroke: "var(--chart-grid)" }}
                tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }}
              />
              <YAxis
                width={64}
                tickLine={false}
                axisLine={false}
                tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }}
                tickFormatter={(v: number) => formatMoney(v, currency, { compact: true })}
              />
              <Tooltip
                cursor={{ fill: "hsl(var(--muted))", opacity: 0.6 }}
                content={(props) => <ChartTooltip {...(props as TooltipProps<number, string>)} currency={currency} />}
              />
              {SERIES.map((s) => (
                <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}
