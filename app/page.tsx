import Link from "next/link"
import { BarChart3, ChevronRight, FileUp, Globe, KeyRound, ShieldCheck } from "lucide-react"
import { ThemeToggle } from "@/components/theme-toggle"
import { Button } from "@/components/ui/button"

// Signed-in visitors are redirected to /dashboard by the middleware.

const FEATURES = [
  {
    icon: FileUp,
    title: "Upload the PDF, that's it",
    body: "Chase UK statements and Amex UK activity exports are read directly, with every running balance checked. Overlapping statements are de-duplicated.",
  },
  {
    icon: Globe,
    title: "One currency for everything",
    body: "Pick your home currency. Pounds, euros and dollars are converted at the European Central Bank rate on the day each transaction happened.",
  },
  {
    icon: KeyRound,
    title: "Any bank, with your own AI key",
    body: "Add your Anthropic API key and Claude reads statements from any bank and sorts spending into categories. You pay Anthropic directly, cents per statement.",
  },
]

export default function WelcomePage() {
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-7 w-7 text-primary" aria-hidden />
          <span className="text-xl font-semibold">SpendSense</span>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Button asChild variant="outline">
            <Link href="/auth/login">Sign in</Link>
          </Button>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-3xl px-4 py-20 text-center">
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
            See where your money goes, <span className="text-primary">from your statements</span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-muted-foreground">
            Upload the PDFs your bank already gives you. SpendSense turns them into one clear picture of income, spending and
            balances across every account and currency. No bank logins, no open-banking connections.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/auth/sign-up">
                Get started <ChevronRight className="ml-1 h-4 w-4" aria-hidden />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/auth/login">I have an account</Link>
            </Button>
          </div>
        </section>

        <section className="mx-auto grid max-w-6xl gap-4 px-4 pb-16 md:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-xl border bg-card p-6 shadow-sm">
              <f.icon className="mb-4 h-6 w-6 text-primary" aria-hidden />
              <h2 className="font-semibold">{f.title}</h2>
              <p className="mt-2 text-sm text-muted-foreground">{f.body}</p>
            </div>
          ))}
        </section>

        <section className="mx-auto max-w-6xl px-4 pb-20">
          <div className="flex flex-col items-start gap-4 rounded-xl border bg-card p-6 shadow-sm sm:flex-row sm:items-center">
            <ShieldCheck className="h-8 w-8 shrink-0 text-primary" aria-hidden />
            <p className="text-sm text-muted-foreground">
              Your data is only visible to you: every table is protected by row-level security. PDFs are read and discarded;
              only the text and transactions are kept, and you can delete any statement or account at any time.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-6 text-sm text-muted-foreground">
          <span>SpendSense</span>
          <span>A hobby project. Not financial advice.</span>
        </div>
      </footer>
    </div>
  )
}
