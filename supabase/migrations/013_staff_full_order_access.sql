-- ============================================================================
-- Migration 013 (Self-Contained & Idempotent):
-- Full Order View & Edit Access for Staff + Granular Access & Privacy Sync
--
-- Safe to run directly on databases that only ran full_setup.sql (001-009)
-- as well as databases that already ran 010 / 011 / 012.
-- ============================================================================

-- 1. Ensure public.staff has position, position_preset, permissions & duty_schedule columns
alter table public.staff
  add column if not exists duty_schedule jsonb not null default '{}'::jsonb,
  add column if not exists position text default null,
  add column if not exists position_preset text default 'moderator',
  add column if not exists permissions jsonb not null default '{}'::jsonb;

-- 2. Security-definer permission helper (order-ops permissions default to TRUE for staff)
create or replace function public.staff_has_permission(p_perm text)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.staff s
    where s.id = auth.uid()
      and (
        s.role = 'owner'
        or (
          case
            when s.permissions ? p_perm then coalesce((s.permissions ->> p_perm)::boolean, false)
            when p_perm in (
              'view_all_orders',
              'view_analytics',
              'view_team_sales',
              'view_customer_phone',
              'export_print_orders',
              'create_orders',
              'edit_own_orders',
              'edit_all_orders',
              'change_order_status',
              'edit_order_payment',
              'manage_messages'
            ) then true
            else false
          end
        )
      )
  );
$$;

revoke all on function public.staff_has_permission(text) from public;
grant execute on function public.staff_has_permission(text) to authenticated;

-- 3. Backfill existing non-owner staff rows with full order handling permissions
update public.staff
set permissions = coalesce(permissions, '{}'::jsonb) || jsonb_build_object(
  'view_all_orders', true,
  'view_analytics', true,
  'view_team_sales', true,
  'view_customer_phone', true,
  'export_print_orders', true,
  'create_orders', true,
  'edit_own_orders', true,
  'edit_all_orders', true,
  'change_order_status', true,
  'edit_order_payment', true,
  'manage_messages', true
)
where role <> 'owner';

-- 4. Sync cached staff_profiles inside public.settings.company for non-owners
do $$
declare
  v_company jsonb;
  v_profiles jsonb;
  v_new_profiles jsonb := '{}'::jsonb;
  v_key text;
  v_val jsonb;
  v_is_owner boolean;
  v_now_iso text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_order_perms jsonb := jsonb_build_object(
    'view_all_orders', true,
    'view_analytics', true,
    'view_team_sales', true,
    'view_customer_phone', true,
    'export_print_orders', true,
    'create_orders', true,
    'edit_own_orders', true,
    'edit_all_orders', true,
    'change_order_status', true,
    'edit_order_payment', true,
    'manage_messages', true
  );
begin
  select company into v_company from public.settings where id = 1;
  if v_company is not null and (v_company ? 'staff_profiles') and jsonb_typeof(v_company->'staff_profiles') = 'object' then
    v_profiles := v_company->'staff_profiles';
    for v_key, v_val in select * from jsonb_each(v_profiles) loop
      select exists(
        select 1 from public.staff s where s.id::text = v_key and s.role = 'owner'
      ) into v_is_owner;

      if not v_is_owner and jsonb_typeof(v_val) = 'object' then
        v_val := jsonb_set(
          v_val,
          '{permissions}',
          coalesce(v_val->'permissions', '{}'::jsonb) || v_order_perms,
          true
        );
        v_val := jsonb_set(v_val, '{updatedAt}', to_jsonb(v_now_iso), true);
      end if;

      v_new_profiles := v_new_profiles || jsonb_build_object(v_key, v_val);
    end loop;

    update public.settings
    set company = jsonb_set(v_company, '{staff_profiles}', v_new_profiles, true)
    where id = 1;
  end if;
end $$;

-- 5. Owner-only Team Audit Log table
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

-- 6. Sanitized Team Roster & App Settings RPCs (hides owner/staff roles & permissions from non-owners)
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

-- 7. Team Management RPCs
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
        'position', s.position,
        'position_preset', s.position_preset,
        'permissions', coalesce(s.permissions, '{}'::jsonb),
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

revoke all on function public.get_team_members_with_email() from public;
grant execute on function public.get_team_members_with_email() to authenticated;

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

-- 8. Granular RLS Policies (allows staff with order permissions to view & edit all orders)
drop policy if exists orders_select on public.orders;
create policy orders_select on public.orders
  for select to authenticated
  using (
    public.is_owner()
    or public.staff_has_permission('view_all_orders')
    or (public.is_staff() and created_by = auth.uid())
  );

drop policy if exists orders_update on public.orders;
create policy orders_update on public.orders
  for update to authenticated
  using (
    public.is_owner()
    or (
      public.is_staff()
      and (
        created_by = auth.uid()
        or public.staff_has_permission('edit_all_orders')
        or public.staff_has_permission('change_order_status')
        or public.staff_has_permission('edit_order_payment')
      )
    )
  )
  with check (
    public.is_owner()
    or public.is_staff()
  );

drop policy if exists order_items_select on public.order_items;
create policy order_items_select on public.order_items
  for select to authenticated
  using (
    public.is_owner()
    or public.staff_has_permission('view_all_orders')
    or (
      public.is_staff()
      and exists (
        select 1 from public.orders o
        where o.id = order_id and o.created_by = auth.uid()
      )
    )
  );

drop policy if exists order_items_insert on public.order_items;
create policy order_items_insert on public.order_items
  for insert to authenticated
  with check (
    public.is_owner()
    or public.staff_has_permission('edit_all_orders')
    or (
      public.is_staff()
      and exists (
        select 1 from public.orders o
        where o.id = order_id and o.created_by = auth.uid()
      )
    )
  );

drop policy if exists order_items_update on public.order_items;
create policy order_items_update on public.order_items
  for update to authenticated
  using (
    public.is_owner()
    or public.staff_has_permission('edit_all_orders')
    or (
      public.is_staff()
      and exists (
        select 1 from public.orders o
        where o.id = order_id and o.created_by = auth.uid()
      )
    )
  )
  with check (
    public.is_owner()
    or public.staff_has_permission('edit_all_orders')
    or (
      public.is_staff()
      and exists (
        select 1 from public.orders o
        where o.id = order_id and o.created_by = auth.uid()
      )
    )
  );

