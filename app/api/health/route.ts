import { createClient } from "@supabase/supabase-js"
import { NextResponse } from "next/server"
import type { Database } from "@/lib/database.types"

export const dynamic = "force-dynamic"

/**
 * Liveness check that writes and reads a row in Postgres (public.heartbeat()),
 * which is what keeps a free-tier Supabase project from being paused for
 * inactivity. Called several times a day by .github/workflows/keep-alive.yml
 * and by the Vercel schedule in vercel.json. No user data.
 *
 * Both callers send CRON_SECRET as a bearer token (Vercel does so by itself).
 * Anyone else is turned away before the database is touched.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401, headers: { "cache-control": "no-store" } })
  }

  const supabase = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: beatsToday, error } = await supabase.rpc("heartbeat")
  if (error) console.error("Health check: heartbeat failed:", error.message)
  const ok = !error && beatsToday > 0
  return NextResponse.json(ok ? { ok, beatsToday } : { ok }, {
    status: ok ? 200 : 503,
    headers: { "cache-control": "no-store" },
  })
}
