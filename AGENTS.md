# AGENTS.md

Guidance for coding agents (and humans) working on SpendSense. Read README.md for setup.

## Commands

```bash
npm test               # Vitest: parsers (PDF -> text -> parse), dedupe, FX, crypto, analytics
npm run typecheck      # tsc --noEmit
npm run lint           # next lint (ESLint 9 flat config)
npm run build          # type and lint errors fail the build
npm run db:types       # after any migration: regenerate lib/database.types.ts
npm run demo:seed      # reset demo users on LOCAL Supabase (refuses remote without --allow-remote)
supabase db reset      # rebuild the local DB from migrations (wipes local data)
```

Run `npm test` and `npm run typecheck` before you finish. If you touched parsing, also run `npm run demo:seed`; every demo
statement except the deliberate showcase cases must come out `parsed`.

## Architecture

- `app/` Next.js App Router. `app/dashboard/*` pages are server components that read `getDashboardData()`
  (`lib/dashboard/get-data.ts`, cached per request) and render client components from `components/app/`.
- `app/api/statements/route.ts` is the only upload path (multipart PDF). `lib/actions/app.ts` holds server actions;
  `lib/actions/auth.ts` holds the auth forms' actions.
- `lib/statements/process.ts` is the pipeline: hand-written parser → AI fallback → dedupe → save → status.
- `lib/parsing/` is pure and testable apart from `ai.ts` and `extract-text.ts`. Parsers take extracted text and return
  `ParseResult` with `balanceCheck` / `countCheck`.
- `lib/server/context.ts` gives you the signed-in user, profile and decrypted AI settings. Server only.
- `middleware.ts` + `lib/supabase/middleware.ts` refresh the session and protect `/dashboard/**`.

## Invariants (easy to break, expensive to fix)

- **Amounts are signed, in the account's currency, negative = money out**, from the account holder's point of view (card
  purchases are negative, card payments positive). Money arithmetic goes through integer cents (`lib/parsing/money.ts`).
- **Dedupe keys are persisted.** `withDedupeKeys` / `normalizeDescription` (`lib/parsing/dedupe.ts`) decide what counts as the
  same transaction across overlapping statements. Changing either one silently breaks dedupe for existing data, so it needs a
  data migration.
- **Parsers must not change descriptions of already-supported formats** for the same reason.
- **Migrations are append-only.** Never edit a migration that has been merged to `main`; merging deploys to production.
  Write migrations to be idempotent (`if not exists`, `drop ... if exists`), because the hosted DB has drifted before.
- **Every table has RLS** with `auth.uid()` policies, and `anon` has no table privileges. New tables need the same.
  Security-definer functions must `set search_path = ''` and revoke execute from `anon` and `authenticated` unless they're meant
  to be public (like `heartbeat()`).
- **Users' Anthropic keys never reach the browser or logs.** They're only decrypted in `getAiSettings()` and used in
  `lib/parsing/ai.ts`. Anything importing them must be `server-only`.
- **AI never runs on a page view**, only on an upload or an explicit user action ("Parse again", "Categorise"), so browsing
  never costs the user money.
- **Demo and test data is synthetic.** Never commit real statements, names, addresses or account numbers. Fixtures mirror
  real layouts with made-up values.

## AI usage (bring your own key)

- Statement extraction: `claude-opus-5-5`, structured output via `client.beta.messages.parse` + `betaZodOutputFormat`, with
  server-side refusal fallbacks (`fallbacks: "default"`). Results are verified by the balance check.
- Categories: `claude-haiku-5-5` with `messages.parse`, effort `low`, batches of 150, fixed list in `lib/categories.ts`.
- Map SDK errors to user-facing messages with the typed error classes (see `describeApiError`), never string matching.

## UI conventions

- Theme tokens live in `app/globals.css` (brand green `--primary`). Don't hard-code hex colours in components.
- Charts use the validated palette: income `--series-income` (blue), spending `--series-spending` (orange), with separate light
  and dark values. Bars ≤ 24px, 4px rounded data end, hairline grid, tooltip, legend, and a table view.
- Status colours (`--status-good/warning/critical`) are only for statement status, always with an icon and a label.
- Write user-facing errors as what happened plus what to do next. No stack traces, no "An error occurred".

## Adding a bank

See README → "Adding a bank parser". In short: parser + registry + `lib/banks.ts` + check constraint migration + renderer in
`scripts/demo/render.ts` + tests that cover real-shaped text and generated PDFs.