drop policy if exists order_items_delete on public.order_items;
create policy order_items_delete on public.order_items
  for delete to authenticated
  using (
    public.is_owner()
    or public.staff_has_permission('edit_all_orders')
    or (
      public.is_staff()
      and exists (
        select 1 from public.orders o
        where o.id = order_id and o.created_by = auth.uid()
      )
    )
  );

drop policy if exists order_events_select on public.order_events;
create policy order_events_select on public.order_events
  for select to authenticated
  using (
    public.is_owner()
    or public.staff_has_permission('view_all_orders')
    or (
      public.is_staff()
      and exists (
        select 1 from public.orders o
        where o.id = order_id and o.created_by = auth.uid()
      )
    )
  );

drop policy if exists products_owner_insert on public.products;
create policy products_owner_insert on public.products
  for insert to authenticated
  with check (public.staff_has_permission('manage_products'));

drop policy if exists products_owner_update on public.products;
create policy products_owner_update on public.products
  for update to authenticated
  using (public.staff_has_permission('manage_products'))
  with check (public.staff_has_permission('manage_products'));

drop policy if exists products_owner_delete on public.products;
create policy products_owner_delete on public.products
  for delete to authenticated
  using (public.staff_has_permission('manage_products'));

drop policy if exists sizes_owner_insert on public.sizes;
create policy sizes_owner_insert on public.sizes
  for insert to authenticated
  with check (public.staff_has_permission('manage_products'));

drop policy if exists sizes_owner_update on public.sizes;
create policy sizes_owner_update on public.sizes
  for update to authenticated
  using (public.staff_has_permission('manage_products'))
  with check (public.staff_has_permission('manage_products'));

drop policy if exists sizes_owner_delete on public.sizes;
create policy sizes_owner_delete on public.sizes
  for delete to authenticated
  using (public.staff_has_permission('manage_products'));

drop policy if exists saved_messages_insert on public.saved_messages;
create policy saved_messages_insert on public.saved_messages
  for insert to authenticated
  with check (public.staff_has_permission('manage_messages'));

drop policy if exists saved_messages_update on public.saved_messages;
create policy saved_messages_update on public.saved_messages
  for update to authenticated
  using (public.staff_has_permission('manage_messages'))
  with check (public.staff_has_permission('manage_messages'));

drop policy if exists saved_messages_delete on public.saved_messages;
create policy saved_messages_delete on public.saved_messages
  for delete to authenticated
  using (public.staff_has_permission('manage_messages'));

drop policy if exists product_costs_owner_all on public.product_costs;
drop policy if exists product_costs_select_authorized on public.product_costs;
create policy product_costs_select_authorized on public.product_costs
  for select to authenticated
  using (
    public.staff_has_permission('view_profit_loss')
    or public.staff_has_permission('manage_expenses')
  );
drop policy if exists product_costs_write_authorized on public.product_costs;
create policy product_costs_write_authorized on public.product_costs
  for all to authenticated
  using (public.staff_has_permission('manage_expenses'))
  with check (public.staff_has_permission('manage_expenses'));

drop policy if exists owner_settings_owner_all on public.owner_settings;
drop policy if exists owner_settings_select_authorized on public.owner_settings;
create policy owner_settings_select_authorized on public.owner_settings
  for select to authenticated
  using (
    public.staff_has_permission('view_profit_loss')
    or public.staff_has_permission('manage_expenses')
  );
drop policy if exists owner_settings_write_authorized on public.owner_settings;
create policy owner_settings_write_authorized on public.owner_settings
  for all to authenticated
  using (public.staff_has_permission('manage_expenses'))
  with check (public.staff_has_permission('manage_expenses'));

