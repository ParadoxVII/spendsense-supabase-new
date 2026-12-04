import { SettingsView } from "@/components/app/settings-view"
import { isEncryptionConfigured } from "@/lib/crypto"
import { getDashboardData } from "@/lib/dashboard/get-data"

export const metadata = { title: "Settings" }

export default async function SettingsPage() {
  const data = await getDashboardData()
  return (
    <SettingsView
      homeCurrency={data.homeCurrency}
      aiEnabled={data.ai.enabled}
      keyState={data.ai.keyState}
      keyHint={data.ai.keyHint}
      encryptionConfigured={isEncryptionConfigured()}
    />
  )
}
