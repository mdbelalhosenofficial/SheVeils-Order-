-- ============================================================================
-- SheVeils Order Management — 011 Migration: Strict Role Privacy & Audit Log
--   - Adds `get_team_roster()` & `get_app_settings()` RPCs so non-owner staff
--     never receive teammates' `role`, `position`, or `permissions` over network
--   - Adds `public.team_audit_logs` (Owner-only RLS)
--   - Logs duty, position/permission, and staff merge changes into audit logs
--   - Adds `get_owner_activity_logs(p_limit)` combining team & order activity
-- ============================================================================

-- 1. Owner-only Team Audit Log table
create table if not exists public.team_audit_logs (
  id bigserial primary key,
  actor_id uuid references public.staff(id) on delete set null,
  actor_name text,
  target_id uuid,
  target_name text,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_team_audit_logs_created_at
  on public.team_audit_logs (created_at desc);

alter table public.team_audit_logs enable row level security;

drop policy if exists team_audit_logs_owner_select on public.team_audit_logs;
create policy team_audit_logs_owner_select on public.team_audit_logs
  for select to authenticated
  using (public.is_owner());

-- 2. Sanitized Team Roster RPC (hides role/position/permissions from non-owners)
create or replace function public.get_team_roster()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not public.is_staff() then
    raise exception 'UNAUTHORIZED: Staff access required';
  end if;

  if public.is_owner() then
    return coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', s.id,
          'name', s.name,
          'role', s.role,
          'position', s.position,
          'position_preset', s.position_preset,
          'permissions', coalesce(s.permissions, '{}'::jsonb),
          'duty_schedule', coalesce(s.duty_schedule, '{}'::jsonb),
          'created_at', s.created_at
        )
        order by s.role asc, s.name asc, s.created_at asc
      )
      from public.staff s
    ), '[]'::jsonb);
  end if;

  -- Non-owners see ONLY id, name, duty_schedule, and created_at (uniform order by name)
  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'name', s.name,
        'duty_schedule', coalesce(s.duty_schedule, '{}'::jsonb),
        'created_at', s.created_at
      )
      order by s.name asc, s.created_at asc
    )
    from public.staff s
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.get_team_roster() from public;
grant execute on function public.get_team_roster() to authenticated;

-- 3. Sanitized App Settings RPC (strips other teammates' staff_profiles for non-owners)
create or replace function public.get_app_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_uid_txt text := auth.uid()::text;
  v_row record;
  v_company jsonb;
  v_profiles jsonb;
begin
  if not public.is_staff() then
    raise exception 'UNAUTHORIZED: Staff access required';
  end if;

  select id, company, delivery, team_sales_visible
  into v_row
  from public.settings
  where id = 1;

  if not found then
    return jsonb_build_object(
      'id', 1,
      'company', jsonb_build_object('name', 'SheVeils', 'address', 'Dhaka, Bangladesh', 'phone', '', 'logo_path', ''),
      'delivery', jsonb_build_object('inside', 80, 'outside', 120),
      'team_sales_visible', false
    );
  end if;

  v_company := coalesce(v_row.company, '{}'::jsonb);

  if not public.is_owner() and (v_company ? 'staff_profiles') then
    v_profiles := coalesce(v_company->'staff_profiles', '{}'::jsonb);
    if v_uid_txt is not null and (v_profiles ? v_uid_txt) then
      v_company := jsonb_set(
        v_company,
        '{staff_profiles}',
        jsonb_build_object(v_uid_txt, v_profiles->v_uid_txt)
      );
    else
      v_company := v_company - 'staff_profiles';
    end if;
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'company', v_company,
    'delivery', coalesce(v_row.delivery, jsonb_build_object('inside', 80, 'outside', 120)),
    'team_sales_visible', coalesce(v_row.team_sales_visible, false)
  );
end;
$$;

revoke all on function public.get_app_settings() from public;
grant execute on function public.get_app_settings() to authenticated;

