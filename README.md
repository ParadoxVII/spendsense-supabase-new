# SpendSense

See where your money goes, from the statements your bank already gives you.

Upload PDF statements from your bank and card accounts. SpendSense turns them into transactions, removes duplicates from
overlapping statements, converts everything to your home currency, and shows income, spending, categories and balances in one
place. No bank logins or open-banking connections.

**Live:** https://v0-spendsense-supabase.vercel.app

## Features

- **Statement parsing without AI** for Chase UK current accounts and American Express UK activity exports. Every Chase row is
  checked against the printed running balance; Amex exports are checked against the stated transaction count.
- **Any other bank with your own Anthropic API key** (bring your own key). Claude Opus 5.5 reads the PDF, the balance check
  verifies it, and Claude Haiku 5.5 sorts transactions into categories. Keys are encrypted (AES-256-GCM) and never sent to the
  browser.
- **Overlapping statements are de-duplicated**, so uploading a monthly statement and a custom date range never double counts.
- **Multi-currency**: pick a home currency; each transaction is converted at the European Central Bank rate for its date
  ([Frankfurter](https://frankfurter.dev), free, no key).
- Overview (30-day KPIs, monthly income vs spending, categories, top merchants), accounts and statements, searchable
  transactions with editable categories, settings.

## How it works

```
PDF ──► text (unpdf) ──► bank parser ──checks pass──► de-duplicate ──► transactions
                              │                           ▲
                              └─ no parser / checks fail ─┴─ Claude (user's key) ──► checks
```

| Piece | Where |
| --- | --- |
| Upload endpoint | `app/api/statements/route.ts` |
| Pipeline (parse, AI fallback, dedupe, save) | `lib/statements/process.ts` |
| Hand-written parsers | `lib/parsing/parsers/` |
| AI extraction and categories | `lib/parsing/ai.ts` |
| Currency conversion | `lib/fx.ts` |
| Dashboard numbers (income vs transfers, etc.) | `lib/dashboard/analytics.ts` |
| Database schema and RLS | `supabase/migrations/` |

Stack: Next.js 15 (App Router, server actions), Supabase (Postgres, Auth, RLS), Tailwind + Radix UI, Recharts, Vitest.

## Local development

Prerequisites: Node 22, Docker, and the [Supabase CLI](https://supabase.com/docs/guides/cli).

```bash
npm ci
supabase start                      # local Postgres, Auth, and a mail catcher
supabase status -o env              # shows API_URL and ANON_KEY for the next step
```

Create `.env.development.local` (git-ignored):

```bash
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY from supabase status>
NEXT_PUBLIC_SITE_URL=http://localhost:3000
APP_ENCRYPTION_KEY=<output of: openssl rand -base64 32>
```

Then:

```bash
npm run demo:seed                   # three demo users + statement PDFs in demo/pdfs/
npm run dev                         # http://localhost:3000
```

Sign in as `maya@demo.spendsense.test`, `leo@demo.spendsense.test` or `sam@demo.spendsense.test`, password
`spendsense-demo`. Emails (sign-up confirmation, password reset) land in Mailpit at http://127.0.0.1:54324.

| Demo user | Shows |
| --- | --- |
| Maya Chen (London, GBP) | Chase UK + Amex card paid off monthly; an overlapping custom-range statement (de-duplicated) |
| Leo Martins (Lisbon, EUR) | A Portuguese bank read by AI, a GBP Chase account converted to EUR, a statement waiting for an API key |
| Sam Rivera (New York, USD) | Freelance income, a GBP Amex converted to USD, an export flagged for review |

All demo data is synthetic (`scripts/demo/data.ts`). The demo PDFs in `demo/pdfs/` are handy for trying uploads.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm test` | Unit tests (parsers end to end from generated PDFs, dedupe, FX, crypto, analytics) |
| `npm run typecheck` / `npm run lint` | TypeScript / ESLint |
| `npm run db:types` | Regenerate `lib/database.types.ts` from the local database |
| `npm run demo:seed` | Reset and seed demo users locally (`-- --pdfs-only` to just write PDFs) |

## Environment variables

| Variable | Required | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Supabase anon (public) key |
| `APP_ENCRYPTION_KEY` | for AI | 32 bytes, base64 (`openssl rand -base64 32`). Encrypts users' API keys. Changing it makes saved keys unreadable; users are asked to re-enter them. |
| `CRON_SECRET` | in production | Random string (`openssl rand -hex 32`) that `/api/health` requires. Set the same value in Vercel and as a GitHub Actions secret. |
| `NEXT_PUBLIC_SITE_URL` | no | Base URL for auth email links. Defaults to the URL the request came in on. |

## Deployment

- **App**: Vercel. Set the variables above in the Vercel project (Production and Preview), then redeploy.
- **Database**: merging to `main` runs `.github/workflows/deploy-supabase.yml`, which applies new files in
  `supabase/migrations/`. It needs these repository secrets: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_ID`,
  `SUPABASE_DB_PASSWORD`.
- **Supabase Auth → URL Configuration**: Site URL = the Vercel URL; add `https://<vercel-domain>/**` to Redirect URLs, or
  password-reset links fall back to the home page.
- **Keep-alive**: Supabase pauses free-tier projects that don't get a few database requests a day. `/api/health` writes a
  heartbeat row, and is called every 6 hours by `.github/workflows/keep-alive.yml` and every 4 hours by the schedule in
  `vercel.json`. Both send `CRON_SECRET`; other requests get a 401. The `heartbeats` table shows the last month. Set the
  `APP_URL` repository variable if the domain changes.
- **CI**: `.github/workflows/ci.yml` runs typecheck, lint, tests and a build on every PR.

## Troubleshooting

- **Everything fails / the Supabase URL doesn't resolve**: the free-tier project was paused. Restore it from the Supabase
  dashboard.
- **Password reset returns 500 after a restore** with `column ... does not exist` in the auth logs: the auth service's schema
  upgrade didn't finish. Restart the project (Project Settings → General → Restart project).
- **Password reset returns 429**: Supabase's built-in email sender allows only a few emails per hour. Wait, or configure custom
  SMTP under Authentication → SMTP Settings.
- **A statement shows "Check needed"**: its transactions don't add up to the printed balances (or count). With an API key,
  "Parse again" asks Claude to read it; otherwise check the PDF is the bank's original.

## Adding a bank parser

1. Add a parser in `lib/parsing/parsers/` implementing `StatementParser` (`detect` + `parse`), and register it in
   `parsers/index.ts`.
2. Add the bank to `lib/banks.ts` and to the `banks_bank_type_check` constraint (new migration).
3. Add a renderer for its layout in `scripts/demo/render.ts` and tests like `chase-uk.test.ts`: real-shaped text (values made
   up) plus generated PDFs end to end. Never commit real statements.

## Privacy

Every table has row-level security; users only ever see their own rows, and signed-out visitors see nothing. PDFs are read in
memory and discarded; the extracted text is kept so statements can be re-parsed. AI is off unless a user adds their own key,
and then only the statement being read (or transaction descriptions, for categories) is sent to Anthropic.
