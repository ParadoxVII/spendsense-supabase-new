import "server-only"
import type { SupabaseClient } from "@supabase/supabase-js"
import { getBank } from "@/lib/banks"
import type { Database, Json } from "@/lib/database.types"
import { AiError, categorizeWithAi, extractWithAi } from "@/lib/parsing/ai"
import { withDedupeKeys } from "@/lib/parsing/dedupe"
import { pickParser } from "@/lib/parsing/parsers"
import { hasFailedCheck, type ParsedTransaction, type ParseResult } from "@/lib/parsing/types"

type Db = SupabaseClient<Database>
type StatementStatus = Database["public"]["Tables"]["statements"]["Row"]["status"]

export interface AiSettings {
  apiKey: string | null
  enabled: boolean
}

export interface ProcessOutcome {
  status: StatementStatus
  parser: string | null
  inserted: number
  duplicates: number
  message: string | null
}

/**
 * Parses a statement's stored text (and, for AI, the original PDF if we still
 * have it), replaces its transactions, and records how it went.
 *
 * Order of preference:
 *   1. the hand-written parser for the account's bank (free, deterministic);
 *   2. Claude, if the user has a key and the parser couldn't read the file or
 *      its balance/count checks failed;
 *   3. whatever we have, flagged for review.
 */
export async function processStatement(
  supabase: Db,
  statementId: string,
  ai: AiSettings,
  pdf?: Uint8Array,
): Promise<ProcessOutcome> {
  const { data: statement, error } = await supabase
    .from("statements")
    .select("id, bank_id, raw_text, banks!inner(id, user_id, bank_type, currency, kind)")
    .eq("id", statementId)
    .single()
  if (error || !statement) throw new Error("Statement not found")

  const bank = statement.banks
  const definition = getBank(bank.bank_type)
  const text = statement.raw_text ?? ""
  const warnings: string[] = []

  let result: ParseResult | null = null
  const parser = text ? pickParser(text, definition.parserId) : undefined
  // A statement for a quiet period can legitimately be empty; trust that only
  // when the statement itself confirms it (stated count or balances agree).
  let confirmedEmpty = false
  if (parser) {
    result = parser.parse(text)
    if (result.transactions.length === 0) {
      confirmedEmpty = result.countCheck === "passed" || result.balanceCheck === "passed"
      if (!confirmedEmpty) warnings.push("No transactions were found in this file.")
    }
  }

  if (result && confirmedEmpty) {
    await supabase.from("transactions").delete().eq("statement_id", statementId)
    await supabase
      .from("statements")
      .update({
        status: "parsed",
        parser: result.parser,
        error: null,
        period_start: result.periodStart ?? null,
        period_end: result.periodEnd ?? null,
        opening_balance: result.openingBalance ?? null,
        closing_balance: result.closingBalance ?? null,
        balance_check: result.balanceCheck,
        transaction_count: 0,
        duplicate_count: 0,
        parsed: [] as Json,
        processed_at: new Date().toISOString(),
      })
      .eq("id", statementId)
    return { status: "parsed", parser: result.parser, inserted: 0, duplicates: 0, message: "No transactions in this period." }
  }

  const deterministicIsGood = result && result.transactions.length > 0 && !hasFailedCheck(result)
  const aiAvailable = Boolean(ai.apiKey && ai.enabled)
  let aiError: string | null = null

  if (!deterministicIsGood && aiAvailable && (text || pdf)) {
    try {
      const aiResult = await extractWithAi(ai.apiKey!, {
        pdf,
        text,
        accountCurrency: bank.currency,
        isCreditCard: bank.kind === "credit_card",
      })
      // Keep the AI result unless the parser's was at least as trustworthy.
      if (!result || result.transactions.length === 0 || !hasFailedCheck(aiResult)) {
        result = aiResult
      }
    } catch (e) {
      aiError = e instanceof AiError ? e.message : "The AI request failed."
    }
  }

  if (!result || result.transactions.length === 0) {
    const status: StatementStatus = !parser && !aiAvailable ? "unsupported" : "failed"
    const message =
      status === "unsupported"
        ? ai.apiKey && !ai.enabled
          ? "SpendSense can't read this bank's statements without AI, which is turned off in Settings."
          : "SpendSense can't read this bank's statements by itself yet. Add your Anthropic API key in Settings and parse it again."
        : (aiError ?? warnings[0] ?? "No transactions could be read from this file.")
    await supabase
      .from("statements")
      .update({
        status,
        parser: result?.parser ?? null,
        error: message,
        transaction_count: 0,
        duplicate_count: 0,
        parsed: null,
        processed_at: new Date().toISOString(),
      })
      .eq("id", statementId)
    await supabase.from("transactions").delete().eq("statement_id", statementId)
    return { status, parser: result?.parser ?? null, inserted: 0, duplicates: 0, message }
  }

  if (result.currency !== bank.currency) {
    warnings.push(
      `This statement is in ${result.currency} but the account is set to ${bank.currency}. Check the account's currency.`,
    )
  }
  if (aiError) warnings.push(aiError)
  warnings.push(...result.warnings)

  const needsReview = hasFailedCheck(result) || result.currency !== bank.currency
  const status: StatementStatus = needsReview ? "needs_review" : "parsed"

  // Replace this statement's transactions (re-parse), then insert new ones;
  // transactions already stored from an overlapping statement are skipped.
  await supabase.from("transactions").delete().eq("statement_id", statementId)
  const { inserted, duplicates } = await insertTransactions(supabase, {
    userId: bank.user_id,
    bankId: bank.id,
    statementId,
    currency: bank.currency,
    transactions: result.transactions,
  })

  await supabase
    .from("statements")
    .update({
      status,
      parser: result.parser,
      error: warnings.length ? warnings.join(" ") : null,
      period_start: result.periodStart ?? null,
      period_end: result.periodEnd ?? null,
      opening_balance: result.openingBalance ?? null,
      closing_balance: result.closingBalance ?? null,
      balance_check: result.balanceCheck,
      transaction_count: result.transactions.length,
      duplicate_count: duplicates,
      parsed: result.transactions as unknown as Json,
      processed_at: new Date().toISOString(),
    })
    .eq("id", statementId)

  return { status, parser: result.parser, inserted, duplicates, message: warnings[0] ?? null }
}