-- 4. Update Staff Access RPC to record audit trail
create or replace function public.update_staff_access(
  p_staff_id uuid,
  p_position text default null,
  p_position_preset text default 'custom',
  p_permissions jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_actor_name text;
  v_target record;
  v_clean_preset text;
  v_clean_pos text;
  v_clean_perms jsonb;
  v_row record;
begin
  if not public.is_owner() then
    raise exception 'UNAUTHORIZED: Only owner can update team positions and permissions';
  end if;

  if p_staff_id is null then
    raise exception 'VALIDATION_ERROR: Staff ID is required';
  end if;

  select * into v_target from public.staff where id = p_staff_id;
  if not found then
    raise exception 'NOT_FOUND: Staff member not found';
  end if;

  select name into v_actor_name from public.staff where id = v_uid;

  v_clean_pos := nullif(btrim(coalesce(p_position, '')), '');

  if v_target.role = 'owner' then
    v_clean_preset := 'owner';
    v_clean_perms := '{}'::jsonb;
  else
    v_clean_preset := coalesce(nullif(btrim(coalesce(p_position_preset, '')), ''), 'custom');
    if v_clean_preset not in ('manager', 'moderator', 'confirmer', 'dispatch', 'accounts', 'custom') then
      v_clean_preset := 'custom';
    end if;
    if p_permissions is null or jsonb_typeof(p_permissions) <> 'object' then
      v_clean_perms := '{}'::jsonb;
    else
      v_clean_perms := p_permissions;
    end if;
  end if;

  update public.staff
  set position = v_clean_pos,
      position_preset = v_clean_preset,
      permissions = v_clean_perms
  where id = p_staff_id
  returning id, name, role, position, position_preset, permissions, duty_schedule, created_at
  into v_row;

  insert into public.team_audit_logs (
    actor_id, actor_name, target_id, target_name, action, detail
  )
  values (
    v_uid,
    coalesce(v_actor_name, 'Owner'),
    p_staff_id,
    v_target.name,
    'access_changed',
    jsonb_build_object(
      'position', v_clean_pos,
      'position_preset', v_clean_preset
    )
  );

  return to_jsonb(v_row);
end;
$$;

revoke all on function public.update_staff_access(uuid, text, text, jsonb) from public;
grant execute on function public.update_staff_access(uuid, text, text, jsonb) to authenticated;

-- 5. Update Duty Schedule RPC to record audit trail
create or replace function public.update_staff_duty_schedule(
  p_staff_id uuid default null,
  p_schedule jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_actor_name text;
  v_target_id uuid;
  v_clean jsonb;
  v_row record;
begin
  if not public.is_staff() then
    raise exception 'UNAUTHORIZED: Staff access required';
  end if;

  v_target_id := coalesce(p_staff_id, v_uid);

  if v_target_id is distinct from v_uid and not public.staff_has_permission('manage_team_duty') then
    raise exception 'UNAUTHORIZED: You do not have permission to update another member duty schedule';
  end if;

  if p_schedule is null or jsonb_typeof(p_schedule) <> 'object' then
    v_clean := '{}'::jsonb;
  else
    v_clean := p_schedule;
  end if;

  update public.staff
  set duty_schedule = v_clean
  where id = v_target_id
  returning id, name, role, position, position_preset, permissions, duty_schedule, created_at
  into v_row;

  if not found then
    raise exception 'NOT_FOUND: Staff member not found';
  end if;

  select name into v_actor_name from public.staff where id = v_uid;

  insert into public.team_audit_logs (
    actor_id, actor_name, target_id, target_name, action, detail
  )
  values (
    v_uid,
    coalesce(v_actor_name, v_row.name),
    v_target_id,
    v_row.name,
    'duty_changed',
    jsonb_build_object(
      'manualMode', coalesce(v_clean->>'manualMode', 'auto'),
      'slotsCount', case
        when jsonb_typeof(v_clean->'slots') = 'array' then jsonb_array_length(v_clean->'slots')
        else 1
      end
    )
  );

  return to_jsonb(v_row);
end;
$$;

revoke all on function public.update_staff_duty_schedule(uuid, jsonb) from public;
grant execute on function public.update_staff_duty_schedule(uuid, jsonb) to authenticated;

-- 6. Extend merge_and_remove_staff to record audit trail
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
  v_actor_name text;
  v_remove_row record;
  v_keep_row record;
  v_keep_name text := null;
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

  select name into v_actor_name from public.staff where id = v_uid;

  if p_keep_id is not null then
    if p_keep_id = p_remove_id then
      raise exception 'VALIDATION_ERROR: Target keep ID must be different from removed ID';
    end if;

    select * into v_keep_row from public.staff where id = p_keep_id;
    if not found then
      raise exception 'NOT_FOUND: Target account to keep was not found';
    end if;
    v_keep_name := v_keep_row.name;

    update public.orders set created_by = p_keep_id where created_by = p_remove_id;
    update public.orders set updated_by = p_keep_id where updated_by = p_remove_id;
    update public.order_events set staff_id = p_keep_id where staff_id = p_remove_id;

    if coalesce(v_keep_row.duty_schedule, '{}'::jsonb) = '{}'::jsonb
       and coalesce(v_remove_row.duty_schedule, '{}'::jsonb) <> '{}'::jsonb then
      update public.staff set duty_schedule = v_remove_row.duty_schedule where id = p_keep_id;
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

  insert into public.team_audit_logs (
    actor_id, actor_name, target_id, target_name, action, detail
  )
  values (
    v_uid,
    coalesce(v_actor_name, 'Owner'),
    p_remove_id,
    v_remove_row.name,
    'staff_merged',
    jsonb_build_object('kept_name', v_keep_name)
  );

  delete from public.staff where id = p_remove_id;

  return jsonb_build_object(
    'removed_id', p_remove_id,
    'kept_id', p_keep_id
  );
end;
$$;

revoke all on function public.merge_and_remove_staff(uuid, uuid) from public;
grant execute on function public.merge_and_remove_staff(uuid, uuid) to authenticated;

-- 7. Owner-only Activity & Audit Feed RPC (merges team_audit_logs + order_events)
create or replace function public.get_owner_activity_logs(p_limit int default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_limit int := greatest(1, least(coalesce(p_limit, 50), 150));
begin
  if not public.is_owner() then
    raise exception 'FORBIDDEN: Owner access only';
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(top_rows) order by top_rows.created_at desc)
    from (
      select *
      from (
        (
          select
            'team-' || l.id::text as id,
            'team' as category,
            l.action,
            coalesce(l.actor_name, 'System') as actor_name,
            l.target_name,
            null::int as order_no,
            l.detail,
            l.created_at
          from public.team_audit_logs l
          order by l.created_at desc
          limit v_limit
        )
        union all
        (
          select
            'order-' || e.id::text as id,
            'order' as category,
            e.action,
            coalesce(s.name, 'System') as actor_name,
            o.name as target_name,
            o.order_no,
            e.detail,
            e.created_at
          from public.order_events e
          left join public.staff s on s.id = e.staff_id
          left join public.orders o on o.id = e.order_id
          order by e.created_at desc
          limit v_limit
        )
      ) combined
      order by combined.created_at desc
      limit v_limit
    ) top_rows
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.get_owner_activity_logs(int) from public;
grant execute on function public.get_owner_activity_logs(int) to authenticated;
