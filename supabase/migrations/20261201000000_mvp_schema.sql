-- SpendSense MVP schema.
--
-- Written to apply cleanly both to a fresh database (after the earlier
-- migrations) and to the hosted project, which had drifted: RLS policies
-- and an extra trigger were created by hand in the dashboard.
--
-- Parsing moves out of SQL triggers and into the app (lib/parsing), so the
-- old trigger/router machinery is removed. Existing statements are marked
-- 'pending' and re-parsed by the app from their stored raw_text.

-- ---------------------------------------------------------------------------
-- 0. Remove the old in-database parsing pipeline
-- ---------------------------------------------------------------------------
drop trigger if exists statements_parse_chase_numbers_trigger on public.statements;
drop trigger if exists trigger_statements_router on public.statements;
drop function if exists public.parse_chase_statement();
drop function if exists public.router_parse_statement();
drop function if exists public.fn_parse_chase_v2(text);
drop table if exists public.bank_definitions;

-- ---------------------------------------------------------------------------
-- 1. Profiles: per-user settings (home currency, AI key)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  home_currency text not null default 'GBP' check (home_currency ~ '^[A-Z]{3}$'),
  ai_enabled boolean not null default true,
  -- AES-256-GCM ciphertext; the key lives only in the app server's env
  -- (APP_ENCRYPTION_KEY), so this column is useless on its own.
  anthropic_key_ciphertext text,
  anthropic_key_hint text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Users can view their own profile" on public.profiles;
create policy "Users can view their own profile" on public.profiles
  for select using (auth.uid() = user_id);
drop policy if exists "Users can insert their own profile" on public.profiles;
create policy "Users can insert their own profile" on public.profiles
  for insert with check (auth.uid() = user_id);
drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile" on public.profiles
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile for every new user.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

insert into public.profiles (user_id)
select id from auth.users
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. Banks (accounts): catalog id, currency, account kind
-- ---------------------------------------------------------------------------
alter table public.banks add column if not exists currency text not null default 'GBP';
alter table public.banks add column if not exists kind text not null default 'current';

-- Map the old free-form bank ids onto the catalog in lib/banks.ts.
update public.banks set bank_type = case lower(bank_type)
  when 'chase' then 'chase_uk'
  when 'chase_uk' then 'chase_uk'
  when 'amex' then 'amex_uk'
  when 'amex_uk' then 'amex_uk'
  else 'other'
end;
update public.banks set kind = 'credit_card' where bank_type = 'amex_uk';

alter table public.banks drop constraint if exists banks_currency_check;
alter table public.banks add constraint banks_currency_check check (currency ~ '^[A-Z]{3}$');
alter table public.banks drop constraint if exists banks_kind_check;
alter table public.banks add constraint banks_kind_check check (kind in ('current', 'savings', 'credit_card'));
alter table public.banks drop constraint if exists banks_bank_type_check;
alter table public.banks add constraint banks_bank_type_check check (bank_type in ('chase_uk', 'amex_uk', 'other'));
alter table public.banks drop constraint if exists banks_name_check;
alter table public.banks add constraint banks_name_check check (char_length(name) between 1 and 60);
alter table public.banks alter column logo set default 'default';

alter table public.banks enable row level security;
drop policy if exists "Users can view their own banks" on public.banks;
create policy "Users can view their own banks" on public.banks
  for select using (auth.uid() = user_id);
drop policy if exists "Users can insert their own banks" on public.banks;
create policy "Users can insert their own banks" on public.banks
  for insert with check (auth.uid() = user_id);
drop policy if exists "Users can update their own banks" on public.banks;
create policy "Users can update their own banks" on public.banks
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete their own banks" on public.banks;
create policy "Users can delete their own banks" on public.banks
  for delete using (auth.uid() = user_id);

create index if not exists banks_user_id_idx on public.banks (user_id);

-- ---------------------------------------------------------------------------
-- 3. Statements: processing status and parse results
-- ---------------------------------------------------------------------------
alter table public.statements add column if not exists status text not null default 'pending';
alter table public.statements add column if not exists parser text;
alter table public.statements add column if not exists error text;
alter table public.statements add column if not exists period_start date;
alter table public.statements add column if not exists period_end date;
alter table public.statements add column if not exists opening_balance numeric(14, 2);
alter table public.statements add column if not exists closing_balance numeric(14, 2);
alter table public.statements add column if not exists balance_check text;
alter table public.statements add column if not exists transaction_count integer not null default 0;
alter table public.statements add column if not exists duplicate_count integer not null default 0;
alter table public.statements add column if not exists file_sha256 text;
-- Normalized parse result, kept so transactions can be rebuilt after an
-- overlapping statement is deleted without re-parsing (or re-paying for AI).
alter table public.statements add column if not exists parsed jsonb;
alter table public.statements add column if not exists processed_at timestamptz;

