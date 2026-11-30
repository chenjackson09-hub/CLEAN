-- ============================================================================
-- 0055_push_notifications.sql
--
-- Phone push notifications. Three NEW tables; nothing existing is changed.
--
--   push_subscriptions        one row per browser that turned push on
--   notification_preferences  one row per account: main switch + switched-off types
--   push_deliveries           one row per attempt to send a bell entry to a device
--                             (no message text), which also stops a repeat
--
-- All three are used by the server only (service role). RLS is on with no
-- policies, and the browser roles have no table rights at all.
--
-- Apply by hand in the Supabase SQL Editor. Until it runs, push simply does
-- nothing; bookings, chat, emails and the bell are unaffected.
-- ============================================================================

create table if not exists public.push_subscriptions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles(id) on delete cascade,
  endpoint        text not null unique,
  p256dh          text not null,
  auth            text not null,
  lang            text not null default 'he' check (lang in ('en', 'he')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  last_success_at timestamptz
);
create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

-- No row = everything on. Only what a person switched off is listed.
create table if not exists public.notification_preferences (
  user_id             uuid primary key references public.profiles(id) on delete cascade,
  push_enabled        boolean not null default true,
  disabled_categories text[] not null default '{}',
  updated_at          timestamptz not null default now()
);

-- notification_id deliberately has no foreign key: a chat entry in the bell is
-- replaced by a newer one, and the record of what was already sent must stay.
create table if not exists public.push_deliveries (
  id              uuid primary key default gen_random_uuid(),
  notification_id uuid not null,
  subscription_id uuid references public.push_subscriptions(id) on delete set null,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  kind            text not null,
  tag             text,
  status          text not null check (status in (
                    'sending', 'sent', 'held', 'retry', 'failed', 'removed',
                    'skipped_preference', 'skipped_stale', 'skipped_limit', 'skipped_read')),
  attempts        integer not null default 0,
  error_code      text,
  send_after      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint push_deliveries_once unique (notification_id, subscription_id)
);
create index if not exists push_deliveries_waiting_idx
  on public.push_deliveries (send_after) where status in ('held', 'retry');
create index if not exists push_deliveries_user_idx
  on public.push_deliveries (user_id, created_at desc);

alter table public.push_subscriptions       enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.push_deliveries          enable row level security;

revoke all on public.push_subscriptions       from anon, authenticated;
revoke all on public.notification_preferences from anon, authenticated;
revoke all on public.push_deliveries          from anon, authenticated;

notify pgrst, 'reload schema';
