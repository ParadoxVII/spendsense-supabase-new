import Link from "next/link"
import { ArrowRight, FileUp, Landmark, Tags } from "lucide-react"
import { Amount, Callout, EmptyState, formatDate, formatMonth, Panel, StatTile } from "@/components/app/bits"
import { CashFlowChart } from "@/components/app/cash-flow-chart"
import { Button } from "@/components/ui/button"
import { lastMonths, monthlyFlows, spendingByCategory, topMerchants, withinDays, type TxIn } from "@/lib/dashboard/analytics"
import { getDashboardData } from "@/lib/dashboard/get-data"
import { formatMoney } from "@/lib/fx"

export const metadata = { title: "Overview" }

function pctChange(now: number, before: number): string | null {
  if (before < 1) return null
  const pct = Math.round(((now - before) / before) * 100)
  return `${pct > 0 ? "+" : ""}${pct}% vs previous 30 days`
}

export default async function OverviewPage() {
  const data = await getDashboardData()
  const home = data.homeCurrency

  if (data.accounts.length === 0) return <Onboarding homeCurrency={home} />

  const kindOf = new Map(data.accounts.map((a) => [a.id, a.kind]))
  const txs: TxIn[] = data.transactions
    .filter((t) => t.amountHome !== null)
    .map((t) => ({
      id: t.id,
      date: t.date,
      description: t.description,
      amount: t.amountHome!,
      category: t.category,
      accountKind: kindOf.get(t.bankId) ?? "current",
    }))

  const last30 = withinDays(txs, data.today, 30)
  const prevEnd = new Date(`${data.today}T00:00:00Z`)
  prevEnd.setUTCDate(prevEnd.getUTCDate() - 30)
  const prev30 = withinDays(txs, prevEnd.toISOString().slice(0, 10), 30)
  const [now] = monthlyFlows(last30.map((t) => ({ ...t, date: "0000-00" })), ["0000-00"])
  const [before] = monthlyFlows(prev30.map((t) => ({ ...t, date: "0000-00" })), ["0000-00"])

  const months = lastMonths(data.today, 6)
  const flows = monthlyFlows(txs, months).map((f) => ({
    label: formatMonth(f.month),
    income: Math.round(f.income * 100) / 100,
    spending: Math.round(f.spending * 100) / 100,
    partial: f.month === data.today.slice(0, 7),
  }))

  const last90 = withinDays(txs, data.today, 90)
  const categories = spendingByCategory(last90)
  const categorised = categories.filter((c) => c.category !== "Uncategorised")
  const merchants = topMerchants(last90, 6)

  const balances = data.accounts.filter((a) => a.balanceHome !== null)
  const totalBalance = balances.reduce((s, a) => s + a.balanceHome!, 0)
  const attention = data.statements.filter((s) => s.status !== "parsed")
  const needsKey = attention.some((s) => s.status === "unsupported") && data.ai.keyState !== "ok"
  const recent = data.transactions.slice(0, 8)
  const accountName = new Map(data.accounts.map((a) => [a.id, a.name]))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="text-sm text-muted-foreground">
          All amounts in {home}
          {data.accounts.some((a) => a.currency !== home) && ", converted at each day's exchange rate"}.{" "}
          <Link href="/dashboard/settings" className="underline underline-offset-4 hover:text-foreground">
            Change
          </Link>
        </p>
      </div>

      {(attention.length > 0 || data.fxMissing.length > 0) && (
        <div className="space-y-2">
          {attention.length > 0 && (
            <Callout tone="warning">
              {attention.length === 1 ? "1 statement needs" : `${attention.length} statements need`} your attention.{" "}
              {needsKey && "Some are from a bank SpendSense can only read with AI. "}
              <Link href="/dashboard/accounts" className="font-medium underline underline-offset-4">
                Review on Accounts
              </Link>
              {needsKey && (
                <>
                  {" or "}
                  <Link href="/dashboard/settings" className="font-medium underline underline-offset-4">
                    add your API key
                  </Link>
                </>
              )}
              .
            </Callout>
          )}
          {data.fxMissing.length > 0 && (
            <Callout tone="warning">
              Exchange rates for {data.fxMissing.join(", ")} are unavailable right now, so those amounts are left out of the
              totals below.
            </Callout>
          )}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Spent, last 30 days"
          value={formatMoney(now.spending, home)}
          hint={pctChange(now.spending, before.spending) ?? "Excludes transfers and card payments"}
        />
        <StatTile label="Income, last 30 days" value={formatMoney(now.income, home)} hint={pctChange(now.income, before.income) ?? undefined} />
        <StatTile
          label="Net, last 30 days"
          value={formatMoney(now.net, home, { signDisplay: "exceptZero" })}
          hint={now.income > 0 ? `${Math.round((now.net / now.income) * 100)}% of income kept` : undefined}
        />
        <StatTile
          label="Balance across accounts"
          value={balances.length ? formatMoney(totalBalance, home) : "—"}
          hint={
            balances.length
              ? `From ${balances.length === data.accounts.length ? "each account's" : `${balances.length} of ${data.accounts.length} accounts'`} latest statement`
              : "Balances appear once a statement prints one"
          }
        />
      </div>

      <Panel title="Income and spending by month">
        <CashFlowChart data={flows} currency={home} />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Spending by category" action={<span className="text-sm text-muted-foreground">Last 90 days</span>}>
          {categorised.length === 0 ? (
            <EmptyState icon={Tags} title="No categories yet">
              {data.ai.keyState === "ok"
                ? "Categories are added automatically after each upload."
                : "Add your Anthropic API key in Settings and SpendSense will sort transactions into categories with Claude Haiku (a fraction of a cent per statement)."}
            </EmptyState>
          ) : (
            <CategoryBars items={categories} currency={home} />
          )}
        </Panel>

        <Panel title="Where the money goes" action={<span className="text-sm text-muted-foreground">Last 90 days</span>}>
          {merchants.length === 0 ? (
            <p className="text-sm text-muted-foreground">No spending in the last 90 days.</p>
          ) : (
            <ol className="divide-y">
              {merchants.map((m) => (
                <li key={m.name} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{m.name}</span>
                    <span className="text-muted-foreground">
                      {m.count} {m.count === 1 ? "payment" : "payments"}
                    </span>
                  </span>
                  <span className="tabular whitespace-nowrap">{formatMoney(m.amount, home)}</span>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>

      <Panel
        title="Recent transactions"
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/dashboard/transactions">
              All transactions <ArrowRight className="ml-1 h-4 w-4" aria-hidden />
            </Link>
          </Button>
        }
      >
        <ul className="divide-y">
          {recent.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-medium">{t.description}</span>
                <span className="text-muted-foreground">
                  {formatDate(t.date, { day: "numeric", month: "short" })} · {accountName.get(t.bankId)}
                  {t.category && ` · ${t.category}`}
                </span>
              </span>
              <Amount value={t.amount} currency={t.currency} />
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  )
}

function CategoryBars({ items, currency }: { items: { category: string; amount: number }[]; currency: string }) {
  const top = items.slice(0, 7)
  const rest = items.slice(7)
  const rows = rest.length ? [...top, { category: "Everything else", amount: rest.reduce((s, r) => s + r.amount, 0) }] : top
  const total = items.reduce((s, r) => s + r.amount, 0)
  const max = Math.max(...rows.map((r) => r.amount), 1)
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.category} className="text-sm" title={`${r.category}: ${formatMoney(r.amount, currency)} (${Math.round((r.amount / total) * 100)}%)`}>
          <div className="mb-1 flex justify-between gap-4">
            <span className={r.category === "Uncategorised" ? "text-muted-foreground" : "font-medium"}>{r.category}</span>
            <span className="tabular text-muted-foreground">
              {formatMoney(r.amount, currency)} · {Math.round((r.amount / total) * 100)}%
            </span>
          </div>
          <div className="h-2 rounded-r-full bg-muted">
            <div className="h-2 rounded-r-full bg-[var(--series-spending)]" style={{ width: `${(r.amount / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

function Onboarding({ homeCurrency }: { homeCurrency: string }) {
  const steps = [
    {
      icon: Landmark,
      title: "Add an account",
      body: "Chase UK and Amex UK are read directly. Any other bank works with your own Anthropic API key.",
      href: "/dashboard/accounts",
      cta: "Add account",
    },
    {
      icon: FileUp,
      title: "Upload a statement",
      body: "Drop in the PDF from your banking app. Nothing leaves SpendSense unless you turn on AI.",
      href: "/dashboard/accounts",
      cta: "Go to accounts",
    },
    {
      icon: Tags,
      title: `Check your home currency (${homeCurrency})`,
      body: "Everything is converted to it at the exchange rate of each transaction's date.",
      href: "/dashboard/settings",
      cta: "Settings",
    },
  ]
  return (
    <div className="mx-auto max-w-3xl space-y-6 py-6">
      <div className="text-center">
        <h1 className="text-2xl font-semibold tracking-tight">Welcome to SpendSense</h1>
        <p className="mt-1 text-muted-foreground">Three steps to see where your money goes.</p>
      </div>
      <ol className="grid gap-4 md:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.title} className="flex flex-col rounded-xl border bg-card p-5 shadow-sm">
            <s.icon className="mb-3 h-6 w-6 text-primary" aria-hidden />
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Step {i + 1}</p>
            <h2 className="mt-1 font-semibold">{s.title}</h2>
            <p className="mt-1 flex-1 text-sm text-muted-foreground">{s.body}</p>
            <Button asChild variant={i === 0 ? "default" : "outline"} className="mt-4">
              <Link href={s.href}>{s.cta}</Link>
            </Button>
          </li>
        ))}
      </ol>
    </div>
  )
}
