"use server"

import { revalidatePath } from "next/cache"
import { after } from "next/server"
import { getBank, isBankType, type AccountKind } from "@/lib/banks"
import { isCategory } from "@/lib/categories"
import { encryptSecret, isEncryptionConfigured } from "@/lib/crypto"
import { isSupportedCurrency } from "@/lib/fx"
import { validateApiKey } from "@/lib/parsing/ai"
import { getAiSettings, getContext } from "@/lib/server/context"
import { categorizePending, processStatement, rebuildAccountTransactions } from "@/lib/statements/process"

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string }

const NOT_SIGNED_IN: ActionResult = { ok: false, error: "Please sign in again." }
const KINDS: AccountKind[] = ["current", "savings", "credit_card"]

function refresh() {
  revalidatePath("/dashboard", "layout")
}

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

export async function addAccount(input: { bankType: string; name: string; currency: string; kind: string }): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return NOT_SIGNED_IN
  if (!isBankType(input.bankType)) return { ok: false, error: "Pick a bank." }
  const name = input.name.trim() || getBank(input.bankType).label
  if (name.length > 60) return { ok: false, error: "Keep the name under 60 characters." }
  if (!isSupportedCurrency(input.currency)) return { ok: false, error: "Pick a currency." }
  if (!KINDS.includes(input.kind as AccountKind)) return { ok: false, error: "Pick an account type." }

  const { error } = await ctx.supabase.from("banks").insert({
    user_id: ctx.userId,
    bank_type: input.bankType,
    name,
    currency: input.currency,
    kind: input.kind,
    logo: input.bankType,
  })
  if (error) return { ok: false, error: "Couldn't add the account. Try again." }
  refresh()
  return { ok: true }
}

export async function updateAccount(id: string, input: { name: string; currency: string; kind: string }): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return NOT_SIGNED_IN
  const name = input.name.trim()
  if (!name || name.length > 60) return { ok: false, error: "Give the account a name (up to 60 characters)." }
  if (!isSupportedCurrency(input.currency)) return { ok: false, error: "Pick a currency." }
  if (!KINDS.includes(input.kind as AccountKind)) return { ok: false, error: "Pick an account type." }

  const { data: before } = await ctx.supabase.from("banks").select("currency").eq("id", id).single()
  const { error } = await ctx.supabase.from("banks").update({ name, currency: input.currency, kind: input.kind }).eq("id", id)
  if (error) return { ok: false, error: "Couldn't save the account." }
  if (before && before.currency !== input.currency) {
    // Stored amounts are in the account currency; keep them consistent.
    await ctx.supabase.from("transactions").update({ currency: input.currency }).eq("bank_id", id)
  }
  refresh()
  return { ok: true }
}

export async function deleteAccount(id: string): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return NOT_SIGNED_IN
  const { error } = await ctx.supabase.from("banks").delete().eq("id", id)
  if (error) return { ok: false, error: "Couldn't delete the account." }
  refresh()
  return { ok: true }
}

// ---------------------------------------------------------------------------
// Statements
// ---------------------------------------------------------------------------

export async function deleteStatement(id: string): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return NOT_SIGNED_IN
  const { data: statement } = await ctx.supabase.from("statements").select("bank_id").eq("id", id).single()
  if (!statement) return { ok: false, error: "Statement not found." }
  const { error } = await ctx.supabase.from("statements").delete().eq("id", id)
  if (error) return { ok: false, error: "Couldn't delete the statement." }
  // Restore transactions that overlapping statements also contain.
  await rebuildAccountTransactions(ctx.supabase, statement.bank_id)
  refresh()
  return { ok: true }
}

export async function reprocessStatement(id: string): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return NOT_SIGNED_IN
  const ai = getAiSettings(ctx.profile)
  try {
    const outcome = await processStatement(ctx.supabase, id, ai)
    if (ai.apiKey && ai.enabled && outcome.inserted > 0) {
      const { supabase, userId } = ctx
      after(() => categorizePending(supabase, userId, ai.apiKey!))
    }
    refresh()
    if (outcome.status === "parsed") return { ok: true, message: `Read ${outcome.inserted + outcome.duplicates} transactions.` }
    return { ok: false, error: outcome.message ?? "This statement still couldn't be read." }
  } catch {
    return { ok: false, error: "Something went wrong while reading this statement." }
  }
}

// ---------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------

export async function setTransactionCategory(id: string, category: string | null): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return NOT_SIGNED_IN
  if (category !== null && !isCategory(category)) return { ok: false, error: "Unknown category." }
  const { error } = await ctx.supabase
    .from("transactions")
    .update({ category, category_source: category ? "user" : null })
    .eq("id", id)
  if (error) return { ok: false, error: "Couldn't update the category." }
  refresh()
  return { ok: true }
}

export async function categorizeNow(): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return NOT_SIGNED_IN
  const ai = getAiSettings(ctx.profile)
  if (!ai.apiKey || !ai.enabled) return { ok: false, error: "Add your Anthropic API key in Settings first." }
  const count = await categorizePending(ctx.supabase, ctx.userId, ai.apiKey)
  refresh()
  return count ? { ok: true, message: `Categorised ${count} transactions.` } : { ok: true, message: "Nothing left to categorise." }
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export async function updatePreferences(input: { homeCurrency: string; aiEnabled: boolean }): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return NOT_SIGNED_IN
  if (!isSupportedCurrency(input.homeCurrency)) return { ok: false, error: "Pick a currency." }
  const { error } = await ctx.supabase
    .from("profiles")
    .update({ home_currency: input.homeCurrency, ai_enabled: input.aiEnabled })
    .eq("user_id", ctx.userId)
  if (error) return { ok: false, error: "Couldn't save your settings." }
  refresh()
  revalidatePath("/settings")
  return { ok: true }
}

export async function saveApiKey(rawKey: string): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return NOT_SIGNED_IN
  const key = rawKey.trim()
  if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key)) {
    return { ok: false, error: "That doesn't look like an Anthropic API key (it should start with sk-ant-)." }
  }
  if (!isEncryptionConfigured()) {
    return { ok: false, error: "Saving keys isn't set up on this server (APP_ENCRYPTION_KEY is missing)." }
  }
  const check = await validateApiKey(key)
  if (!check.ok) return { ok: false, error: check.reason }

  const { error } = await ctx.supabase
    .from("profiles")
    .update({ anthropic_key_ciphertext: encryptSecret(key), anthropic_key_hint: key.slice(-4), ai_enabled: true })
    .eq("user_id", ctx.userId)
  if (error) return { ok: false, error: "Couldn't save the key." }
  revalidatePath("/settings")
  refresh()
  return { ok: true, message: "Key saved. Statements SpendSense couldn't read before can now be parsed again." }
}

export async function removeApiKey(): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return NOT_SIGNED_IN
  const { error } = await ctx.supabase
    .from("profiles")
    .update({ anthropic_key_ciphertext: null, anthropic_key_hint: null })
    .eq("user_id", ctx.userId)
  if (error) return { ok: false, error: "Couldn't remove the key." }
  revalidatePath("/settings")
  refresh()
  return { ok: true }
}
