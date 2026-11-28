-- Only the app's server may set a person's role, approval, "Cindy Verified" mark, ratings
-- and clean counts.
--
-- 1. The "manage own row" rules let a signed-in person write any column of their own profile,
--    cleaner and host rows. A trigger adds the column-level limit. The server (service role)
--    and the database's own SECURITY DEFINER functions (sign-up, ratings, clean counts) are
--    unaffected.
-- 2. The sign-up function copied whatever role the sign-up request asked for, including
--    'admin'. It now only ever creates hosts and cleaners; the admin invite page sets the
--    admin role from the server.
--
-- Paste the WHOLE file into the Supabase SQL Editor and press Run. It tests itself using one
-- existing host and one existing cleaner, and saves nothing if any check fails.

begin;

create or replace function public.protect_account_columns()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  -- Columns only the server may set, with the value a brand-new row gets.
  locked jsonb := tg_argv[0]::jsonb;
  col text;
begin
  -- Deliberately NOT security definer: current_user must be whoever is really writing.
  if current_user not in ('anon', 'authenticated') then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if tg_op = 'DELETE' or (tg_op = 'INSERT' and tg_table_name = 'profiles') then
    raise exception 'only the app can do this on %', tg_table_name using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    -- Sign-up and profile saves "insert or update", so don't refuse: reset to safe values.
    return jsonb_populate_record(new, locked);
  end if;

  for col in select jsonb_object_keys(locked) loop
    if (to_jsonb(new) -> col) is distinct from (to_jsonb(old) -> col) then
      raise exception 'only the app can change %.%', tg_table_name, col using errcode = '42501';
    end if;
  end loop;
  return new;
end
$$;

drop trigger if exists protect_account_columns on public.profiles;
create trigger protect_account_columns
  before insert or update or delete on public.profiles
  for each row execute function public.protect_account_columns(
    '{"role": null, "is_test_account": true}');

drop trigger if exists protect_account_columns on public.cleaners;
create trigger protect_account_columns
  before insert or update or delete on public.cleaners
  for each row execute function public.protect_account_columns(
    '{"status": "pending", "admin_notes": null, "cindy_verified_at": null, "cindy_verified_by": null, "rating_avg": null, "rating_count": 0, "cleans_completed": 0}');

drop trigger if exists protect_account_columns on public.customers;
create trigger protect_account_columns
  before insert or update or delete on public.customers
  for each row execute function public.protect_account_columns(
    '{"status": "pending", "status_reviewed_at": null, "admin_notes": null, "cindy_verified_at": null, "cindy_verified_by": null, "rating_avg": null, "rating_count": 0, "cleans_completed": 0}');

-- A cleaner may read their application, never write it (the app only writes it as the server).
drop policy if exists "cleaner manages own application" on public.cleaner_applications;
drop policy if exists "cleaner reads own application" on public.cleaner_applications;
create policy "cleaner reads own application" on public.cleaner_applications
  for select using (auth.uid() = cleaner_id);

-- Sign-up: the same function as 0004, except for which roles it accepts.
create or replace function public.handle_new_user()
  returns trigger
  language plpgsql
  security definer
  set search_path to 'public'
as $function$
declare
  meta   jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  -- The sign-up request chooses only between these two. Never 'admin': anyone can send it.
  v_role text := case when meta->>'role' = 'cleaner' then 'cleaner' else 'customer' end;
begin
  insert into public.profiles (id, role, full_name, phone)
  values (new.id, v_role::user_role, meta->>'full_name', meta->>'phone')
  on conflict (id) do nothing;

  if v_role = 'customer' then
    insert into public.customers (id, bio, address, lat, lng, preferred_service_type)
    values (
      new.id,
      meta->>'bio',
      meta->>'address',
      nullif(meta->>'lat', '')::float8,
      nullif(meta->>'lng', '')::float8,
      nullif(meta->>'preferred_service_type', '')::service_type
    )
    on conflict (id) do nothing;

  elsif v_role = 'cleaner' then
    insert into public.cleaners (
      id, bio, service_types, hourly_rate, years_experience, languages, status, address
    )
    values (
      new.id,
      meta->>'bio',
      coalesce(array(select jsonb_array_elements_text(meta->'service_types')), '{}'),
      nullif(meta->>'hourly_rate', '')::numeric,
      nullif(meta->>'years_experience', '')::int,
      coalesce(array(select jsonb_array_elements_text(meta->'languages')), '{}'),
      'pending',
      meta->>'address'
    )
    on conflict (id) do nothing;

    insert into public.cleaner_applications (cleaner_id, status, submitted_at)
    select new.id, 'pending', now()
    where not exists (
      select 1 from public.cleaner_applications where cleaner_id = new.id
    );
  end if;

  return new;
end;
$function$;

-- Self-test: a signed-in host, a signed-in cleaner, then a sign-up asking to be admin.
do $test$
declare
  v_host uuid;
  v_cleaner uuid;
  v_rows int;
  v_new uuid := gen_random_uuid();
  v_role text;
begin
  select c.id into v_host from public.customers c join public.profiles p on p.id = c.id
    where p.role = 'customer' limit 1;
  select c.id into v_cleaner from public.cleaners c join public.profiles p on p.id = c.id
    where p.role = 'cleaner' limit 1;
  if v_host is null or v_cleaner is null then
    raise exception 'The test needs at least one host account and one cleaner account';
  end if;

  perform set_config('request.jwt.claim.sub', v_host::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_host, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Normal saves must still work.
  update public.profiles set full_name = full_name where id = v_host;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then raise exception 'Check failed: a host can no longer edit their name'; end if;
  insert into public.customers as c (id) values (v_host) on conflict (id) do update set bio = c.bio;

  -- These must be refused.
  begin
    update public.profiles set role = 'admin' where id = v_host;
    raise exception 'Check failed: a user can still make themselves admin';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.customers set rating_count = rating_count + 1 where id = v_host;
    raise exception 'Check failed: a host can still change their own rating';
  exception when insufficient_privilege then null;
  end;

  reset role;
  perform set_config('request.jwt.claim.sub', v_cleaner::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_cleaner, 'role', 'authenticated')::text, true);
  set local role authenticated;

  insert into public.cleaners as c (id) values (v_cleaner) on conflict (id) do update set bio = c.bio;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then raise exception 'Check failed: a cleaner can no longer save their profile'; end if;

  begin
    update public.cleaners
      set status = (case when status = 'suspended' then 'approved' else 'suspended' end)::public.cleaner_status
      where id = v_cleaner;
    raise exception 'Check failed: a cleaner can still change their own approval';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.cleaners set cindy_verified_at = now() where id = v_cleaner;
    raise exception 'Check failed: a cleaner can still verify themselves';
  exception when insufficient_privilege then null;
  end;
  update public.cleaner_applications set status = 'approved' where cleaner_id = v_cleaner;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then raise exception 'Check failed: a cleaner can still edit their application'; end if;

  reset role;

  -- A pretend sign-up, undone straight away by the error raised on purpose.
  begin
    insert into auth.users (id, email, raw_user_meta_data)
      values (v_new, 'lock-test-' || v_new || '@example.invalid', '{"role": "admin"}');
    select role::text into v_role from public.profiles where id = v_new;
    raise exception using errcode = 'ZZ001', message = 'undo the pretend sign-up';
  exception when sqlstate 'ZZ001' then null;
  end;
  if v_role is distinct from 'customer' then
    raise exception 'Check failed: sign-up can still create an admin';
  end if;
end
$test$;

commit;

select 'Security lock is on. All checks passed.' as result;