export async function insertTransactions(
  supabase: Db,
  args: { userId: string; bankId: string; statementId: string; currency: string; transactions: ParsedTransaction[] },
): Promise<{ inserted: number; duplicates: number }> {
  if (args.transactions.length === 0) return { inserted: 0, duplicates: 0 }
  const rows = withDedupeKeys(args.transactions).map((tx) => ({
    user_id: args.userId,
    bank_id: args.bankId,
    statement_id: args.statementId,
    date: tx.date,
    description: tx.description,
    amount: tx.amount,
    currency: args.currency,
    original_amount: tx.originalAmount ?? null,
    original_currency: tx.originalCurrency ?? null,
    dedupe_key: tx.dedupeKey,
  }))
  const { data, error } = await supabase
    .from("transactions")
    .upsert(rows, { onConflict: "bank_id,dedupe_key", ignoreDuplicates: true })
    .select("id")
  if (error) throw new Error(`Couldn't save transactions: ${error.message}`)
  const inserted = data?.length ?? 0
  return { inserted, duplicates: rows.length - inserted }
}

/**
 * After a statement is deleted, transactions that only it had stored are
 * gone; re-insert any that overlapping statements of the same account also
 * contain (from their saved parse results, so no re-parsing or AI cost).
 */
export async function rebuildAccountTransactions(supabase: Db, bankId: string): Promise<void> {
  const { data: bank } = await supabase.from("banks").select("id, user_id, currency").eq("id", bankId).single()
  if (!bank) return
  const { data: statements } = await supabase
    .from("statements")
    .select("id, parsed")
    .eq("bank_id", bankId)
    .in("status", ["parsed", "needs_review"])
    .order("period_start", { ascending: true, nullsFirst: false })
  for (const s of statements ?? []) {
    if (!Array.isArray(s.parsed)) continue
    const parsed = s.parsed as unknown as ParsedTransaction[]
    await insertTransactions(supabase, {
      userId: bank.user_id,
      bankId,
      statementId: s.id,
      currency: bank.currency,
      transactions: parsed,
    })
    // "Already imported" = in this statement but stored from another one.
    const { count: owned } = await supabase
      .from("transactions")
      .select("id", { count: "exact", head: true })
      .eq("statement_id", s.id)
    await supabase
      .from("statements")
      .update({ duplicate_count: Math.max(0, parsed.length - (owned ?? 0)) })
      .eq("id", s.id)
  }
}

/**
 * Categorise a user's uncategorised transactions with Claude Haiku.
 * Best effort: failures leave transactions uncategorised.
 */
export async function categorizePending(supabase: Db, userId: string, apiKey: string, limit = 600): Promise<number> {
  const { data: pending } = await supabase
    .from("transactions")
    .select("id, description, amount")
    .eq("user_id", userId)
    .is("category", null)
    .order("date", { ascending: false })
    .limit(limit)
  if (!pending?.length) return 0

  let categories
  try {
    categories = await categorizeWithAi(apiKey, pending)
  } catch {
    return 0
  }

  // Group by category so this is one UPDATE per category, not per row.
  const byCategory = new Map<string, string[]>()
  pending.forEach((tx, i) => {
    const ids = byCategory.get(categories[i]) ?? []
    ids.push(tx.id)
    byCategory.set(categories[i], ids)
  })
  for (const [category, ids] of byCategory) {
    await supabase
      .from("transactions")
      .update({ category, category_source: "ai" })
      .in("id", ids)
      .is("category", null)
  }
  return pending.length
}
