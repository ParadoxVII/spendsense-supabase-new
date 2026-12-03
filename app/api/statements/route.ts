import { createHash } from "node:crypto"
import { after, NextResponse } from "next/server"
import { extractPdfText, MAX_PDF_BYTES, PdfError } from "@/lib/parsing/extract-text"
import { getAiSettings, getContext } from "@/lib/server/context"
import { categorizePending, processStatement } from "@/lib/statements/process"

// AI extraction of a long statement can take a while.
export const maxDuration = 60

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status })
}

/** Upload a statement PDF to an account: extract text, parse, save. */
export async function POST(request: Request) {
  const ctx = await getContext()
  if (!ctx) return fail("Please sign in again.", 401)

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return fail("The upload was incomplete. Try again.")
  }
  const bankId = form.get("bankId")
  const file = form.get("file")
  if (typeof bankId !== "string" || !(file instanceof File)) return fail("Choose an account and a PDF.")
  if (file.size > MAX_PDF_BYTES) return fail("That file is over 4 MB. Statements are usually much smaller; check it's the right file.")
  if (file.size === 0) return fail("That file is empty.")

  // RLS makes this return nothing for someone else's account.
  const { data: bank } = await ctx.supabase.from("banks").select("id").eq("id", bankId).maybeSingle()
  if (!bank) return fail("Account not found.", 404)

  const bytes = new Uint8Array(await file.arrayBuffer())
  const sha256 = createHash("sha256").update(bytes).digest("hex")

  const { data: existing } = await ctx.supabase
    .from("statements")
    .select("id")
    .eq("bank_id", bankId)
    .eq("file_sha256", sha256)
    .maybeSingle()
  if (existing) return fail("You've already uploaded this file to this account.", 409)

  let text: string
  try {
    text = (await extractPdfText(bytes)).text
  } catch (error) {
    return fail(error instanceof PdfError ? error.message : "This PDF couldn't be read.")
  }

  const { data: statement, error } = await ctx.supabase
    .from("statements")
    .insert({ bank_id: bankId, name: file.name.slice(0, 200) || "statement.pdf", raw_text: text || null, file_sha256: sha256 })
    .select("id")
    .single()
  if (error || !statement) return fail("Couldn't save the statement. Try again.", 500)

  const ai = getAiSettings(ctx.profile)
  let outcome
  try {
    outcome = await processStatement(ctx.supabase, statement.id, ai, bytes)
  } catch {
    await ctx.supabase
      .from("statements")
      .update({ status: "failed", error: "Something went wrong while reading this statement. Try parsing it again." })
      .eq("id", statement.id)
    return fail("Something went wrong while reading this statement.", 500)
  }

  // Categorise after responding, so the upload feels fast.
  if (ai.apiKey && ai.enabled && outcome.inserted > 0) {
    const { supabase, userId } = ctx
    after(() => categorizePending(supabase, userId, ai.apiKey!))
  }

  return NextResponse.json({ statementId: statement.id, ...outcome })
}
