import { AccountsView } from "@/components/app/accounts-view"
import { getDashboardData } from "@/lib/dashboard/get-data"

export const metadata = { title: "Accounts" }
// Uploads go through /api/statements; re-parsing (possibly with AI) runs here.
export const maxDuration = 60

export default async function AccountsPage() {
  const data = await getDashboardData()
  return (
    <AccountsView
      accounts={data.accounts}
      statements={data.statements}
      homeCurrency={data.homeCurrency}
      hasApiKey={data.ai.keyState === "ok"}
      aiEnabled={data.ai.enabled}
    />
  )
}
