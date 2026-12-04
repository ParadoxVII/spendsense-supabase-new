import type React from "react"
import { AlertTriangle, CheckCircle2, CircleDashed, KeyRound, XCircle } from "lucide-react"
import { formatMoney } from "@/lib/fx"
import { cn } from "@/lib/utils"

export function Panel({ title, action, children, className }: { title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-xl border bg-card p-5 shadow-sm", className)}>
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-4">
          {title && <h2 className="text-base font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function StatTile({ label, value, hint }: { label: string; value: string; hint?: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-5 shadow-sm">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="tabular mt-1 text-2xl font-semibold tracking-tight">{value}</p>
      {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function Amount({ value, currency, className }: { value: number; currency: string; className?: string }) {
  return (
    <span className={cn("tabular whitespace-nowrap", value > 0 && "text-primary", className)}>
      {formatMoney(value, currency, { signDisplay: value > 0 ? "always" : "auto" })}
    </span>
  )
}

const STATUS: Record<string, { label: string; icon: React.ElementType; className: string }> = {
  parsed: { label: "Parsed", icon: CheckCircle2, className: "text-[var(--status-good)]" },
  needs_review: { label: "Check needed", icon: AlertTriangle, className: "text-[var(--status-warning)]" },
  unsupported: { label: "Needs API key", icon: KeyRound, className: "text-[var(--status-warning)]" },
  failed: { label: "Couldn't read", icon: XCircle, className: "text-[var(--status-critical)]" },
  pending: { label: "Waiting", icon: CircleDashed, className: "text-muted-foreground" },
}

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? STATUS.pending
  const Icon = s.icon
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium", s.className)}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {s.label}
    </span>
  )
}

export function EmptyState({ icon: Icon, title, children }: { icon: React.ElementType; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-12 text-center">
      <Icon className="mb-3 h-8 w-8 text-muted-foreground" aria-hidden />
      <h3 className="font-medium">{title}</h3>
      {children && <div className="mt-1 max-w-md text-sm text-muted-foreground">{children}</div>}
    </div>
  )
}

export function Callout({ tone = "info", children }: { tone?: "info" | "warning"; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-lg border px-4 py-3 text-sm",
        tone === "warning" ? "border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10" : "bg-muted/60",
      )}
    >
      {tone === "warning" && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" aria-hidden />}
      <div>{children}</div>
    </div>
  )
}

export const formatDate = (iso: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { ...opts, timeZone: "UTC" })

export const formatMonth = (yyyyMm: string) =>
  new Date(`${yyyyMm}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" })
