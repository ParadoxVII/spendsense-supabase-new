import "server-only"
import Anthropic from "@anthropic-ai/sdk"
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod"
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod"
import { z } from "zod"
import { CATEGORIES, type Category } from "../categories"
import { fromCents, sumCents, toCents } from "./money"
import type { ParseResult } from "./types"

// Both AI features run on the user's own Anthropic API key (bring your own
// key); nothing here uses a shared key.
//
// - Statement extraction (fallback when no hand-written parser fits, or its
//   checks fail): Claude Opus 5.5. Accuracy matters more than cost here and
//   the balance check verifies the result. Server-side refusal fallbacks are
//   enabled so a misfiring safety classifier doesn't fail an upload.
// - Categorisation: Claude Haiku 5.5, cheap and fast for short labels.

export const EXTRACTION_MODEL = "claude-opus-5-5"
export const CATEGORY_MODEL = "claude-haiku-5-5"

export class AiError extends Error {}

function client(apiKey: string) {
  return new Anthropic({ apiKey, maxRetries: 2, timeout: 50_000 })
}

/** Cheap call (no tokens billed) to check a key before saving it. */
export async function validateApiKey(apiKey: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    await client(apiKey).models.retrieve(CATEGORY_MODEL)
    return { ok: true }
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) return { ok: false, reason: "Anthropic rejected this key." }
    if (error instanceof Anthropic.PermissionDeniedError) return { ok: false, reason: "This key doesn't have access to the models SpendSense uses." }
    if (error instanceof Anthropic.APIError) return { ok: false, reason: `Anthropic returned an error (${error.status}). Try again.` }
    return { ok: false, reason: "Couldn't reach Anthropic. Check your connection and try again." }
  }
}

function describeApiError(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) return "Your Anthropic API key was rejected. Update it in Settings."
  if (error instanceof Anthropic.PermissionDeniedError) return "Your Anthropic API key doesn't have access to the required model."
  if (error instanceof Anthropic.RateLimitError) return "Anthropic rate limit reached. Try again in a minute."
  if (error instanceof Anthropic.BadRequestError && /credit|billing/i.test(error.message)) {
    return "Your Anthropic account is out of credit."
  }
  if (error instanceof Anthropic.APIError) return `Anthropic returned an error (${error.status ?? "network"}).`
  if (error instanceof AiError) return error.message
  return "The AI request failed."
}

// ---------------------------------------------------------------------------
// Statement extraction
// ---------------------------------------------------------------------------

const ExtractionSchema = z.object({
  is_statement: z.boolean().describe("False if the document is not a bank or card statement / activity list."),
  currency: z.string().describe("ISO 4217 code of the account's currency, e.g. GBP."),
  period_start: z.string().nullable().describe("YYYY-MM-DD, or null if not shown."),
  period_end: z.string().nullable().describe("YYYY-MM-DD, or null if not shown."),
  opening_balance: z.number().nullable(),
  closing_balance: z.number().nullable(),
  transactions: z.array(
    z.object({
      date: z.string().describe("YYYY-MM-DD"),
      description: z.string().describe("Merchant or counterparty as printed, without reference numbers."),
      amount: z.number().describe("Signed, in the account currency. Negative = money out of the account holder's pocket."),
      original_amount: z.number().nullable().describe("Foreign-currency amount if shown, same sign as amount."),
      original_currency: z.string().nullable().describe("ISO code of original_amount, or null."),
    }),
  ),
})

const EXTRACTION_SYSTEM = `You extract transactions from bank and credit card statements for a personal finance app.

Return every transaction exactly once, in the order printed. Leave out balance lines ("opening balance", "balance brought forward", "closing balance"), subtotals, summary boxes, pending authorisations, and interest/fee projections that did not post.

Amounts are from the account holder's point of view: money leaving them (purchases, direct debits, card spending, transfers out, fees) is negative; money they receive (salary, refunds, transfers in, card payments that reduce what they owe) is positive. Use the account's currency for amount; if a foreign amount is printed, put it in original_amount/original_currency.

Balances are from the holder's point of view too: money owed on a credit card is a negative balance. Report opening_balance and closing_balance only if printed; never compute them.

If a date has no year, infer it from the statement period. Dates are YYYY-MM-DD. If the document is not a statement or list of account transactions, set is_statement to false and return no transactions.`

