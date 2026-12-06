-- ============================================================================
-- SheVeils Order Management — 009: Cleanup Duplicate Staff & Team Admin RPCs
-- Safe idempotent script: preserves all order history while removing duplicate
-- staff rows created during re-registration.
-- ============================================================================

-- 1. Safely consolidate the 3 active team accounts by exact email:
--    * mdbelalhosen5432@gmail.com -> Belal (owner)
--    * sajid@gmail.com            -> Sajid (staff)
--    * azmir@gmail.com            -> Azmir (owner)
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

  -- Ensure all 3 active accounts exist in public.staff with exact names & roles
  if v_belal_id is not null then
    insert into public.staff (id, name, role)
    values (v_belal_id, 'Belal', 'owner')
    on conflict (id) do update
      set name = 'Belal',
          role = 'owner';
  end if;

  if v_sajid_id is not null then
    insert into public.staff (id, name, role)
    values (v_sajid_id, 'Sajid', 'staff')
    on conflict (id) do update
      set name = 'Sajid',
          role = 'staff';
  end if;

  if v_azmir_id is not null then
    insert into public.staff (id, name, role)
    values (v_azmir_id, 'Azmir', 'owner')
    on conflict (id) do update
      set name = 'Azmir',
          role = 'owner';
  end if;

  -- Merge & delete any duplicate public.staff rows for Belal / Sajid / Azmir
  for v_dup in
    select s.id, s.name, s.duty_schedule
    from public.staff s
    where s.id not in (
      select x.uid
      from (
        values (v_belal_id), (v_sajid_id), (v_azmir_id)
      ) as x(uid)
      where x.uid is not null
    )
    and (
      lower(btrim(s.name)) in ('belal', 'sajid', 'azmir')
      or lower(s.name) like '%belal%'
      or lower(s.name) like '%sajid%'
      or lower(s.name) like '%azmir%'
    )
  loop
    v_target_id := case
      when lower(v_dup.name) like '%azmir%' then v_azmir_id
      when lower(v_dup.name) like '%sajid%' then v_sajid_id
      when lower(v_dup.name) like '%belal%' then v_belal_id
      else null
    end;

    if v_target_id is not null and v_target_id <> v_dup.id then
      -- Reassign order ownership and audit logs so zero history is lost
      update public.orders
      set created_by = v_target_id
      where created_by = v_dup.id;

      update public.orders
      set updated_by = v_target_id
      where updated_by = v_dup.id;

      update public.order_events
      set staff_id = v_target_id
      where staff_id = v_dup.id;

      -- Carry over duty_schedule if the active account doesn't have one yet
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

      -- Remove stale duty_schedules entry from settings JSON if present
      update public.settings
      set company = jsonb_set(
        company,
        '{duty_schedules}',
        coalesce(company->'duty_schedules', '{}'::jsonb) - v_dup.id::text
      )
      where id = 1
        and company ? 'duty_schedules';

      -- Delete duplicate staff record
      delete from public.staff where id = v_dup.id;

      -- Also clean up the orphaned old auth.users record (never touches the 3 active emails)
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
    end if;
  end loop;
end;
$$;

-- 2. Owner-only RPC: Fetch staff list along with auth.users email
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

-- 3. Owner-only RPC: Merge a duplicate staff member's orders/events into a kept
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
