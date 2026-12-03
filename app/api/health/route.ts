import { createClient } from "@supabase/supabase-js"
import { NextResponse } from "next/server"
import type { Database } from "@/lib/database.types"

export const dynamic = "force-dynamic"

/**
 * Liveness check that runs a trivial query in Postgres (public.ping()),
 * which is what keeps a free-tier Supabase project from being paused for
 * inactivity. Pinged by .github/workflows/keep-alive.yml. No user data.
 */
export async function GET() {
  const supabase = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await supabase.rpc("ping")
  const ok = !error && data === true
  return NextResponse.json({ ok }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } })
}
