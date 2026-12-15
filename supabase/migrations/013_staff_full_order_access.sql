-- ============================================================================
-- Migration 013: Full Order View & Edit Access for Staff / Order Handlers
--   - Updates `staff_has_permission(text)` so order-operations permissions
--     default to TRUE for all staff roles unless explicitly disabled by Owner
--   - Backfills existing non-owner rows in `public.staff` so teammates can
--     view and edit all team orders, statuses, payments, and quick replies
--   - Syncs cached `settings.company.staff_profiles` for non-owner members
--   - Preserves Owner-only restrictions on Profit/Loss, Expenses, Delete
--     Orders, Product Catalog, Team Duty Admin, and Role Privacy
-- ============================================================================

-- 1. Update staff_has_permission(text) with order-operations defaults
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

-- 2. Backfill existing non-owner staff rows with full order handling permissions
--    (keeps delete_orders, view_profit_loss, manage_expenses, manage_products, manage_team_duty intact)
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

-- 3. Sync cached staff_profiles inside public.settings.company for non-owners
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
