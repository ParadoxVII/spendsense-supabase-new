import type React from "react"
import Link from "next/link"
import { BarChart3 } from "lucide-react"
import { ThemeToggle } from "@/components/theme-toggle"

// Signed-in users are redirected away from sign-in pages by the middleware.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-5">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <BarChart3 className="h-6 w-6 text-primary" aria-hidden />
          SpendSense
        </Link>
        <ThemeToggle />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pb-16 pt-8 sm:items-center sm:pt-0">{children}</main>
    </div>
  )
}
