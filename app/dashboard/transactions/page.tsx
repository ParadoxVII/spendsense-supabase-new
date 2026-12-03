import { TransactionsView } from "@/components/app/transactions-view"
import { getDashboardData } from "@/lib/dashboard/get-data"

export const metadata = { title: "Transactions" }
export const maxDuration = 60

export default async function TransactionsPage() {
  const data = await getDashboardData()
  return (
    <TransactionsView
      transactions={data.transactions}
      accounts={data.accounts}
      homeCurrency={data.homeCurrency}
      aiReady={data.ai.keyState === "ok" && data.ai.enabled}
    />
  )
}
