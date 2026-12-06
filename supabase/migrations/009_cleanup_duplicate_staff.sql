-- ============================================================================
-- SheVeils Order Management — 009: Cleanup Duplicate Staff & Team Admin RPCs
-- Keeps ONLY:
--   1. mdbelalhosen5432@gmail.com -> Belal (owner)
--   2. azmir@gmail.com            -> Azmir (owner)
--   3. sajid@gmail.com            -> Sajid (staff)
-- Safely transfers all old orders/events before deleting extra accounts.
-- ============================================================================

alter table public.staff
  add column if not exists duty_schedule jsonb not null default '{}'::jsonb;

do $$
declare
  v_belal_id uuid;
  v_sajid_id uuid;
  v_azmir_id uuid;
  v_dup record;
  v_target_id uuid;
  v_dup_sched jsonb;
  v_keep_sched jsonb;
begin
  select id into v_belal_id
  from auth.users
  where lower(email) = 'mdbelalhosen5432@gmail.com'
  order by created_at desc
  limit 1;

  select id into v_sajid_id
  from auth.users
  where lower(email) = 'sajid@gmail.com'
  order by created_at desc
  limit 1;

  select id into v_azmir_id
  from auth.users
  where lower(email) = 'azmir@gmail.com'
  order by created_at desc
  limit 1;

  if v_belal_id is null or v_sajid_id is null or v_azmir_id is null then
    raise exception 'Missing one of the 3 required auth.users emails (mdbelalhosen5432@gmail.com, azmir@gmail.com, sajid@gmail.com)';
  end if;

  -- 1. Ensure the 3 real accounts exist with exact name & role
  insert into public.staff (id, name, role)
  values
    (v_belal_id, 'Belal', 'owner'),
    (v_azmir_id, 'Azmir', 'owner'),
    (v_sajid_id, 'Sajid', 'staff')
  on conflict (id) do update
    set name = excluded.name,
        role = excluded.role;

  -- 2. Transfer orders/events and delete ALL other staff rows
  for v_dup in
    select s.id, s.name, s.duty_schedule, lower(coalesce(u.email, '')) as email
    from public.staff s
    left join auth.users u on u.id = s.id
    where s.id not in (v_belal_id, v_sajid_id, v_azmir_id)
  loop
    v_target_id := case
      when v_dup.email like '%azmir%' or lower(v_dup.name) like '%azmir%' then v_azmir_id
      when v_dup.email like '%sajid%' or lower(v_dup.name) like '%sajid%' then v_sajid_id
      else v_belal_id
    end;

    update public.orders
    set created_by = v_target_id
    where created_by = v_dup.id;

    update public.orders
    set updated_by = v_target_id
    where updated_by = v_dup.id;

    update public.order_events
    set staff_id = v_target_id
    where staff_id = v_dup.id;

    v_dup_sched := coalesce(v_dup.duty_schedule, '{}'::jsonb);
    select coalesce(duty_schedule, '{}'::jsonb)
    into v_keep_sched
    from public.staff
    where id = v_target_id;

    if (v_keep_sched = '{}'::jsonb or v_keep_sched is null) and v_dup_sched <> '{}'::jsonb then
      update public.staff
      set duty_schedule = v_dup_sched
      where id = v_target_id;
    end if;

    update public.settings
    set company = jsonb_set(
      company,
      '{duty_schedules}',
      coalesce(company->'duty_schedules', '{}'::jsonb) - v_dup.id::text
    )
    where id = 1
      and company ? 'duty_schedules';

    delete from public.staff where id = v_dup.id;

    begin
      delete from auth.users
      where id = v_dup.id
        and lower(coalesce(email, '')) not in (
          'mdbelalhosen5432@gmail.com',
          'sajid@gmail.com',
          'azmir@gmail.com'
        );
    exception when others then
      null;
    end;
  end loop;
end;
$$;

-- 3. Owner-only RPC: Fetch staff list along with auth.users email
create or replace function public.get_team_members_with_email()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not public.is_owner() then
    raise exception 'FORBIDDEN: Owner access only';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'name', s.name,
        'role', s.role,
        'email', coalesce(u.email, ''),
        'duty_schedule', coalesce(s.duty_schedule, '{}'::jsonb),
        'created_at', s.created_at
      )
      order by s.role asc, s.name asc, s.created_at asc
    )
    from public.staff s
    left join auth.users u on u.id = s.id
  ), '[]'::jsonb);
end;
$$;

-- 4. Owner-only RPC: Merge a duplicate staff member's orders/events into a kept
--    staff account and delete the duplicate staff row safely.
create or replace function public.merge_and_remove_staff(
  p_remove_id uuid,
  p_keep_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_remove_row record;
  v_keep_row record;
begin
  if not public.is_owner() then
    raise exception 'FORBIDDEN: Owner access only';
  end if;

  if p_remove_id is null then
    raise exception 'VALIDATION_ERROR: Target staff ID is required';
  end if;

  if p_remove_id = v_uid then
    raise exception 'VALIDATION_ERROR: You cannot remove your own active account';
  end if;

  select * into v_remove_row from public.staff where id = p_remove_id;
  if not found then
    raise exception 'NOT_FOUND: Staff member not found';
  end if;

  if p_keep_id is not null then
    if p_keep_id = p_remove_id then
      raise exception 'VALIDATION_ERROR: Target keep ID must be different from removed ID';
    end if;

    select * into v_keep_row from public.staff where id = p_keep_id;
    if not found then
      raise exception 'NOT_FOUND: Target account to keep was not found';
    end if;

    update public.orders
    set created_by = p_keep_id
    where created_by = p_remove_id;

    update public.orders
    set updated_by = p_keep_id
    where updated_by = p_remove_id;

    update public.order_events
    set staff_id = p_keep_id
    where staff_id = p_remove_id;

    if coalesce(v_keep_row.duty_schedule, '{}'::jsonb) = '{}'::jsonb
       and coalesce(v_remove_row.duty_schedule, '{}'::jsonb) <> '{}'::jsonb then
      update public.staff
      set duty_schedule = v_remove_row.duty_schedule
      where id = p_keep_id;
    end if;
  end if;

  update public.settings
  set company = jsonb_set(
    company,
    '{duty_schedules}',
    coalesce(company->'duty_schedules', '{}'::jsonb) - p_remove_id::text
  )
  where id = 1
    and company ? 'duty_schedules';

  delete from public.staff where id = p_remove_id;

  return jsonb_build_object(
    'removed_id', p_remove_id,
    'kept_id', p_keep_id
  );
end;
$$;

revoke all on function public.get_team_members_with_email() from public;
revoke all on function public.merge_and_remove_staff(uuid, uuid) from public;
grant execute on function public.get_team_members_with_email() to authenticated;
grant execute on function public.merge_and_remove_staff(uuid, uuid) to authenticated;

-- 5. Verify final 3 rows:
select s.id, u.email, s.name, s.role
from public.staff s
join auth.users u on u.id = s.id
order by s.role, s.name;
