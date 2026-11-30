-- A cleaner's row (address, map location, birth date and the rest) is readable only by that
-- cleaner and the app's server. Hosts see profiles through the server, which sends just what
-- the screen shows.
--
-- DEPLOY THE APP FIRST, then paste the WHOLE file into the Supabase SQL Editor and press Run.
-- It tests itself and changes nothing if a check fails.

begin;

drop policy if exists "public read approved cleaners" on public.cleaners;

do $test$
declare
  v_cleaner uuid;
  v_rows int;
begin
  select id into v_cleaner from public.cleaners limit 1;

  set local role anon;
  select count(*) into v_rows from public.cleaners;
  if v_rows <> 0 then raise exception 'Check failed: a logged-out visitor can still read cleaners'; end if;
  reset role;

  if v_cleaner is not null then
    perform set_config('request.jwt.claim.sub', v_cleaner::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_cleaner, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into v_rows from public.cleaners;
    if v_rows <> 1 then raise exception 'Check failed: a cleaner should see exactly their own row, saw %', v_rows; end if;
    reset role;
  end if;
end
$test$;

commit;

select 'Done. Cleaner details are now private.' as result;
