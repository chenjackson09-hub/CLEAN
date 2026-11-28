-- Cleaners' availability is no longer readable straight from the database. Hosts still see it:
-- the app's server fetches it for them. Cleaners keep their own rows through
-- "cleaner manages own availability".
drop policy if exists "public read availability" on public.cleaner_availability;

select 'Done. Availability is now private.' as result;