-- 9. Order & Analytics RPCs (Permission-aware + Cancelled/Returned Totals Sync)
create or replace function public.create_order(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_client_id uuid;
  v_existing_id uuid;
  v_source text;
  v_name text;
  v_phone text;
  v_phone_norm text;
  v_address text;
  v_notes text;
  v_receipt_link text;
  v_location text;
  v_is_exchange boolean;
  v_is_free_delivery boolean;
  v_delivery_charge numeric;
  v_discount numeric;
  v_advance_amount numeric;
  v_advance_method text;
  v_payment_status text;
  v_send_total numeric := 0;
  v_return_total numeric := 0;
  v_product_total numeric := 0;
  v_total numeric := 0;
  v_effective_advance numeric := 0;
  v_cogs numeric := 0;
  v_courier_cost numeric := 0;
  v_delivery_cfg jsonb;
  v_items jsonb;
  v_item jsonb;
  v_kind text;
  v_prod_id uuid;
  v_prod_rec record;
  v_prod_cost numeric;
  v_item_name text;
  v_item_short text;
  v_item_variant text;
  v_item_size text;
  v_item_qty int;
  v_item_price numeric;
  v_item_sub numeric;
  v_new_count int := 0;
  v_ret_count int := 0;
  v_order_id uuid;
begin
  if not public.is_staff() then
    raise exception 'UNAUTHORIZED: Staff access required';
  end if;

  if not public.staff_has_permission('create_orders') then
    raise exception 'UNAUTHORIZED: You do not have permission to create orders';
  end if;

  v_client_id := nullif(btrim(payload->>'client_id'), '')::uuid;
  if v_client_id is not null then
    select id into v_existing_id from public.orders where client_id = v_client_id;
    if v_existing_id is not null then
      return public._order_with_items_json(v_existing_id);
    end if;
  end if;

  v_source := coalesce(nullif(btrim(payload->>'source'), ''), 'other');
  if v_source not in ('messenger', 'whatsapp', 'instagram', 'tiktok', 'facebook', 'phone', 'other') then
    v_source := 'other';
  end if;

  v_name := btrim(coalesce(payload->>'name', ''));
  v_phone := btrim(coalesce(payload->>'phone', ''));
  v_address := btrim(coalesce(payload->>'address', ''));
  v_notes := btrim(coalesce(payload->>'notes', ''));
  v_receipt_link := btrim(coalesce(payload->>'receipt_link', ''));
  v_location := coalesce(nullif(btrim(payload->>'location'), ''), 'inside');
  v_is_exchange := coalesce((payload->>'is_exchange')::boolean, false);
  v_is_free_delivery := coalesce((payload->>'is_free_delivery')::boolean, false);
  v_items := coalesce(payload->'items', '[]'::jsonb);

  if v_name = '' then
    raise exception 'VALIDATION_ERROR: Customer name is required';
  end if;

  v_phone_norm := public.normalize_bd_phone(v_phone);
  if v_phone_norm !~ '^01[3-9]\d{8}$' then
    raise exception 'INVALID_PHONE: Valid 11-digit Bangladesh mobile number (01XXXXXXXXX) is required';
  end if;

  if length(v_address) < 5 then
    raise exception 'INVALID_ADDRESS: Complete customer address is required';
  end if;

  if v_location not in ('inside', 'outside') then
    raise exception 'VALIDATION_ERROR: Location must be inside or outside';
  end if;

  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'VALIDATION_ERROR: At least one item is required';
  end if;

  select delivery into v_delivery_cfg from public.settings where id = 1;
  v_courier_cost := coalesce((v_delivery_cfg->>v_location)::numeric, case when v_location = 'inside' then 80 else 120 end);

  v_delivery_charge := case
    when v_is_free_delivery then 0
    else greatest(0, coalesce((payload->>'delivery_charge')::numeric, v_courier_cost))
  end;
  v_discount := greatest(0, coalesce((payload->>'discount')::numeric, 0));
  v_advance_amount := greatest(0, coalesce((payload->>'advance_amount')::numeric, 0));
  v_advance_method := case
    when v_advance_amount > 0 then coalesce(nullif(btrim(payload->>'advance_method'), ''), '')
    else coalesce(nullif(btrim(payload->>'advance_method'), ''), 'cod')
  end;

  for v_item in select * from jsonb_array_elements(v_items) loop
    v_kind := coalesce(nullif(btrim(v_item->>'kind'), ''), 'new');
    if v_kind not in ('new', 'return') then
      v_kind := 'new';
    end if;

    v_prod_id := nullif(btrim(v_item->>'product_id'), '')::uuid;
    v_item_variant := btrim(coalesce(v_item->>'variant', ''));
    v_item_size := btrim(coalesce(v_item->>'size', ''));
    v_item_qty := coalesce((v_item->>'qty')::int, 1);

    if v_item_qty <= 0 then
      raise exception 'VALIDATION_ERROR: Item quantity must be positive';
    end if;

    v_prod_cost := 0;
    if v_prod_id is not null then
      select p.id, p.name, p.short, p.price, p.variants, coalesce(pc.cost, 0) as cost
      into v_prod_rec
      from public.products p
      left join public.product_costs pc on pc.product_id = p.id
      where p.id = v_prod_id;

      if not found then
        raise exception 'VALIDATION_ERROR: Product not found';
      end if;

      if coalesce(array_length(v_prod_rec.variants, 1), 0) > 0 and v_item_variant = '' then
        raise exception 'VALIDATION_ERROR: Variant is required for product %', v_prod_rec.name;
      end if;

      v_item_name := coalesce(nullif(btrim(v_item->>'name'), ''), v_prod_rec.name);
      v_item_short := coalesce(nullif(btrim(v_item->>'short'), ''), v_prod_rec.short);
      v_item_price := greatest(0, coalesce(nullif((v_item->>'unit_price')::numeric, 0), v_prod_rec.price));
      v_prod_cost := v_prod_rec.cost;
    else
      v_item_name := btrim(coalesce(v_item->>'name', ''));
      if v_item_name = '' then
        raise exception 'VALIDATION_ERROR: Item name is required';
      end if;
      v_item_short := btrim(coalesce(v_item->>'short', ''));
      v_item_price := greatest(0, coalesce((v_item->>'unit_price')::numeric, 0));
    end if;

    v_item_sub := v_item_price * v_item_qty;

    if v_kind = 'new' then
      v_new_count := v_new_count + 1;
      v_send_total := v_send_total + v_item_sub;
      v_cogs := v_cogs + (v_prod_cost * v_item_qty);
    else
      v_ret_count := v_ret_count + 1;
      v_return_total := v_return_total + v_item_sub;
    end if;
  end loop;

  if v_new_count = 0 then
    raise exception 'VALIDATION_ERROR: At least one new item is required';
  end if;
  if v_is_exchange and v_ret_count = 0 then
    raise exception 'VALIDATION_ERROR: Exchange order requires a returned item';
  end if;

  if v_is_exchange then
    v_product_total := greatest(0, v_send_total - v_return_total);
  else
    v_product_total := v_send_total;
  end if;

  v_total := greatest(0, (v_product_total + v_delivery_charge) - v_discount);
  v_effective_advance := least(v_advance_amount, v_total);

  if v_total = 0 or (v_total > 0 and v_effective_advance >= v_total) then
    v_payment_status := 'paid';
  elsif v_effective_advance > 0 then
    v_payment_status := 'partial';
  else
    v_payment_status := 'unpaid';
  end if;

  insert into public.orders (
    client_id, source, created_by, updated_by,
    name, phone, address, notes, receipt_link,
    location, is_exchange, product_total, delivery_charge,
    is_free_delivery, discount, total,
    advance_amount, advance_method, payment_status, status
  )
  values (
    v_client_id, v_source, v_uid, v_uid,
    v_name, v_phone, v_address, v_notes, v_receipt_link,
    v_location, v_is_exchange, v_product_total, v_delivery_charge,
    v_is_free_delivery, v_discount, v_total,
    v_effective_advance, v_advance_method, v_payment_status, 'order_placed'
  )
  returning id into v_order_id;

  for v_item in select * from jsonb_array_elements(v_items) loop
    v_kind := coalesce(nullif(btrim(v_item->>'kind'), ''), 'new');
    v_prod_id := nullif(btrim(v_item->>'product_id'), '')::uuid;
    v_item_variant := btrim(coalesce(v_item->>'variant', ''));
    v_item_size := btrim(coalesce(v_item->>'size', ''));
    v_item_qty := coalesce((v_item->>'qty')::int, 1);

    if v_prod_id is not null then
      select p.name, p.short, p.price into v_prod_rec from public.products p where p.id = v_prod_id;
      v_item_name := coalesce(nullif(btrim(v_item->>'name'), ''), v_prod_rec.name);
      v_item_short := coalesce(nullif(btrim(v_item->>'short'), ''), v_prod_rec.short);
      v_item_price := greatest(0, coalesce(nullif((v_item->>'unit_price')::numeric, 0), v_prod_rec.price));
    else
      v_item_name := btrim(coalesce(v_item->>'name', ''));
      v_item_short := btrim(coalesce(v_item->>'short', ''));
      v_item_price := greatest(0, coalesce((v_item->>'unit_price')::numeric, 0));
    end if;

    v_item_sub := v_item_price * v_item_qty;

    insert into public.order_items (
      order_id, kind, product_id, name, short, variant, size, qty, unit_price, subtotal
    )
    values (
      v_order_id, v_kind, v_prod_id, v_item_name, v_item_short, v_item_variant, v_item_size, v_item_qty, v_item_price, v_item_sub
    );
  end loop;

  insert into public.order_finance (order_id, cogs, courier_cost)
  values (v_order_id, v_cogs, v_courier_cost);

  insert into public.order_events (order_id, staff_id, action, detail)
  values (
    v_order_id,
    v_uid,
    'created',
    jsonb_build_object(
      'source', v_source,
      'total', v_total,
      'is_exchange', v_is_exchange,
      'advance_amount', v_effective_advance
    )
  );

  return public._order_with_items_json(v_order_id);
end;
$$;

create or replace function public.update_order(
  p_order_id uuid,
  p_expected_updated_at timestamptz,
  payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_cur record;
  v_source text;
  v_name text;
  v_phone text;
  v_phone_norm text;
  v_address text;
  v_notes text;
  v_receipt_link text;
  v_location text;
  v_is_exchange boolean;
  v_is_free_delivery boolean;
  v_delivery_charge numeric;
  v_discount numeric;
  v_advance_amount numeric;
  v_advance_method text;
  v_payment_status text;
  v_send_total numeric := 0;
  v_return_total numeric := 0;
  v_product_total numeric := 0;
  v_total numeric := 0;
  v_effective_advance numeric := 0;
  v_cogs numeric := 0;
  v_courier_cost numeric := 0;
  v_delivery_cfg jsonb;
  v_items jsonb;
  v_item jsonb;
  v_kind text;
  v_prod_id uuid;
  v_prod_rec record;
  v_prod_cost numeric;
  v_item_name text;
  v_item_short text;
  v_item_variant text;
  v_item_size text;
  v_item_qty int;
  v_item_price numeric;
  v_item_sub numeric;
  v_new_count int := 0;
  v_ret_count int := 0;
begin
  if not public.is_staff() then
    raise exception 'UNAUTHORIZED: Staff access required';
  end if;

  select * into v_cur from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'NOT_FOUND: Order not found';
  end if;

  if not public.is_owner() then
    if v_cur.created_by is distinct from v_uid then
      if not public.staff_has_permission('edit_all_orders') then
        raise exception 'UNAUTHORIZED: You do not have permission to edit team orders';
      end if;
    elsif not public.staff_has_permission('edit_own_orders') and not public.staff_has_permission('edit_all_orders') then
      raise exception 'UNAUTHORIZED: You do not have permission to edit orders';
    end if;
  end if;

  if p_expected_updated_at is not null and v_cur.updated_at <> p_expected_updated_at then
    raise exception 'CONFLICT: This order was modified by another team member. Please refresh and try again.';
  end if;

  v_source := coalesce(nullif(btrim(payload->>'source'), ''), v_cur.source);
  if v_source not in ('messenger', 'whatsapp', 'instagram', 'tiktok', 'facebook', 'phone', 'other') then
    v_source := v_cur.source;
  end if;

  v_name := btrim(coalesce(payload->>'name', v_cur.name));
  v_phone := btrim(coalesce(payload->>'phone', v_cur.phone));
  v_address := btrim(coalesce(payload->>'address', v_cur.address));
  v_notes := btrim(coalesce(payload->>'notes', ''));
  v_receipt_link := btrim(coalesce(payload->>'receipt_link', ''));
  v_location := coalesce(nullif(btrim(payload->>'location'), ''), v_cur.location);
  v_is_exchange := coalesce((payload->>'is_exchange')::boolean, v_cur.is_exchange);
  v_is_free_delivery := coalesce((payload->>'is_free_delivery')::boolean, v_cur.is_free_delivery);
  v_items := coalesce(payload->'items', '[]'::jsonb);

  if v_name = '' then raise exception 'VALIDATION_ERROR: Customer name is required'; end if;
  v_phone_norm := public.normalize_bd_phone(v_phone);
  if v_phone_norm !~ '^01[3-9]\d{8}$' then
    raise exception 'INVALID_PHONE: Valid 11-digit Bangladesh mobile number (01XXXXXXXXX) is required';
  end if;
  if length(v_address) < 5 then
    raise exception 'INVALID_ADDRESS: Complete customer address is required';
  end if;
  if v_location not in ('inside', 'outside') then
    raise exception 'VALIDATION_ERROR: Location must be inside or outside';
  end if;
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'VALIDATION_ERROR: At least one item is required';
  end if;

  select delivery into v_delivery_cfg from public.settings where id = 1;
  v_courier_cost := coalesce((v_delivery_cfg->>v_location)::numeric, case when v_location = 'inside' then 80 else 120 end);

  v_delivery_charge := case
    when v_is_free_delivery then 0
    else greatest(0, coalesce((payload->>'delivery_charge')::numeric, v_courier_cost))
  end;
  v_discount := greatest(0, coalesce((payload->>'discount')::numeric, 0));
  v_advance_amount := greatest(0, coalesce((payload->>'advance_amount')::numeric, 0));
  v_advance_method := case
    when v_advance_amount > 0 then coalesce(nullif(btrim(payload->>'advance_method'), ''), '')
    else coalesce(nullif(btrim(payload->>'advance_method'), ''), 'cod')
  end;

  for v_item in select * from jsonb_array_elements(v_items) loop
    v_kind := coalesce(nullif(btrim(v_item->>'kind'), ''), 'new');
    v_prod_id := nullif(btrim(v_item->>'product_id'), '')::uuid;
    v_item_variant := btrim(coalesce(v_item->>'variant', ''));
    v_item_qty := coalesce((v_item->>'qty')::int, 1);
    if v_item_qty <= 0 then raise exception 'VALIDATION_ERROR: Item quantity must be positive'; end if;

    v_prod_cost := 0;
    if v_prod_id is not null then
      select p.id, p.name, p.short, p.price, p.variants, coalesce(pc.cost, 0) as cost
      into v_prod_rec
      from public.products p
      left join public.product_costs pc on pc.product_id = p.id
      where p.id = v_prod_id;
      if not found then raise exception 'VALIDATION_ERROR: Product not found'; end if;
      if coalesce(array_length(v_prod_rec.variants, 1), 0) > 0 and v_item_variant = '' then
        raise exception 'VALIDATION_ERROR: Variant is required for product %', v_prod_rec.name;
      end if;
      v_item_price := greatest(0, coalesce(nullif((v_item->>'unit_price')::numeric, 0), v_prod_rec.price));
      v_prod_cost := v_prod_rec.cost;
    else
      v_item_name := btrim(coalesce(v_item->>'name', ''));
      if v_item_name = '' then raise exception 'VALIDATION_ERROR: Item name is required'; end if;
      v_item_price := greatest(0, coalesce((v_item->>'unit_price')::numeric, 0));
    end if;

    v_item_sub := v_item_price * v_item_qty;

    if v_kind = 'new' then
      v_new_count := v_new_count + 1;
      v_send_total := v_send_total + v_item_sub;
      v_cogs := v_cogs + (v_prod_cost * v_item_qty);
    else
      v_ret_count := v_ret_count + 1;
      v_return_total := v_return_total + v_item_sub;
    end if;
  end loop;

  if v_new_count = 0 then raise exception 'VALIDATION_ERROR: At least one new item is required'; end if;
  if v_is_exchange and v_ret_count = 0 then raise exception 'VALIDATION_ERROR: Exchange order requires a returned item'; end if;

  if v_is_exchange then
    v_product_total := greatest(0, v_send_total - v_return_total);
  else
    v_product_total := v_send_total;
  end if;

  v_total := greatest(0, (v_product_total + v_delivery_charge) - v_discount);
  v_effective_advance := least(v_advance_amount, v_total);

  if v_total = 0 or (v_total > 0 and v_effective_advance >= v_total) then
    v_payment_status := 'paid';
  elsif v_effective_advance > 0 then
    v_payment_status := 'partial';
  else
    v_payment_status := 'unpaid';
  end if;

  update public.orders
  set source = v_source,
      updated_by = v_uid,
      name = v_name,
      phone = v_phone,
      address = v_address,
      notes = v_notes,
      receipt_link = v_receipt_link,
      location = v_location,
      is_exchange = v_is_exchange,
      product_total = v_product_total,
      delivery_charge = v_delivery_charge,
      is_free_delivery = v_is_free_delivery,
      discount = v_discount,
      total = v_total,
      advance_amount = v_effective_advance,
      advance_method = v_advance_method,
      payment_status = v_payment_status
  where id = p_order_id;

  delete from public.order_items where order_id = p_order_id;

  for v_item in select * from jsonb_array_elements(v_items) loop
    v_kind := coalesce(nullif(btrim(v_item->>'kind'), ''), 'new');
    v_prod_id := nullif(btrim(v_item->>'product_id'), '')::uuid;
    v_item_variant := btrim(coalesce(v_item->>'variant', ''));
    v_item_size := btrim(coalesce(v_item->>'size', ''));
    v_item_qty := coalesce((v_item->>'qty')::int, 1);

    if v_prod_id is not null then
      select p.name, p.short, p.price into v_prod_rec from public.products p where p.id = v_prod_id;
      v_item_name := coalesce(nullif(btrim(v_item->>'name'), ''), v_prod_rec.name);
      v_item_short := coalesce(nullif(btrim(v_item->>'short'), ''), v_prod_rec.short);
      v_item_price := greatest(0, coalesce(nullif((v_item->>'unit_price')::numeric, 0), v_prod_rec.price));
    else
      v_item_name := btrim(coalesce(v_item->>'name', ''));
      v_item_short := btrim(coalesce(v_item->>'short', ''));
      v_item_price := greatest(0, coalesce((v_item->>'unit_price')::numeric, 0));
    end if;

    v_item_sub := v_item_price * v_item_qty;

    insert into public.order_items (
      order_id, kind, product_id, name, short, variant, size, qty, unit_price, subtotal
    )
    values (
      p_order_id, v_kind, v_prod_id, v_item_name, v_item_short, v_item_variant, v_item_size, v_item_qty, v_item_price, v_item_sub
    );
  end loop;

  insert into public.order_finance (order_id, cogs, courier_cost)
  values (p_order_id, v_cogs, v_courier_cost)
  on conflict (order_id) do update
  set cogs = excluded.cogs, courier_cost = excluded.courier_cost;

  insert into public.order_events (order_id, staff_id, action, detail)
  values (
    p_order_id,
    v_uid,
    'updated',
    jsonb_build_object(
      'old_total', v_cur.total,
      'new_total', v_total,
      'source', v_source
    )
  );

  return public._order_with_items_json(p_order_id);
end;
$$;

create or replace function public.update_order_status(
  p_order_id uuid,
  p_status text,
  p_cancel_reason text default null,
  p_expected_updated_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_cur record;
  v_reason text;
begin
  if not public.is_staff() then
    raise exception 'UNAUTHORIZED: Staff access required';
  end if;

  if not public.staff_has_permission('change_order_status') then
    raise exception 'UNAUTHORIZED: You do not have permission to change order status';
  end if;

  if p_status not in (
    'order_placed',
    'order_confirmed',
    'order_shipped',
    'order_delivered',
    'order_completed',
    'order_cancelled',
    'order_returned',
    'on_hold',
    'payment_onprocess',
    'payment_failed'
  ) then
    raise exception 'VALIDATION_ERROR: Invalid status';
  end if;

  v_reason := nullif(btrim(coalesce(p_cancel_reason, '')), '');
  if p_status = 'order_cancelled' and v_reason is null then
    raise exception 'VALIDATION_ERROR: Cancel reason is required';
  end if;

  select * into v_cur from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'NOT_FOUND: Order not found';
  end if;

  if not public.is_owner()
     and not public.staff_has_permission('view_all_orders')
     and not public.staff_has_permission('edit_all_orders')
     and v_cur.created_by is distinct from v_uid then
    raise exception 'UNAUTHORIZED: You can only update your own orders';
  end if;

  if p_expected_updated_at is not null and v_cur.updated_at <> p_expected_updated_at then
    raise exception 'CONFLICT: This order was modified by another team member.';
  end if;

  update public.orders
  set status = p_status,
      cancel_reason = case when p_status = 'order_cancelled' then v_reason else null end,
      updated_by = v_uid
  where id = p_order_id;

  insert into public.order_events (order_id, staff_id, action, detail)
  values (
    p_order_id,
    v_uid,
    'status_changed',
    jsonb_build_object(
      'from', v_cur.status,
      'to', p_status,
      'cancel_reason', v_reason
    )
  );

  return public._order_with_items_json(p_order_id);
end;
$$;

create or replace function public.update_order_payment(
  p_order_id uuid,
  p_advance_amount numeric,
  p_advance_method text default null,
  p_payment_status text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_cur record;
  v_adv numeric;
  v_pay_status text;
  v_method text;
begin
  if not public.is_staff() then
    raise exception 'UNAUTHORIZED: Staff access required';
  end if;

  if not public.staff_has_permission('edit_order_payment') then
    raise exception 'UNAUTHORIZED: You do not have permission to edit order payment';
  end if;

  select * into v_cur from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'NOT_FOUND: Order not found';
  end if;

  if not public.is_owner()
     and not public.staff_has_permission('view_all_orders')
     and not public.staff_has_permission('edit_all_orders')
     and v_cur.created_by is distinct from v_uid then
    raise exception 'UNAUTHORIZED: You can only update your own orders';
  end if;

  v_adv := least(greatest(0, coalesce(p_advance_amount, 0)), v_cur.total);

  if p_payment_status in ('unpaid', 'partial', 'paid') then
    v_pay_status := p_payment_status;
    if v_pay_status = 'unpaid' then
      v_adv := 0;
    end if;
  else
    if v_cur.total = 0 or (v_cur.total > 0 and v_adv >= v_cur.total) then
      v_pay_status := 'paid';
    elsif v_adv > 0 then
      v_pay_status := 'partial';
    else
      v_pay_status := 'unpaid';
    end if;
  end if;

  v_method := coalesce(nullif(btrim(p_advance_method), ''), nullif(v_cur.advance_method, ''), case when v_adv = 0 then 'cod' else '' end);

  update public.orders
  set advance_amount = v_adv,
      advance_method = v_method,
      payment_status = v_pay_status,
      updated_by = v_uid
  where id = p_order_id;

  insert into public.order_events (order_id, staff_id, action, detail)
  values (
    p_order_id,
    v_uid,
    'payment_changed',
    jsonb_build_object(
      'from_status', v_cur.payment_status,
      'to_status', v_pay_status,
      'from_advance', v_cur.advance_amount,
      'to_advance', v_adv,
      'method', v_method
    )
  );

  return public._order_with_items_json(p_order_id);
end;
$$;

create or replace function public.soft_delete_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_cur record;
begin
  if not public.is_staff() then
    raise exception 'UNAUTHORIZED: Staff access required';
  end if;

  if not public.staff_has_permission('delete_orders') then
    raise exception 'UNAUTHORIZED: You do not have permission to delete orders';
  end if;

  select id, created_by, deleted_at into v_cur from public.orders where id = p_order_id for update;
  if not found or v_cur.deleted_at is not null then
    raise exception 'NOT_FOUND: Active order not found';
  end if;

  if not public.is_owner()
     and not public.staff_has_permission('edit_all_orders')
     and v_cur.created_by is distinct from v_uid then
    raise exception 'UNAUTHORIZED: You can only delete your own orders';
  end if;

  update public.orders
  set deleted_at = now(), updated_by = v_uid
  where id = p_order_id and deleted_at is null;

  insert into public.order_events (order_id, staff_id, action, detail)
  values (p_order_id, v_uid, 'soft_deleted', '{}'::jsonb);

  return jsonb_build_object('id', p_order_id, 'deleted', true);
end;
$$;

create or replace function public.customer_lookup(p_phone text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_can_all boolean := public.is_owner() or public.staff_has_permission('view_all_orders');
  v_norm text;
  v_latest record;
  v_total int := 0;
  v_cancelled int := 0;
  v_recent jsonb;
begin
  if not public.is_staff() then
    raise exception 'UNAUTHORIZED: Staff access required';
  end if;

  v_norm := public.normalize_bd_phone(p_phone);
  if length(v_norm) < 10 then
    return jsonb_build_object(
      'found', false,
      'phone_norm', v_norm,
      'total_orders', 0,
      'cancelled_orders', 0,
      'recent_7d_orders', '[]'::jsonb
    );
  end if;

  select
    count(*)::int,
    count(*) filter (where status in ('order_cancelled', 'order_returned'))::int
  into v_total, v_cancelled
  from public.orders
  where phone_norm = v_norm
    and deleted_at is null
    and (v_can_all or created_by = v_uid);

  if v_total = 0 then
    return jsonb_build_object(
      'found', false,
      'phone_norm', v_norm,
      'total_orders', 0,
      'cancelled_orders', 0,
      'recent_7d_orders', '[]'::jsonb
    );
  end if;

  select name, address, notes
  into v_latest
  from public.orders
  where phone_norm = v_norm
    and deleted_at is null
    and (v_can_all or created_by = v_uid)
  order by created_at desc
  limit 1;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', o.id,
      'order_no', o.order_no,
      'source', o.source,
      'status', o.status,
      'total', o.total,
      'created_at', o.created_at,
      'created_by_name', coalesce(s.name, '')
    )
    order by o.created_at desc
  ), '[]'::jsonb)
  into v_recent
  from public.orders o
  left join public.staff s on s.id = o.created_by
  where o.phone_norm = v_norm
    and o.deleted_at is null
    and (v_can_all or o.created_by = v_uid)
    and o.created_at >= now() - interval '7 days';

  return jsonb_build_object(
    'found', true,
    'phone_norm', v_norm,
    'name', v_latest.name,
    'address', v_latest.address,
    'notes', coalesce(v_latest.notes, ''),
    'total_orders', v_total,
    'cancelled_orders', v_cancelled,
    'recent_7d_orders', v_recent
  );
end;
$$;

create or replace function public.sales_summary(
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_is_owner boolean;
  v_can_all boolean;
  v_can_team_sales boolean;
  v_team_visible boolean;
  v_totals jsonb;
  v_by_staff jsonb;
  v_by_product jsonb;
  v_by_source jsonb;
  v_daily jsonb;
begin
  if not public.is_staff() then
    raise exception 'UNAUTHORIZED: Staff access required';
  end if;

  v_is_owner := public.is_owner();
  v_can_all := v_is_owner or public.staff_has_permission('view_all_orders');
  v_can_team_sales := v_is_owner or public.staff_has_permission('view_team_sales');
  select coalesce(team_sales_visible, false) into v_team_visible from public.settings where id = 1;

  select jsonb_build_object(
    'total_orders', count(*) filter (where status not in ('order_cancelled', 'order_returned')),
    'pending_orders', count(*) filter (where status = 'order_placed'),
    'placed_orders', count(*) filter (where status = 'order_placed'),
    'confirmed_orders', count(*) filter (where status = 'order_confirmed'),
    'shipped_orders', count(*) filter (where status = 'order_shipped'),
    'delivered_orders', count(*) filter (where status = 'order_delivered'),
    'completed_orders', count(*) filter (where status = 'order_completed'),
    'cancelled_orders', count(*) filter (where status = 'order_cancelled'),
    'cancelled_amount', coalesce(sum(total) filter (where status = 'order_cancelled'), 0),
    'returned_orders', count(*) filter (where status = 'order_returned'),
    'returned_amount', coalesce(sum(total) filter (where status = 'order_returned'), 0),
    'on_hold_orders', count(*) filter (where status = 'on_hold'),
    'payment_onprocess_orders', count(*) filter (where status = 'payment_onprocess'),
    'payment_failed_orders', count(*) filter (where status = 'payment_failed'),
    'revenue', coalesce(sum(total) filter (where status not in ('order_cancelled', 'order_returned')), 0),
    'advance_collected', coalesce(sum(
      case
        when payment_status = 'paid' then total
        when payment_status = 'unpaid' then 0
        else least(coalesce(advance_amount, 0), total)
      end
    ) filter (where status not in ('order_cancelled', 'order_returned')), 0),
    'outstanding_due', coalesce(sum(
      greatest(0, total - case
        when payment_status = 'paid' then total
        when payment_status = 'unpaid' then 0
        else least(coalesce(advance_amount, 0), total)
      end)
    ) filter (where status not in ('order_cancelled', 'order_returned')), 0),
    'inside_count', count(*) filter (where status not in ('order_cancelled', 'order_returned') and location = 'inside'),
    'outside_count', count(*) filter (where status not in ('order_cancelled', 'order_returned') and location = 'outside')
  )
  into v_totals
  from public.orders o
  where o.deleted_at is null
    and (v_can_all or o.created_by = v_uid)
    and (p_from is null or o.created_at >= p_from)
    and (p_to is null or o.created_at <= p_to);

  select coalesce(jsonb_agg(row_to_json(t) order by t.revenue desc), '[]'::jsonb)
  into v_by_staff
  from (
    select
      o.created_by as staff_id,
      coalesce(s.name, 'Unassigned') as staff_name,
      count(*) filter (where o.status not in ('order_cancelled', 'order_returned'))::int as total_orders,
      count(*) filter (where o.status in ('order_confirmed', 'order_shipped', 'order_delivered', 'order_completed'))::int as confirmed_orders,
      count(*) filter (where o.status in ('order_delivered', 'order_completed'))::int as delivered_orders,
      count(*) filter (where o.status in ('order_cancelled', 'order_returned'))::int as cancelled_orders,
      coalesce(sum(o.total) filter (where o.status in ('order_cancelled', 'order_returned')), 0) as cancelled_amount,
      coalesce(sum(o.total) filter (where o.status not in ('order_cancelled', 'order_returned')), 0) as revenue
    from public.orders o
    left join public.staff s on s.id = o.created_by
    where o.deleted_at is null
      and (v_can_all or v_can_team_sales or o.created_by = v_uid)
      and (p_from is null or o.created_at >= p_from)
      and (p_to is null or o.created_at <= p_to)
    group by o.created_by, s.name
  ) t;

  select coalesce(jsonb_agg(row_to_json(p_agg) order by p_agg.total_qty desc), '[]'::jsonb)
  into v_by_product
  from (
    select
      p_base.name,
      sum(p_base.qty)::int as total_qty,
      sum(p_base.revenue) as total_revenue,
      jsonb_agg(
        jsonb_build_object(
          'variant', p_base.variant,
          'size', p_base.size,
          'qty', p_base.qty,
          'revenue', p_base.revenue
        )
        order by p_base.qty desc
      ) as breakdown
    from (
      select
        oi.name,
        coalesce(oi.variant, '') as variant,
        coalesce(oi.size, '') as size,
        sum(oi.qty)::int as qty,
        sum(oi.subtotal) as revenue
      from public.order_items oi
      join public.orders o on o.id = oi.order_id
      where o.deleted_at is null
        and o.status not in ('order_cancelled', 'order_returned')
        and oi.kind = 'new'
        and (v_can_all or o.created_by = v_uid)
        and (p_from is null or o.created_at >= p_from)
        and (p_to is null or o.created_at <= p_to)
      group by oi.name, coalesce(oi.variant, ''), coalesce(oi.size, '')
    ) p_base
    group by p_base.name
  ) p_agg;

  select coalesce(jsonb_agg(row_to_json(src) order by src.total_orders desc), '[]'::jsonb)
  into v_by_source
  from (
    select
      o.source,
      count(*) filter (where o.status not in ('order_cancelled', 'order_returned'))::int as total_orders,
      count(*) filter (where o.status in ('order_cancelled', 'order_returned'))::int as cancelled_orders,
      coalesce(sum(o.total) filter (where o.status in ('order_cancelled', 'order_returned')), 0) as cancelled_amount,
      coalesce(sum(o.total) filter (where o.status not in ('order_cancelled', 'order_returned')), 0) as revenue
    from public.orders o
    where o.deleted_at is null
      and (v_can_all or o.created_by = v_uid)
      and (p_from is null or o.created_at >= p_from)
      and (p_to is null or o.created_at <= p_to)
    group by o.source
  ) src;

  select coalesce(jsonb_agg(row_to_json(d) order by d.day asc), '[]'::jsonb)
  into v_daily
  from (
    select
      (o.created_at at time zone 'Asia/Dhaka')::date as day,
      count(*) filter (where o.status not in ('order_cancelled', 'order_returned'))::int as total_orders,
      count(*) filter (where o.status in ('order_cancelled', 'order_returned'))::int as cancelled_orders,
      coalesce(sum(o.total) filter (where o.status in ('order_cancelled', 'order_returned')), 0) as cancelled_amount,
      coalesce(sum(o.total) filter (where o.status not in ('order_cancelled', 'order_returned')), 0) as revenue,
      count(*) filter (where o.status not in ('order_cancelled', 'order_returned') and o.location = 'inside')::int as inside_count,
      count(*) filter (where o.status not in ('order_cancelled', 'order_returned') and o.location = 'outside')::int as outside_count
    from public.orders o
    where o.deleted_at is null
      and (v_can_all or o.created_by = v_uid)
      and (p_from is null or o.created_at >= p_from)
      and (p_to is null or o.created_at <= p_to)
    group by (o.created_at at time zone 'Asia/Dhaka')::date
  ) d;

  return jsonb_build_object(
    'team_sales_visible', (v_can_team_sales or (v_is_owner and v_team_visible)),
    'is_owner', v_can_all,
    'totals', v_totals,
    'by_staff', v_by_staff,
    'by_product', v_by_product,
    'by_source', v_by_source,
    'daily_series', v_daily
  );
end;
$$;

create or replace function public.profit_summary(
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_start_date date;
  v_end_date date;
  v_days int;
  v_expense jsonb;
  v_ad_daily numeric := 0;
  v_ad_cost numeric := 0;
  v_wage_cost numeric := 0;
  v_daily_wage numeric := 0;
  v_operating_cost numeric := 0;
  v_revenue numeric := 0;
  v_cogs numeric := 0;
  v_courier_cost numeric := 0;
  v_total_expense numeric := 0;
  v_net_income numeric := 0;
  v_net_profit numeric := 0;
  v_wage jsonb;
  v_cursor date;
  v_last_month date;
  v_month_start date;
  v_month_end date;
  v_cov_from date;
  v_cov_to date;
  v_cov_days int;
  v_daily jsonb;
begin
  if not public.staff_has_permission('view_profit_loss') then
    raise exception 'FORBIDDEN: Profit & Loss permission required';
  end if;

  if p_to is not null then
    v_end_date := (p_to at time zone 'Asia/Dhaka')::date;
  else
    v_end_date := (now() at time zone 'Asia/Dhaka')::date;
  end if;

  if p_from is not null then
    v_start_date := (p_from at time zone 'Asia/Dhaka')::date;
  else
    select coalesce(min((created_at at time zone 'Asia/Dhaka')::date), v_end_date)
    into v_start_date
    from public.orders
    where deleted_at is null;
  end if;

  if v_start_date > v_end_date then
    v_start_date := v_end_date;
  end if;

  v_days := greatest(1, (v_end_date - v_start_date) + 1);

  select expense into v_expense from public.owner_settings where id = 1;
  v_expense := coalesce(v_expense, '{"adDailyUsd": 10, "usdRate": 150, "wages": []}'::jsonb);

  v_ad_daily := greatest(0, coalesce((v_expense->>'adDailyUsd')::numeric, 0))
              * greatest(0, coalesce((v_expense->>'usdRate')::numeric, 0));
  v_ad_cost := round(v_ad_daily * v_days, 2);

  for v_wage in select * from jsonb_array_elements(coalesce(v_expense->'wages', '[]'::jsonb)) loop
    v_daily_wage := v_daily_wage + (greatest(0, coalesce((v_wage->>'monthly')::numeric, 0)) / 30.0);
    v_cursor := date_trunc('month', v_start_date)::date;
    v_last_month := date_trunc('month', v_end_date)::date;
    while v_cursor <= v_last_month loop
      v_month_start := v_cursor;
      v_month_end := (v_cursor + interval '1 month - 1 day')::date;
      v_cov_from := greatest(v_start_date, v_month_start);
      v_cov_to := least(v_end_date, v_month_end);
      v_cov_days := greatest(0, (v_cov_to - v_cov_from) + 1);
      v_wage_cost := v_wage_cost + (
        greatest(0, coalesce((v_wage->>'monthly')::numeric, 0))
        * v_cov_days::numeric
        / extract(day from v_month_end)::numeric
      );
      v_cursor := (v_cursor + interval '1 month')::date;
    end loop;
  end loop;
  v_wage_cost := round(v_wage_cost, 2);
  v_operating_cost := round(v_ad_cost + v_wage_cost, 2);

  select
    coalesce(sum(o.total), 0),
    coalesce(sum(coalesce(f.cogs, 0)), 0),
    coalesce(sum(coalesce(f.courier_cost, 0)), 0)
  into v_revenue, v_cogs, v_courier_cost
  from public.orders o
  left join public.order_finance f on f.order_id = o.id
  where o.deleted_at is null
    and o.status not in ('order_cancelled', 'order_returned')
    and (p_from is null or o.created_at >= p_from)
    and (p_to is null or o.created_at <= p_to);

  v_total_expense := round(v_cogs + v_courier_cost + v_operating_cost, 2);
  v_net_income := round(v_revenue - v_cogs - v_courier_cost, 2);
  v_net_profit := round(v_revenue - v_total_expense, 2);

  select coalesce(jsonb_agg(row_to_json(d) order by d.day asc), '[]'::jsonb)
  into v_daily
  from (
    select
      (o.created_at at time zone 'Asia/Dhaka')::date as day,
      coalesce(sum(o.total), 0) as revenue,
      coalesce(sum(coalesce(f.cogs, 0)), 0) as cogs,
      coalesce(sum(coalesce(f.courier_cost, 0)), 0) as courier_cost,
      round(v_ad_daily + v_daily_wage, 2) as operating_cost,
      round(
        coalesce(sum(o.total), 0)
        - coalesce(sum(coalesce(f.cogs, 0)), 0)
        - coalesce(sum(coalesce(f.courier_cost, 0)), 0)
        - (v_ad_daily + v_daily_wage),
        2
      ) as net_profit
    from public.orders o
    left join public.order_finance f on f.order_id = o.id
    where o.deleted_at is null
      and o.status not in ('order_cancelled', 'order_returned')
      and (p_from is null or o.created_at >= p_from)
      and (p_to is null or o.created_at <= p_to)
    group by (o.created_at at time zone 'Asia/Dhaka')::date
  ) d;

  return jsonb_build_object(
    'period_days', v_days,
    'start_date', v_start_date,
    'end_date', v_end_date,
    'revenue', round(v_revenue, 2),
    'cogs', round(v_cogs, 2),
    'courier_cost', round(v_courier_cost, 2),
    'ad_cost', v_ad_cost,
    'wage_cost', v_wage_cost,
    'operating_cost', v_operating_cost,
    'total_expense', v_total_expense,
    'net_income', v_net_income,
    'net_profit', v_net_profit,
    'daily_series', v_daily
  );
end;
$$;
