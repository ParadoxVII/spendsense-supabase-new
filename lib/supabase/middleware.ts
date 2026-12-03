import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"
import type { Database } from "@/lib/database.types"

// Pages that need a signed-in user.
const PROTECTED = ["/dashboard", "/settings"]
// Pages a signed-in user has no reason to see.
const SIGNED_OUT_ONLY = ["/auth/login", "/auth/sign-up", "/auth/forgot-password"]

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) => supabaseResponse.cookies.set(name, value, options))
        },
      },
    },
  )

  // Do not run code between createServerClient and getUser(): it refreshes
  // the session cookie, and skipping it logs users out at random.
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const path = request.nextUrl.pathname
  const redirectTo = (pathname: string, keepNext = false) => {
    const url = request.nextUrl.clone()
    url.pathname = pathname
    url.search = keepNext ? `?next=${encodeURIComponent(path)}` : ""
    const response = NextResponse.redirect(url)
    // Carry over any refreshed auth cookies.
    supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie))
    return response
  }

  if (!user && PROTECTED.some((p) => path === p || path.startsWith(`${p}/`))) {
    return redirectTo("/auth/login", true)
  }
  if (user && (path === "/" || SIGNED_OUT_ONLY.includes(path))) {
    return redirectTo("/dashboard")
  }

  return supabaseResponse
}
