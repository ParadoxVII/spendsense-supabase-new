"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { addAccount, updateAccount } from "@/lib/actions/app"
import { ACCOUNT_KIND_LABELS, BANKS, getBank, type AccountKind } from "@/lib/banks"
import { CURRENCIES } from "@/lib/fx"
import { cn } from "@/lib/utils"

function Field({ label, htmlFor, children, hint }: { label: string; htmlFor: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function CurrencySelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {Object.entries(CURRENCIES).map(([code, name]) => (
        <option key={code} value={code}>
          {code} · {name}
        </option>
      ))}
    </NativeSelect>
  )
}

function KindSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {Object.entries(ACCOUNT_KIND_LABELS).map(([kind, label]) => (
        <option key={kind} value={kind}>
          {label}
        </option>
      ))}
    </NativeSelect>
  )
}

export function AddAccountDialog({
  open,
  onOpenChange,
  homeCurrency,
  hasApiKey,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  homeCurrency: string
  hasApiKey: boolean
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [bankType, setBankType] = useState<string>(BANKS[0].id)
  const [name, setName] = useState("")
  const [currency, setCurrency] = useState<string>(BANKS[0].defaultCurrency)
  const [kind, setKind] = useState<string>(BANKS[0].defaultKind)

  const chooseBank = (id: string) => {
    const bank = getBank(id)
    setBankType(id)
    setCurrency(id === "other" ? homeCurrency : bank.defaultCurrency)
    setKind(bank.defaultKind)
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const result = await addAccount({ bankType, name, currency, kind })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      toast.success("Account added. Now upload a statement.")
      onOpenChange(false)
      setName("")
      router.refresh()
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Add an account</DialogTitle>
            <DialogDescription>Pick the bank whose statements you'll upload.</DialogDescription>
          </DialogHeader>

          <fieldset className="space-y-2">
            <legend className="sr-only">Bank</legend>
            {BANKS.map((bank) => (
              <label
                key={bank.id}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors",
                  bankType === bank.id ? "border-primary bg-primary/5" : "hover:bg-muted/60",
                )}
              >
                <input
                  type="radio"
                  name="bank"
                  value={bank.id}
                  checked={bankType === bank.id}
                  onChange={() => chooseBank(bank.id)}
                  className="mt-1 accent-[hsl(var(--primary))]"
                />
                <span>
                  <span className="block text-sm font-medium">{bank.label}</span>
                  <span className="block text-sm text-muted-foreground">{bank.description}</span>
                  {bank.id === "other" && !hasApiKey && (
                    <span className="mt-1 block text-xs text-[var(--status-warning)]">
                      You'll need to add an API key in Settings before these statements can be read.
                    </span>
                  )}
                </span>
              </label>
            ))}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field label="Name" htmlFor="account-name" hint="How it appears in SpendSense, e.g. “Joint account”.">
                <Input id="account-name" value={name} maxLength={60} placeholder={getBank(bankType).label} onChange={(e) => setName(e.target.value)} />
              </Field>
            </div>
            <Field label="Currency" htmlFor="account-currency">
              <CurrencySelect id="account-currency" value={currency} onChange={setCurrency} />
            </Field>
            <Field label="Type" htmlFor="account-kind">
              <KindSelect id="account-kind" value={kind} onChange={setKind} />
            </Field>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Adding…" : "Add account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function EditAccountDialog({
  account,
  open,
  onOpenChange,
}: {
  account: { id: string; name: string; currency: string; kind: AccountKind; bankLabel: string }
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [name, setName] = useState(account.name)
  const [currency, setCurrency] = useState(account.currency)
  const [kind, setKind] = useState<string>(account.kind)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const result = await updateAccount(account.id, { name, currency, kind })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      toast.success("Account updated.")
      onOpenChange(false)
      router.refresh()
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Edit account</DialogTitle>
            <DialogDescription>{account.bankLabel}</DialogDescription>
          </DialogHeader>
          <Field label="Name" htmlFor="edit-name">
            <Input id="edit-name" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Currency" htmlFor="edit-currency" hint={currency !== account.currency ? "Existing amounts will be treated as this currency." : undefined}>
              <CurrencySelect id="edit-currency" value={currency} onChange={setCurrency} />
            </Field>
            <Field label="Type" htmlFor="edit-kind">
              <KindSelect id="edit-kind" value={kind} onChange={setKind} />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
