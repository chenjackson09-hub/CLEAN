-- ============================================================================
-- 0056_housekeeping_timer.sql
--
-- A timer inside the database that calls the app every 10 minutes, so requests
-- close, reminders go out and held phone messages are sent on time even when
-- nobody has the app open (see lib/housekeeping.ts). The GitHub job stays as a
-- backup; running both is harmless because everything is once-only.
--
-- Changes no table and no data. Safe to run again (the job is replaced by name).
--
-- If CRON_SECRET is set in Vercel, the same value must also be stored here, once,
-- by running this in the SQL Editor (never save the value in this repository):
--     select vault.create_secret('<the same value>', 'cindy_cron_secret');
-- Without that secret the call is sent without it, which the app accepts only
-- while CRON_SECRET is not set.
--
-- Check it works (after 10 minutes): the newest rows should show status 200.
--     select status_code, created from net._http_response order by created desc limit 5;
--
-- To stop the timer:
--     select cron.unschedule('cindy-housekeeping');
--
-- When the site moves to its own domain, change the address below and run again.
-- ============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'cindy-housekeeping',
  '*/10 * * * *',
  $job$
  select net.http_get(
    url := 'https://clean-roan.vercel.app/api/cron/housekeeping',
    headers := coalesce(
      (select jsonb_build_object('Authorization', 'Bearer ' || decrypted_secret)
         from vault.decrypted_secrets
        where name = 'cindy_cron_secret'
        limit 1),
      '{}'::jsonb
    ),
    timeout_milliseconds := 60000
  );
  $job$
);
