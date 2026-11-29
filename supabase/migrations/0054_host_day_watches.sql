-- Days a host is looking for a cleaner.
--
--   day        the date
--   flex_group days saved together as "flexible days" for ONE clean (the same id the requests
--              sent from them carry in bookings.clean_group_id); null for a single day
--   notify     true when the host asked to be told when a cleaner becomes free that day
--   seen_cleaner_ids  cleaners already free when the host asked (they can see those already),
--              so only a NEW cleaner raises an alert
--   notified_at set when the alert went out; each watched day alerts once until asked again
--
-- RLS is on with no policies: only the app's server (service role) reads or writes this.
-- Apply by hand in the Supabase SQL Editor. Until it runs, the calendar works as before and
-- the "Notify me" buttons are simply not shown.

create table if not exists public.host_day_watches (
  id               uuid primary key default gen_random_uuid(),
  host_id          uuid not null references public.profiles(id) on delete cascade,
  day              date not null,
  flex_group       uuid,
  notify           boolean not null default false,
  seen_cleaner_ids uuid[] not null default '{}',
  notified_at      timestamptz,
  created_at       timestamptz not null default now(),
  constraint host_day_watches_host_day unique (host_id, day)
);

create index if not exists host_day_watches_armed_idx
  on public.host_day_watches (day) where notify and notified_at is null;

alter table public.host_day_watches enable row level security;

-- When the host allowed these notifications (null = never asked / not allowed).
alter table public.customers add column if not exists day_alerts_ok_at timestamptz;

notify pgrst, 'reload schema';

select 'Done. Hosts can now be notified about free days.' as result;
