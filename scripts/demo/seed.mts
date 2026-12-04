// Seeds the three demo users (see scripts/demo/data.ts) into Supabase and
// writes their statement PDFs to demo/pdfs/ so you can try uploading them.
//
//   npm run demo:seed                 # local Supabase (keys read from `supabase status`)
//   npm run demo:seed -- --pdfs-only  # just write the PDFs
//   npm run demo:seed -- --allow-remote   # a hosted project; needs SUPABASE_SERVICE_ROLE_KEY
//
// Re-running resets the demo users (they are deleted and recreated).
// Statements go through the real pipeline (PDF -> text -> parser -> dedupe);
// "other bank" statements are stored as if Claude had read them, so the demo
// works without an API key.

import { execSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import type { Database, Json } from "../../lib/database.types"
import { extractPdfText } from "../../lib/parsing/extract-text"
import { withDedupeKeys } from "../../lib/parsing/dedupe"
import { insertTransactions, processStatement } from "../../lib/statements/process"
import { buildProfiles, type DemoAccount, type DemoProfile, type DemoStatement } from "./data"
import { renderAmexActivity, renderChaseUk, renderGeneric } from "./render"

type Db = SupabaseClient<Database>

const args = new Set(process.argv.slice(2))
const today = new Date().toISOString().slice(0, 10)
const outDir = path.resolve("demo/pdfs")

function localKeys(): { url: string; serviceKey: string } {
  const env = execSync("supabase status -o env", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
  const get = (name: string) => env.match(new RegExp(`^${name}="?([^"\\n]+)"?$`, "m"))?.[1]
  const url = get("API_URL")
  const serviceKey = get("SERVICE_ROLE_KEY")
  if (!url || !serviceKey) throw new Error("Couldn't read local Supabase keys. Is `supabase start` running?")
  return { url, serviceKey }
}

function connect(): Db {
  let url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
  let serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceKey) ({ url, serviceKey } = localKeys())
  const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(url ?? "")
  if (!isLocal && !args.has("--allow-remote")) {
    throw new Error(`Refusing to seed ${url}. Pass --allow-remote to seed a hosted project.`)
  }
  console.log(`Seeding ${url}`)
  return createClient<Database>(url!, serviceKey!, { auth: { persistSession: false, autoRefreshToken: false } })
}

async function renderStatement(profile: DemoProfile, account: DemoAccount, statement: DemoStatement): Promise<Uint8Array> {
  if (account.bankType === "chase_uk") {
    return renderChaseUk(statement, {
      holder: profile.fullName,
      addressLines: ["Flat 4, 21 Example Road", "London", "E1 6AN"],
      accountNumber: "12345678",
      sortCode: "60-84-07",
    })
  }
  if (account.bankType === "amex_uk") {
    return renderAmexActivity(statement, {
      holder: profile.fullName,
      accountEnding: "41007",
      cardName: `American Express ${account.name.replace(/^Amex /, "")} Card`,
      printedAt: new Date(`${statement.periodEnd}T18:02:00Z`),
    })
  }
  return renderGeneric(statement, {
    institution: account.institution ?? account.name,
    holder: profile.fullName,
    accountId: account.currency === "EUR" ? "PT50 0000 0000 0000 0000 0000 0" : "Account ••••4821",
    currency: account.currency,
  })
}

/** A custom-range statement overlapping two months, to show de-duplication. */
function overlapStatement(account: DemoAccount): DemoStatement | null {
  const [a, b] = account.statements.slice(-3, -1)
  if (!a || !b) return null
  const start = `${a.periodStart.slice(0, 8)}16`
  const end = `${b.periodStart.slice(0, 8)}15`
  const before = a.transactions.filter((t) => t.date < start)
  const opening = Math.round((a.openingBalance + before.reduce((s, t) => s + t.amount, 0)) * 100) / 100
  const transactions = [...a.transactions, ...b.transactions].filter((t) => t.date >= start && t.date <= end)
  const closing = Math.round((opening + transactions.reduce((s, t) => s + t.amount, 0)) * 100) / 100
  return { periodStart: start, periodEnd: end, openingBalance: opening, closingBalance: closing, transactions }
}

async function resetUser(db: Db, profile: DemoProfile): Promise<string> {
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw error
    const existing = data.users.find((u) => u.email === profile.email)
    if (existing) {
      await db.auth.admin.deleteUser(existing.id)
      break
    }
    if (data.users.length < 200) break
  }
  const { data, error } = await db.auth.admin.createUser({
    email: profile.email,
    password: profile.password,
    email_confirm: true,
    user_metadata: { full_name: profile.fullName },
  })
  if (error || !data.user) throw error ?? new Error("createUser failed")
  const userId = data.user.id
  await db.from("profiles").upsert({ user_id: userId, home_currency: profile.homeCurrency })
  return userId
}

