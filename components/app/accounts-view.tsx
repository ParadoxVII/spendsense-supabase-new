"use client"

import { useRef, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { FileUp, Landmark, Loader2, MoreHorizontal, Plus, RefreshCw, Trash2, Pencil } from "lucide-react"
import { toast } from "sonner"
import { EmptyState, formatDate, StatusBadge } from "@/components/app/bits"
import { AddAccountDialog, EditAccountDialog } from "@/components/app/account-dialogs"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { deleteAccount, deleteStatement, reprocessStatement } from "@/lib/actions/app"
import { ACCOUNT_KIND_LABELS } from "@/lib/banks"
import type { AccountView, StatementView } from "@/lib/dashboard/load"
import { formatMoney } from "@/lib/fx"
import { cn } from "@/lib/utils"

interface Props {
  accounts: AccountView[]
  statements: StatementView[]
  homeCurrency: string
  hasApiKey: boolean
  aiEnabled: boolean
}

export function AccountsView({ accounts, statements, homeCurrency, hasApiKey, aiEnabled }: Props) {
  const [adding, setAdding] = useState(false)
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Accounts</h1>
          <p className="text-sm text-muted-foreground">Upload statements to each account. Overlapping statements are fine: repeated transactions are only counted once.</p>
        </div>
        <Button onClick={() => setAdding(true)}>
          <Plus className="mr-1 h-4 w-4" aria-hidden /> Add account
        </Button>
      </div>

      {accounts.length === 0 ? (
        <EmptyState icon={Landmark} title="No accounts yet">
          Add the bank or card you want to track, then upload its statements.
        </EmptyState>
      ) : (
        accounts.map((account) => (
          <AccountCard
            key={account.id}
            account={account}
            statements={statements.filter((s) => s.bankId === account.id)}
            aiReady={hasApiKey && aiEnabled}
          />
        ))
      )}

      <AddAccountDialog open={adding} onOpenChange={setAdding} homeCurrency={homeCurrency} hasApiKey={hasApiKey} />
    </div>
  )
}

function AccountCard({ account, statements, aiReady }: { account: AccountView; statements: StatementView[]; aiReady: boolean }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [pending, startTransition] = useTransition()
  const [showAll, setShowAll] = useState(false)
  // Problems first, then newest; long histories collapse.
  const ordered = [...statements.filter((s) => s.status !== "parsed"), ...statements.filter((s) => s.status === "parsed")]
  const visible = showAll ? ordered : ordered.slice(0, 4)

  const remove = () =>
    startTransition(async () => {
      const result = await deleteAccount(account.id)
      if (!result.ok) return void toast.error(result.error)
      toast.success(`Deleted ${account.name}.`)
      router.refresh()
    })

  return (
    <section className="rounded-xl border bg-card shadow-sm" aria-labelledby={`account-${account.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-4 border-b p-5">
        <div>
          <h2 id={`account-${account.id}`} className="text-lg font-semibold">
            {account.name}
          </h2>
          <p className="text-sm text-muted-foreground">
            {account.bankLabel} · {ACCOUNT_KIND_LABELS[account.kind]} · {account.currency}
          </p>
        </div>
        <div className="flex items-start gap-4">
          <div className="text-right">
            {account.balance !== null ? (
              <>
                <p className="tabular text-xl font-semibold">{formatMoney(account.balance, account.currency)}</p>
                <p className="text-xs text-muted-foreground">
                  {account.kind === "credit_card" && account.balance < 0 ? "Owed" : "Balance"} on {formatDate(account.balanceAsOf!)}
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{account.transactionCount} transactions</p>
            )}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`Options for ${account.name}`}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setEditing(true)}>
                <Pencil className="mr-2 h-4 w-4" aria-hidden /> Edit account
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setConfirmDelete(true)} className="text-destructive focus:text-destructive">
                <Trash2 className="mr-2 h-4 w-4" aria-hidden /> Delete account
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="space-y-4 p-5">
        <UploadZone accountId={account.id} accountName={account.name} />
        {statements.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {visible.map((s) => (
              <StatementRow key={s.id} statement={s} aiReady={aiReady} />
            ))}
          </ul>
        )}
        {ordered.length > 4 && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            {showAll ? "Show fewer statements" : `Show all ${ordered.length} statements`}
          </button>
        )}
      </div>

      <EditAccountDialog account={account} open={editing} onOpenChange={setEditing} />
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {account.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes the account, its {statements.length} statement{statements.length === 1 ? "" : "s"} and{" "}
              {account.transactionCount} transaction{account.transactionCount === 1 ? "" : "s"}. It can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={remove} disabled={pending} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete account
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

function UploadZone({ accountId, accountName }: { accountId: string; accountName: string }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState<string | null>(null)

  async function upload(files: FileList | File[]) {
    for (const file of Array.from(files)) {
      if (file.type && file.type !== "application/pdf") {
        toast.error(`${file.name} isn't a PDF.`)
        continue
      }
      setUploading(file.name)
      try {
        const body = new FormData()
        body.append("bankId", accountId)
        body.append("file", file)
        const res = await fetch("/api/statements", { method: "POST", body })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) {
          toast.error(json.error ?? "Upload failed.")
          continue
        }
        const read = (json.inserted ?? 0) + (json.duplicates ?? 0)
        if (json.status === "parsed") {
          toast.success(
            `${file.name}: ${read} transactions` +
              (json.duplicates ? ` (${json.duplicates} already imported from another statement)` : ""),
          )
        } else if (json.status === "needs_review") {
          toast.warning(`${file.name}: read ${read} transactions, but please check them. ${json.message ?? ""}`)
        } else if (json.status === "unsupported") {
          toast.warning(json.message ?? "This bank needs your Anthropic API key.", {
            action: { label: "Settings", onClick: () => router.push("/dashboard/settings") },
          })
        } else {
          toast.error(`${file.name}: ${json.message ?? "Couldn't read this statement."}`)
        }
      } catch {
        toast.error("Upload failed. Check your connection and try again.")
      } finally {
        setUploading(null)
      }
    }
    router.refresh()
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        if (!uploading && e.dataTransfer.files.length) void upload(e.dataTransfer.files)
      }}
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-6 text-center text-sm transition-colors",
        dragging ? "border-primary bg-primary/5" : "border-border",
      )}
    >
      {uploading ? (
        <p className="flex items-center gap-2 text-muted-foreground" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Reading {uploading}…
        </p>
      ) : (
        <>
          <FileUp className="h-5 w-5 text-muted-foreground" aria-hidden />
          <p className="text-muted-foreground">
            Drop statement PDFs here or{" "}
            <button type="button" onClick={() => input.current?.click()} className="font-medium text-primary underline-offset-4 hover:underline">
              choose files
            </button>
          </p>
        </>
      )}
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="sr-only"
        aria-label={`Upload statements to ${accountName}`}
        onChange={(e) => {
          if (e.target.files?.length) void upload(e.target.files)
          e.target.value = ""
        }}
      />
    </div>
  )
}

