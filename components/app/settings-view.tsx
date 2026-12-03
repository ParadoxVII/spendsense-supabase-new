"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { KeyRound, Loader2, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import { Callout, Panel } from "@/components/app/bits"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { removeApiKey, saveApiKey, updatePreferences } from "@/lib/actions/app"
import { CURRENCIES } from "@/lib/fx"

interface Props {
  homeCurrency: string
  aiEnabled: boolean
  keyState: "none" | "ok" | "unreadable"
  keyHint: string | null
  encryptionConfigured: boolean
}

export function SettingsView({ homeCurrency, aiEnabled, keyState, keyHint, encryptionConfigured }: Props) {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <PreferencesForm homeCurrency={homeCurrency} aiEnabled={aiEnabled} />
      <ApiKeyForm keyState={keyState} keyHint={keyHint} encryptionConfigured={encryptionConfigured} />
    </div>
  )
}

function PreferencesForm({ homeCurrency, aiEnabled }: { homeCurrency: string; aiEnabled: boolean }) {
  const router = useRouter()
  const [currency, setCurrency] = useState(homeCurrency)
  const [ai, setAi] = useState(aiEnabled)
  const [pending, startTransition] = useTransition()
  const dirty = currency !== homeCurrency || ai !== aiEnabled

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const result = await updatePreferences({ homeCurrency: currency, aiEnabled: ai })
      if (!result.ok) return void toast.error(result.error)
      toast.success("Settings saved.")
      router.refresh()
    })
  }

  return (
    <Panel title="Preferences">
      <form onSubmit={save} className="space-y-5">
        <div className="space-y-1.5">
          <label htmlFor="home-currency" className="text-sm font-medium">
            Home currency
          </label>
          <NativeSelect id="home-currency" value={currency} onChange={(e) => setCurrency(e.target.value)} wrapperClassName="sm:max-w-xs">
            {Object.entries(CURRENCIES).map(([code, name]) => (
              <option key={code} value={code}>
                {code} · {name}
              </option>
            ))}
          </NativeSelect>
          <p className="text-sm text-muted-foreground">
            Totals and charts are shown in this currency. Each transaction is converted at the European Central Bank rate for
            its date; balances at today's rate.
          </p>
        </div>

        <label className="flex items-start gap-3">
          <input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]" />
          <span>
            <span className="block text-sm font-medium">Use AI with my API key</span>
            <span className="block text-sm text-muted-foreground">
              Read statements SpendSense has no parser for, double-check statements whose totals don't add up, and sort
              transactions into categories.
            </span>
          </span>
        </label>

        <Button type="submit" disabled={!dirty || pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </form>
    </Panel>
  )
}

function ApiKeyForm({ keyState, keyHint, encryptionConfigured }: { keyState: Props["keyState"]; keyHint: string | null; encryptionConfigured: boolean }) {
  const router = useRouter()
  const [key, setKey] = useState("")
  const [replacing, setReplacing] = useState(keyState !== "ok")
  const [pending, startTransition] = useTransition()

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const result = await saveApiKey(key)
      if (!result.ok) return void toast.error(result.error)
      toast.success(result.message ?? "Key saved.")
      setKey("")
      setReplacing(false)
      router.refresh()
    })
  }

  const remove = () =>
    startTransition(async () => {
      const result = await removeApiKey()
      if (!result.ok) return void toast.error(result.error)
      toast.success("Key removed.")
      setReplacing(true)
      router.refresh()
    })

  return (
    <Panel title="Anthropic API key">
      <div className="space-y-4 text-sm">
        <p className="text-muted-foreground">
          SpendSense's AI features run on your own key, so you pay Anthropic directly and only for what you use. Typical cost:
          about 5–15 cents to read a statement from a bank SpendSense has no parser for (Claude Opus 5.5), and well under a
          cent to categorise a month of transactions (Claude Haiku 5.5). Chase UK and Amex UK statements are read without AI.
        </p>

        {!encryptionConfigured && (
          <Callout tone="warning">
            Keys can't be saved on this server yet: the administrator needs to set <code>APP_ENCRYPTION_KEY</code>.
          </Callout>
        )}
        {keyState === "unreadable" && (
          <Callout tone="warning">Your saved key can no longer be read (the server's encryption key changed). Please add it again.</Callout>
        )}

        {keyState === "ok" && !replacing ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
            <span className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-primary" aria-hidden />
              <span className="font-mono">sk-ant-…{keyHint}</span>
            </span>
            <span className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setReplacing(true)}>
                Replace
              </Button>
              <Button variant="ghost" size="sm" onClick={remove} disabled={pending} className="text-destructive hover:text-destructive">
                Remove
              </Button>
            </span>
          </div>
        ) : (
          <form onSubmit={save} className="space-y-2">
            <label htmlFor="api-key" className="font-medium">
              API key
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="api-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder="sk-ant-…"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                disabled={!encryptionConfigured}
              />
              <Button type="submit" disabled={!key || pending || !encryptionConfigured}>
                {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
                Save key
              </Button>
            </div>
            <p className="text-muted-foreground">
              Create one at{" "}
              <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="text-primary underline-offset-4 hover:underline">
                console.anthropic.com
              </a>
              . We check it with Anthropic before saving.
            </p>
          </form>
        )}

        <div className="flex items-start gap-3 rounded-lg bg-muted/60 p-4">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
          <p className="text-muted-foreground">
            Your key is encrypted (AES-256) before it's stored and is only ever used on our server, never sent to your browser.
            When AI is used, the statement (or its transactions' descriptions, for categories) is sent to Anthropic for that one
            request. Anthropic doesn't train on API data.
          </p>
        </div>
      </div>
    </Panel>
  )
}
