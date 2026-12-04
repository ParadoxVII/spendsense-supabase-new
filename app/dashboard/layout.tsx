import type React from "react"
import Link from "next/link"
import { BarChart3, LogOut } from "lucide-react"
import { Nav } from "@/components/app/nav"
import { ThemeToggle } from "@/components/theme-toggle"
import { Button } from "@/components/ui/button"
import { signOut } from "@/lib/actions/auth"
import { getDashboardData } from "@/lib/dashboard/get-data"

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const data = await getDashboardData()
  const attention = data.statements.filter((s) => s.status !== "parsed").length

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 pt-3">
          <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
            <BarChart3 className="h-6 w-6 text-primary" aria-hidden />
            SpendSense
          </Link>
          <div className="flex items-center gap-2">
            <span className="hidden max-w-[16rem] truncate text-sm text-muted-foreground sm:inline">{data.email}</span>
            <ThemeToggle />
            <form action={signOut}>
              <Button type="submit" variant="ghost" size="sm" className="gap-2" aria-label="Sign out">
                <LogOut className="h-4 w-4" aria-hidden />
                <span className="hidden sm:inline">Sign out</span>
              </Button>
            </form>
          </div>
        </div>
        <div className="mx-auto max-w-6xl px-2">
          <Nav attention={attention} />
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
    </div>
  )
}