function StatementRow({ statement: s, aiReady }: { statement: StatementView; aiReady: boolean }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [confirm, setConfirm] = useState(false)

  const retry = () =>
    startTransition(async () => {
      const result = await reprocessStatement(s.id)
      if (result.ok) toast.success(result.message ?? "Parsed.")
      else toast.error(result.error)
      router.refresh()
    })

  const remove = () =>
    startTransition(async () => {
      const result = await deleteStatement(s.id)
      if (!result.ok) return void toast.error(result.error)
      toast.success("Statement deleted.")
      router.refresh()
    })

  const period =
    s.periodStart && s.periodEnd ? `${formatDate(s.periodStart, { day: "numeric", month: "short" })} – ${formatDate(s.periodEnd)}` : null

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="truncate font-medium">{s.name}</span>
          <StatusBadge status={s.status} />
        </div>
        <p className="mt-0.5 text-muted-foreground">
          {[
            period,
            s.status === "parsed" || s.status === "needs_review"
              ? `${s.transactionCount} transactions${s.duplicateCount ? `, ${s.duplicateCount} already imported` : ""}`
              : null,
            s.balanceCheck === "passed" ? "balances check out" : null,
            s.parser?.startsWith("ai:") ? "read by Claude" : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {s.error && s.status !== "parsed" && <p className="mt-1 text-[var(--status-warning)]">{s.error}</p>}
        {s.status === "unsupported" && !aiReady && (
          <p className="mt-1">
            <Link href="/dashboard/settings" className="font-medium text-primary underline-offset-4 hover:underline">
              Add your API key
            </Link>{" "}
            <span className="text-muted-foreground">then parse it again.</span>
          </p>
        )}
      </div>
      <div className="flex items-center gap-1">
        {s.status !== "parsed" && (
          <Button variant="outline" size="sm" onClick={retry} disabled={pending}>
            {pending ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden /> : <RefreshCw className="mr-1 h-3.5 w-3.5" aria-hidden />}
            Parse again
          </Button>
        )}
        <Button variant="ghost" size="icon" aria-label={`Delete ${s.name}`} onClick={() => setConfirm(true)} disabled={pending}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this statement?</AlertDialogTitle>
            <AlertDialogDescription>
              {s.name} and the transactions only it contains will be permanently deleted. Transactions that also appear in
              another statement are kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={remove} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete statement
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  )
}