async function applyCategories(db: Db, bankId: string, statement: DemoStatement) {
  const keyed = withDedupeKeys(statement.transactions)
  const byCategory = new Map<string, string[]>()
  for (const t of keyed) byCategory.set(t.category, [...(byCategory.get(t.category) ?? []), t.dedupeKey])
  for (const [category, keys] of byCategory) {
    await db.from("transactions").update({ category, category_source: "ai" }).eq("bank_id", bankId).in("dedupe_key", keys).is("category", null)
  }
}

async function seedAccount(db: Db | null, userId: string, profile: DemoProfile, account: DemoAccount) {
  let bank = { id: "" }
  if (db) {
    const { data, error } = await db
      .from("banks")
      .insert({ user_id: userId, bank_type: account.bankType, name: account.name, currency: account.currency, kind: account.kind, logo: account.bankType })
      .select("id")
      .single()
    if (error || !data) throw error
    bank = data
  }

  const statements: { statement: DemoStatement; label: string; showcase?: "overlap" | "needs-key" | "missing-entry" }[] =
    account.statements.filter((s) => s.transactions.length > 0).map((s) => ({ statement: s, label: s.periodStart.slice(0, 7) }))
  if (account.key === "maya-chase") {
    const overlap = overlapStatement(account)
    if (overlap) statements.push({ statement: overlap, label: `custom ${overlap.periodStart} to ${overlap.periodEnd}`, showcase: "overlap" })
  }
  if (account.key === "leo-atlantico") statements[statements.length - 1].showcase = "needs-key"
  if (account.key === "sam-amex") statements[statements.length - 2].showcase = "missing-entry"

  const dir = path.join(outDir, profile.email.split("@")[0], account.key)
  await mkdir(dir, { recursive: true })

  for (const { statement, label, showcase } of statements) {
    let pdf = await renderStatement(profile, account, statement)
    let { text } = await extractPdfText(pdf)
    if (showcase === "missing-entry") {
      // Simulate a misread: the page says one more transaction than it shows.
      text = text.replace(/Transactions (\d+) Transactions?/, (_, n) => `Transactions ${Number(n) + 1} Transactions`)
    }
    const fileName = `${account.name} ${label}.pdf`
    await writeFile(path.join(dir, fileName), pdf)
    if (!db) continue

    const uploadDate = new Date(`${statement.periodEnd}T09:00:00Z`)
    uploadDate.setUTCDate(uploadDate.getUTCDate() + 2)
    const { data: row, error: insertError } = await db
      .from("statements")
      .insert({
        bank_id: bank.id,
        name: fileName,
        raw_text: text,
        file_sha256: createHash("sha256").update(pdf).digest("hex"),
        upload_date: (uploadDate.toISOString() < new Date().toISOString() ? uploadDate : new Date()).toISOString(),
      })
      .select("id")
      .single()
    if (insertError || !row) throw insertError
    pdf = new Uint8Array() // not needed any more

    if (account.bankType !== "other" || showcase === "needs-key") {
      // Real pipeline, no AI (demo users have no API key).
      const outcome = await processStatement(db, row.id, { apiKey: null, enabled: false })
      console.log(`  ${fileName}: ${outcome.status}, ${outcome.inserted} new, ${outcome.duplicates} duplicate`)
    } else {
      // Stored as Claude would have extracted it.
      const { inserted, duplicates } = await insertTransactions(db, {
        userId,
        bankId: bank.id,
        statementId: row.id,
        currency: account.currency,
        transactions: statement.transactions,
      })
      await db
        .from("statements")
        .update({
          status: "parsed",
          parser: "ai:claude-opus-5-5",
          period_start: statement.periodStart,
          period_end: statement.periodEnd,
          opening_balance: statement.openingBalance,
          closing_balance: statement.closingBalance,
          balance_check: "passed",
          transaction_count: statement.transactions.length,
          duplicate_count: duplicates,
          parsed: statement.transactions.map(({ date, description, amount }) => ({ date, description, amount })) as unknown as Json,
          processed_at: new Date().toISOString(),
        })
        .eq("id", row.id)
      console.log(`  ${fileName}: parsed (pre-extracted), ${inserted} new`)
    }
    await applyCategories(db, bank.id, statement)
  }
}

async function main() {
  const profiles = buildProfiles(today)
  const db = args.has("--pdfs-only") ? null : connect()
  for (const profile of profiles) {
    console.log(`${profile.fullName} <${profile.email}>`)
    const userId = db ? await resetUser(db, profile) : ""
    for (const account of profile.accounts) await seedAccount(db, userId, profile, account)
  }
  console.log(`\nPDFs written to ${path.relative(process.cwd(), outDir)}/`)
  if (db) console.log(`Sign in as any demo user with password "${profiles[0].password}".`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
