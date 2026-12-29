-- Keep-alive heartbeat. Replaces ping().
--
-- Supabase pauses free-tier projects without "sufficient user database
-- activity" over 7 days, and suggests a few requests to the database each day:
-- https://supabase.com/docs/guides/platform/free-project-pausing
-- ping() was `select true` twice a week, and the project was paused anyway.
-- heartbeat() does a real write and read, and leaves a record of each day's
-- beats so gaps are easy to spot in the dashboard.

create table if not exists public.heartbeats (
  day date primary key,
  beats integer not null default 1,
  last_beat_at timestamptz not null default now()
);

-- RLS with no policies, and no privileges: only heartbeat() touches this table.
alter table public.heartbeats enable row level security;
revoke all on public.heartbeats from public, anon, authenticated;

-- Records a beat and returns how many there have been today (UTC). The app
-- calls it with the anon key, which is public, so anyone can call it directly.
-- To keep that harmless it takes no input, writes at most once every 10
-- seconds, and never keeps more than a month of rows.
create or replace function public.heartbeat() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  today constant date := (now() at time zone 'utc')::date;
  beats_today integer;
begin
  delete from public.heartbeats where day < today - 30;

  insert into public.heartbeats as h (day) values (today)
  on conflict (day) do update set beats = h.beats + 1, last_beat_at = now()
    where h.last_beat_at < now() - interval '10 seconds'
  returning h.beats into beats_today;

  -- Too soon after the last beat: nothing written, so report the current count.
  if beats_today is null then
    select h.beats into beats_today from public.heartbeats as h where h.day = today;
  end if;

  return beats_today;
end;
$$;
revoke execute on function public.heartbeat() from public;
grant execute on function public.heartbeat() to anon, authenticated;

drop function if exists public.ping();
