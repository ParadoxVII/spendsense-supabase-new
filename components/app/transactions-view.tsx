"use client"

import { useMemo, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Loader2, Search, Sparkles } from "lucide-react"
import { toast } from "sonner"
import { Amount, EmptyState, formatDate, formatMonth } from "@/components/app/bits"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { categorizeNow, setTransactionCategory } from "@/lib/actions/app"
import { CATEGORIES } from "@/lib/categories"
import type { AccountView, TransactionView } from "@/lib/dashboard/load"
import { formatMoney } from "@/lib/fx"

const PAGE = 100

interface Props {
  transactions: TransactionView[]
  accounts: AccountView[]
  homeCurrency: string
  aiReady: boolean
}

export function TransactionsView({ transactions, accounts, homeCurrency, aiReady }: Props) {
  const router = useRouter()
  const [query, setQuery] = useState("")
  const [account, setAccount] = useState("all")
  const [category, setCategory] = useState("all")
  const [month, setMonth] = useState("all")
  const [shown, setShown] = useState(PAGE)
  const [categorising, startCategorising] = useTransition()

  const accountName = useMemo(() => new Map(accounts.map((a) => [a.id, a.name])), [accounts])
  const months = useMemo(() => [...new Set(transactions.map((t) => t.date.slice(0, 7)))], [transactions])
  const uncategorised = transactions.filter((t) => !t.category).length

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return transactions.filter(
      (t) =>
        (account === "all" || t.bankId === account) &&
        (category === "all" || (category === "none" ? !t.category : t.category === category)) &&
        (month === "all" || t.date.startsWith(month)) &&
        (!q || t.description.toLowerCase().includes(q)),
    )
  }, [transactions, query, account, category, month])

  const totals = useMemo(() => {
    let moneyIn = 0
    let moneyOut = 0
    for (const t of filtered) {
      if (t.amountHome === null) continue
      if (t.amountHome > 0) moneyIn += t.amountHome
      else moneyOut -= t.amountHome
    }
    return { moneyIn, moneyOut }
  }, [filtered])

  const runCategorise = () =>
    startCategorising(async () => {
      const result = await categorizeNow()
      if (result.ok) toast.success(result.message ?? "Done.")
      else toast.error(result.error)
      router.refresh()
    })

  if (transactions.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Transactions</h1>
        <EmptyState icon={Search} title="No transactions yet">
          Upload a statement on the Accounts page and its transactions will appear here.
        </EmptyState>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Transactions</h1>
          <p className="text-sm text-muted-foreground">
            {filtered.length.toLocaleString("en-GB")} of {transactions.length.toLocaleString("en-GB")} · in{" "}
            {formatMoney(totals.moneyIn, homeCurrency)} · out {formatMoney(totals.moneyOut, homeCurrency)}
          </p>
        </div>
        {aiReady && uncategorised > 0 && (
          <Button variant="outline" onClick={runCategorise} disabled={categorising}>
            {categorising ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="mr-2 h-4 w-4" aria-hidden />}
            Categorise {uncategorised} with AI
          </Button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            placeholder="Search descriptions"
            aria-label="Search descriptions"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setShown(PAGE)
            }}
            className="pl-9"
          />
        </div>
        <NativeSelect aria-label="Account" value={account} onChange={(e) => (setAccount(e.target.value), setShown(PAGE))}>
          <option value="all">All accounts</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Category" value={category} onChange={(e) => (setCategory(e.target.value), setShown(PAGE))}>
          <option value="all">All categories</option>
          <option value="none">Uncategorised</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Month" value={month} onChange={(e) => (setMonth(e.target.value), setShown(PAGE))}>
          <option value="all">All months</option>
          {months.map((m) => (
            <option key={m} value={m}>
              {formatMonth(m)}
            </option>
          ))}
        </NativeSelect>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        {filtered.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">No transactions match these filters.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Date</th>
                <th className="px-4 py-2.5 font-medium">Description</th>
                <th className="hidden px-4 py-2.5 font-medium md:table-cell">Category</th>
                <th className="px-4 py-2.5 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.slice(0, shown).map((t) => (
                <Row key={t.id} tx={t} account={accountName.get(t.bankId) ?? ""} homeCurrency={homeCurrency} />
              ))}
            </tbody>
          </table>
        )}
      </div>
      {filtered.length > shown && (
        <div className="text-center">
          <Button variant="outline" onClick={() => setShown((n) => n + PAGE)}>
            Show more ({filtered.length - shown} left)
          </Button>
        </div>
      )}
    </div>
  )
}

function Row({ tx, account, homeCurrency }: { tx: TransactionView; account: string; homeCurrency: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const change = (value: string) =>
    startTransition(async () => {
      const result = await setTransactionCategory(tx.id, value || null)
      if (!result.ok) toast.error(result.error)
      router.refresh()
    })

  const categorySelect = (
    <NativeSelect
      aria-label={`Category for ${tx.description}`}
      value={tx.category ?? ""}
      onChange={(e) => change(e.target.value)}
      disabled={pending}
      className="h-8 text-xs"
    >
      <option value="">Uncategorised</option>
      {CATEGORIES.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </NativeSelect>
  )

  return (
    <tr className="align-top">
      <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDate(tx.date, { day: "numeric", month: "short" })}</td>
      <td className="px-4 py-3">
        <span className="block font-medium">{tx.description}</span>
        <span className="block text-muted-foreground">
          {account}
          {tx.originalCurrency && tx.originalAmount !== null && ` · ${formatMoney(tx.originalAmount, tx.originalCurrency)}`}
        </span>
        <div className="mt-2 max-w-[12rem] md:hidden">{categorySelect}</div>
      </td>
      <td className="hidden w-48 px-4 py-3 md:table-cell">{categorySelect}</td>
      <td className="px-4 py-3 text-right">
        <Amount value={tx.amount} currency={tx.currency} />
        {tx.currency !== homeCurrency && tx.amountHome !== null && (
          <span className="tabular block text-xs text-muted-foreground">{formatMoney(tx.amountHome, homeCurrency)}</span>
        )}
      </td>
    </tr>
  )
}