export async function extractWithAi(
  apiKey: string,
  input: { pdf?: Uint8Array; text: string; accountCurrency: string; isCreditCard: boolean },
): Promise<ParseResult> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = []
  if (input.pdf) {
    content.push({
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: Buffer.from(input.pdf).toString("base64") },
    })
  } else {
    content.push({ type: "text", text: `<statement_text>\n${input.text}\n</statement_text>` })
  }
  content.push({
    type: "text",
    text: `Extract this ${input.isCreditCard ? "credit card" : "bank account"} statement. The account's currency is ${input.accountCurrency} unless the statement clearly says otherwise.`,
  })

  let response
  try {
    response = await client(apiKey).beta.messages.parse({
      model: EXTRACTION_MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(ExtractionSchema) },
      system: EXTRACTION_SYSTEM,
      messages: [{ role: "user", content }],
    })
  } catch (error) {
    throw new AiError(describeApiError(error))
  }

  if (response.stop_reason === "refusal") throw new AiError("The AI declined to read this document.")
  if (response.stop_reason === "max_tokens") {
    throw new AiError("This statement is too long to read in one go. Try splitting it into smaller PDFs.")
  }
  const out = response.parsed_output
  if (!out) throw new AiError("The AI response couldn't be read.")
  if (!out.is_statement) throw new AiError("This doesn't look like a bank or card statement.")

  const transactions = out.transactions
    .filter((t) => /^\d{4}-\d{2}-\d{2}$/.test(t.date) && Number.isFinite(t.amount))
    .map((t) => ({
      date: t.date,
      description: t.description.trim() || "Unknown",
      amount: fromCents(toCents(t.amount)),
      ...(t.original_amount !== null && t.original_currency
        ? { originalAmount: fromCents(toCents(t.original_amount)), originalCurrency: t.original_currency.toUpperCase() }
        : {}),
    }))

  const warnings: string[] = []
  let balanceCheck: ParseResult["balanceCheck"] = "unavailable"
  if (out.opening_balance !== null && out.closing_balance !== null) {
    const ok = toCents(out.opening_balance) + sumCents(transactions.map((t) => t.amount)) === toCents(out.closing_balance)
    balanceCheck = ok ? "passed" : "failed"
    if (!ok) warnings.push("The AI's transactions don't add up to the statement's closing balance.")
  }

  return {
    parser: `ai:${response.model ?? EXTRACTION_MODEL}`,
    currency: /^[A-Z]{3}$/.test(out.currency) ? out.currency : input.accountCurrency,
    transactions,
    periodStart: out.period_start ?? undefined,
    periodEnd: out.period_end ?? undefined,
    openingBalance: out.opening_balance ?? undefined,
    closingBalance: out.closing_balance ?? undefined,
    balanceCheck,
    countCheck: "unavailable",
    warnings,
  }
}

// ---------------------------------------------------------------------------
// Categorisation
// ---------------------------------------------------------------------------

const CategorySchema = z.object({
  items: z.array(z.object({ id: z.number().int(), category: z.enum(CATEGORIES) })),
})

const CATEGORY_SYSTEM = `You label personal bank transactions with one spending category each.

Categories: ${CATEGORIES.join(", ")}.

Guidance: supermarkets are Groceries; restaurants, cafés, bars and food delivery are Eating out; public transport, taxis, ride hailing, bike hire and fuel are Transport; flights, hotels and holiday rentals are Travel; rent, mortgage and letting agents are Housing; energy, water, phone, internet and council tax are Bills & utilities; streaming and software subscriptions are Subscriptions; salary and other earnings are Income; moving money between the person's own accounts, paying off a credit card and peer-to-peer transfers to friends are Transfers; bank charges and interest are Fees & interest. Use Other only when nothing fits.`

export interface CategoryInput {
  description: string
  amount: number
}

/** Returns one category per input, in order. Batches large inputs. */
export async function categorizeWithAi(apiKey: string, inputs: CategoryInput[]): Promise<Category[]> {
  const result: Category[] = new Array(inputs.length).fill("Other")
  const BATCH = 150
  for (let start = 0; start < inputs.length; start += BATCH) {
    const batch = inputs.slice(start, start + BATCH)
    const lines = batch.map((t, i) => `${i}\t${t.amount < 0 ? "out" : "in"}\t${t.description}`).join("\n")
    let response
    try {
      response = await client(apiKey).messages.parse({
        model: CATEGORY_MODEL,
        max_tokens: 8000,
        output_config: { effort: "low", format: zodOutputFormat(CategorySchema) },
        system: CATEGORY_SYSTEM,
        messages: [
          {
            role: "user",
            content: `Categorise each transaction (id, direction, description). Return every id.\n\n${lines}`,
          },
        ],
      })
    } catch (error) {
      throw new AiError(describeApiError(error))
    }
    for (const item of response.parsed_output?.items ?? []) {
      if (item.id >= 0 && item.id < batch.length) result[start + item.id] = item.category
    }
  }
  return result
}