-- Old trigger outputs: superseded by the transactions table.
alter table public.statements drop column if exists processed;
alter table public.statements drop column if exists parsed_text;
alter table public.statements drop column if exists initial_balance;
alter table public.statements drop column if exists final_balance;
alter table public.statements drop column if exists passes_check;

update public.statements set status = 'pending' where raw_text is not null;
update public.statements set status = 'failed', error = 'No text was extracted from this file. Please upload it again.'
  where raw_text is null;

alter table public.statements drop constraint if exists statements_status_check;
alter table public.statements add constraint statements_status_check
  check (status in ('pending', 'parsed', 'needs_review', 'unsupported', 'failed'));
alter table public.statements drop constraint if exists statements_balance_check_check;
alter table public.statements add constraint statements_balance_check_check
  check (balance_check is null or balance_check in ('passed', 'failed', 'unavailable'));

create unique index if not exists statements_bank_file_unique
  on public.statements (bank_id, file_sha256) where file_sha256 is not null;
create index if not exists statements_bank_id_idx on public.statements (bank_id);

alter table public.statements enable row level security;
drop policy if exists "Users can view their own statements" on public.statements;
create policy "Users can view their own statements" on public.statements
  for select using (exists (select 1 from public.banks b where b.id = statements.bank_id and b.user_id = auth.uid()));
drop policy if exists "Users can insert their own statements" on public.statements;
create policy "Users can insert their own statements" on public.statements
  for insert with check (exists (select 1 from public.banks b where b.id = statements.bank_id and b.user_id = auth.uid()));
drop policy if exists "Users can update their own statements" on public.statements;
create policy "Users can update their own statements" on public.statements
  for update using (exists (select 1 from public.banks b where b.id = statements.bank_id and b.user_id = auth.uid()));
drop policy if exists "Users can delete their own statements" on public.statements;
create policy "Users can delete their own statements" on public.statements
  for delete using (exists (select 1 from public.banks b where b.id = statements.bank_id and b.user_id = auth.uid()));

-- ---------------------------------------------------------------------------
-- 4. Transactions: one row per real-world transaction, de-duplicated per
--    account so overlapping statements don't double count.
-- ---------------------------------------------------------------------------
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  bank_id uuid not null references public.banks (id) on delete cascade,
  statement_id uuid references public.statements (id) on delete cascade,
  date date not null,
  description text not null,
  -- Signed, in the account's currency: negative = money out.
  amount numeric(14, 2) not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  original_amount numeric(14, 2),
  original_currency text check (original_currency is null or original_currency ~ '^[A-Z]{3}$'),
  category text,
  category_source text check (category_source is null or category_source in ('ai', 'user')),
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  constraint transactions_bank_dedupe_unique unique (bank_id, dedupe_key)
);

create index if not exists transactions_user_date_idx on public.transactions (user_id, date desc);
create index if not exists transactions_statement_idx on public.transactions (statement_id);

alter table public.transactions enable row level security;
drop policy if exists "Users can view their own transactions" on public.transactions;
create policy "Users can view their own transactions" on public.transactions
  for select using (auth.uid() = user_id);
drop policy if exists "Users can insert their own transactions" on public.transactions;
create policy "Users can insert their own transactions" on public.transactions
  for insert with check (
    auth.uid() = user_id
    and exists (select 1 from public.banks b where b.id = transactions.bank_id and b.user_id = auth.uid())
  );
drop policy if exists "Users can update their own transactions" on public.transactions;
create policy "Users can update their own transactions" on public.transactions
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete their own transactions" on public.transactions;
create policy "Users can delete their own transactions" on public.transactions
  for delete using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 5. Least privilege: nothing here is meant for signed-out visitors.
-- ---------------------------------------------------------------------------
revoke all on public.profiles, public.banks, public.statements, public.transactions from anon;

-- ---------------------------------------------------------------------------
-- 6. Health check: a query that reaches Postgres without touching user data.
--    Called by /api/health (pinged by the keep-alive workflow) so a quiet
--    free-tier project isn't paused for inactivity.
-- ---------------------------------------------------------------------------
create or replace function public.ping() returns boolean
language sql stable set search_path = '' as $$ select true $$;
revoke execute on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
