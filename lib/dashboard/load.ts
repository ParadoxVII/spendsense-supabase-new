import "server-only"
import { getBank, type AccountKind } from "@/lib/banks"
import { buildConverter } from "@/lib/fx"
import { pickParser } from "@/lib/parsing/parsers"
import { getAiSettings, type AiKeyState, type AppContext } from "@/lib/server/context"
import { processStatement } from "@/lib/statements/process"

export interface AccountView {
  id: string
  name: string
  bankType: string
  bankLabel: string
  kind: AccountKind
  currency: string
  /** Latest closing balance in the account currency, if a statement printed one. */
  balance: number | null
  balanceHome: number | null
  balanceAsOf: string | null
  transactionCount: number
}

export interface StatementView {
  id: string
  bankId: string
  name: string
  status: string
  parser: string | null
  error: string | null
  periodStart: string | null
  periodEnd: string | null
  balanceCheck: string | null
  transactionCount: number
  duplicateCount: number
  uploadedAt: string | null
}

export interface TransactionView {
  id: string
  bankId: string
  date: string
  description: string
  amount: number
  currency: string
  /** In the home currency; null if no exchange rate was available. */
  amountHome: number | null
  originalAmount: number | null
  originalCurrency: string | null
  category: string | null
  categorySource: string | null
}

export interface DashboardData {
  email: string
  homeCurrency: string
  ai: { keyState: AiKeyState; enabled: boolean; keyHint: string | null }
  accounts: AccountView[]
  statements: StatementView[]
  transactions: TransactionView[]
  /** Currencies we couldn't convert (exchange rate service down). */
  fxMissing: string[]
  today: string
}

const MAX_TRANSACTIONS = 5000

/**
 * Statements left 'pending' (e.g. by the schema migration) are re-parsed on
 * the next visit, but only where a hand-written parser recognises them:
 * AI runs only when the user asks, so a page view never costs money.
 */
async function processPendingStatements(ctx: AppContext) {
  const { data: pending } = await ctx.supabase
    .from("statements")
    .select("id, raw_text, banks!inner(bank_type)")
    .eq("status", "pending")
    .limit(10)
  for (const s of pending ?? []) {
    if (!s.raw_text || !pickParser(s.raw_text, getBank(s.banks.bank_type).parserId)) continue
    try {
      await processStatement(ctx.supabase, s.id, { apiKey: null, enabled: false })
    } catch {
      // Leave it pending; the user can retry from the Accounts page.
    }
  }
}

export async function loadDashboard(ctx: AppContext): Promise<DashboardData> {
  await processPendingStatements(ctx)
  const { supabase, profile } = ctx
  const today = new Date().toISOString().slice(0, 10)
  const home = profile.home_currency

  const [banksRes, statementsRes, txRes] = await Promise.all([
    supabase.from("banks").select("id, name, bank_type, kind, currency, created_at").order("created_at"),
    supabase
      .from("statements")
      .select(
        "id, bank_id, name, status, parser, error, period_start, period_end, balance_check, transaction_count, duplicate_count, upload_date, closing_balance",
      )
      .order("period_end", { ascending: false, nullsFirst: true })
      .order("upload_date", { ascending: false }),
    supabase
      .from("transactions")
      .select("id, bank_id, date, description, amount, currency, original_amount, original_currency, category, category_source")
      .order("date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(MAX_TRANSACTIONS),
  ])
  const banks = banksRes.data ?? []
  const statements = statementsRes.data ?? []
  const txs = txRes.data ?? []

  // One rate series per foreign currency covering its transactions.
  const ranges = new Map<string, { currency: string; minDate: string; maxDate: string }>()
  for (const t of txs) {
    const r = ranges.get(t.currency) ?? { currency: t.currency, minDate: t.date, maxDate: t.date }
    if (t.date < r.minDate) r.minDate = t.date
    if (t.date > r.maxDate) r.maxDate = t.date
    ranges.set(t.currency, r)
  }
  for (const b of banks) if (!ranges.has(b.currency)) ranges.set(b.currency, { currency: b.currency, minDate: today, maxDate: today })
  const converter = await buildConverter(home, [...ranges.values()])

  const txCount = new Map<string, number>()
  for (const t of txs) txCount.set(t.bank_id, (txCount.get(t.bank_id) ?? 0) + 1)

  const accounts: AccountView[] = banks.map((b) => {
    const latest = statements.find((s) => s.bank_id === b.id && s.closing_balance !== null && s.period_end)
    const balance = latest?.closing_balance ?? null
    return {
      id: b.id,
      name: b.name,
      bankType: b.bank_type,
      bankLabel: getBank(b.bank_type).label,
      kind: b.kind as AccountKind,
      currency: b.currency,
      balance,
      balanceHome: balance === null ? null : (converter.convertLatest(balance, b.currency) ?? null),
      balanceAsOf: latest?.period_end ?? null,
      transactionCount: txCount.get(b.id) ?? 0,
    }
  })

  const ai = getAiSettings(profile)
  return {
    email: ctx.email,
    homeCurrency: home,
    ai: { keyState: ai.keyState, enabled: profile.ai_enabled, keyHint: profile.anthropic_key_hint },
    accounts,
    statements: statements.map((s) => ({
      id: s.id,
      bankId: s.bank_id,
      name: s.name,
      status: s.status,
      parser: s.parser,
      error: s.error,
      periodStart: s.period_start,
      periodEnd: s.period_end,
      balanceCheck: s.balance_check,
      transactionCount: s.transaction_count,
      duplicateCount: s.duplicate_count,
      uploadedAt: s.upload_date,
    })),
    transactions: txs.map((t) => ({
      id: t.id,
      bankId: t.bank_id,
      date: t.date,
      description: t.description,
      amount: Number(t.amount),
      currency: t.currency,
      amountHome: converter.convert(Number(t.amount), t.currency, t.date) ?? null,
      originalAmount: t.original_amount === null ? null : Number(t.original_amount),
      originalCurrency: t.original_currency,
      category: t.category,
      categorySource: t.category_source,
    })),
    fxMissing: converter.missing,
    today,
  }
}
