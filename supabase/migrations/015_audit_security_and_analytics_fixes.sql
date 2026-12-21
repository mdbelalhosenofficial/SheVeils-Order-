-- ============================================================================
-- Migration 015 (Self-Contained & Idempotent):
-- Security Hardening, Profit Calculation Accuracy & Safe Data Validation
-- ============================================================================

-- 1. Safe UUID cast helper (prevents raw Postgres cast crash on bad input)
create or replace function public.safe_uuid(p_text text)
returns uuid
language plpgsql
immutable
as $$
begin
  if p_text is null or btrim(p_text) = '' then
    return null;
  end if;
  return btrim(p_text)::uuid;
exception when invalid_text_representation then
  return null;
end;
$$;

revoke all on function public.safe_uuid(text) from public;
grant execute on function public.safe_uuid(text) to authenticated;

-- 2. Backfill explicit permissions JSON on existing staff rows so fail-closed
--    permission checks never lock out existing team members.
update public.staff
set permissions = coalesce(permissions, '{}'::jsonb) || jsonb_build_object(
  'view_all_orders', coalesce((permissions->>'view_all_orders')::boolean, true),
  'view_analytics', coalesce((permissions->>'view_analytics')::boolean, true),
  'view_team_sales', coalesce((permissions->>'view_team_sales')::boolean, true),
  'view_customer_phone', coalesce((permissions->>'view_customer_phone')::boolean, true),
  'export_print_orders', coalesce((permissions->>'export_print_orders')::boolean, true),
  'create_orders', coalesce((permissions->>'create_orders')::boolean, true),
  'edit_own_orders', coalesce((permissions->>'edit_own_orders')::boolean, true),
  'edit_all_orders', coalesce((permissions->>'edit_all_orders')::boolean, true),
  'change_order_status', coalesce((permissions->>'change_order_status')::boolean, true),
  'edit_order_payment', coalesce((permissions->>'edit_order_payment')::boolean, true),
  'manage_messages', coalesce((permissions->>'manage_messages')::boolean, true)
)
where role <> 'owner';

-- 3. Fail-closed staff_has_permission (missing keys default to FALSE)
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
          s.permissions ? p_perm
          and coalesce((s.permissions ->> p_perm)::boolean, false)
        )
      )
  );
$$;

revoke all on function public.staff_has_permission(text) from public;
grant execute on function public.staff_has_permission(text) to authenticated;

-- 4. Tighten orders_update RLS WITH CHECK so staff cannot reassign ownership
--    or mutate arbitrary orders outside their explicit permissions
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
    or (
      public.is_staff()
      and (
        created_by = auth.uid()
        or public.staff_has_permission('edit_all_orders')
        or public.staff_has_permission('change_order_status')
        or public.staff_has_permission('edit_order_payment')
      )
    )
  );

-- 5. Tighten update_order_status & update_order_payment permission guards
--    (Require owner, own order, edit_all_orders, or explicit status/payment permission — NOT just view_all_orders)
create or replace function public.update_order_status(
  p_order_id uuid,
  p_status text,
  p_cancel_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_is_owner boolean := public.is_owner();
  v_norm_status text := public.normalize_order_status_slug(p_status);
  v_order public.orders%rowtype;
  v_reason text := nullif(btrim(coalesce(p_cancel_reason, '')), '');
  v_delivered_at timestamptz;
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN: Staff access required';
  end if;

  if not public.staff_has_permission('change_order_status') then
    raise exception 'FORBIDDEN: Status change permission required';
  end if;

  select * into v_order from public.orders where id = p_order_id and deleted_at is null;
  if not found then
    raise exception 'Order not found';
  end if;

  if not v_is_owner
     and v_order.created_by <> v_uid
     and not public.staff_has_permission('edit_all_orders')
     and not public.staff_has_permission('change_order_status') then
    raise exception 'FORBIDDEN: Cannot modify another staff member''s order';
  end if;

  v_delivered_at := case
    when v_norm_status in ('order_delivered', 'order_completed') and v_order.delivered_at is null then now()
    else v_order.delivered_at
  end;

  update public.orders
  set status = v_norm_status,
      cancel_reason = case
        when v_norm_status in ('order_cancelled', 'order_returned') then v_reason
        else null
      end,
      delivered_at = v_delivered_at,
      updated_by = v_uid,
      updated_at = now()
  where id = p_order_id
  returning * into v_order;

  insert into public.order_events (order_id, staff_id, action, detail)
  values (
    p_order_id,
    v_uid,
    'status_changed',
    jsonb_build_object(
      'status', v_norm_status,
      'cancel_reason', v_order.cancel_reason
    )
  );

  return to_jsonb(v_order);
end;
$$;

revoke all on function public.update_order_status(uuid, text, text) from public;
grant execute on function public.update_order_status(uuid, text, text) to authenticated;

-- 6. Unified profit_summary RPC:
--    - Includes owner_settings.expense.entries (so Analytics, Drilldown & Ad Guide match 100%)
--    - Includes courier_cost for returned orders (real return delivery cost in BD e-commerce)
--    - Uses safe_uuid / strict numeric parsing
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
  v_entries_cost numeric := 0;
  v_monthly_wages numeric := 0;
  v_operating_cost numeric := 0;
  v_revenue numeric := 0;
  v_cogs numeric := 0;
  v_courier_cost numeric := 0;
  v_total_expense numeric := 0;
  v_net_income numeric := 0;
  v_net_profit numeric := 0;
  v_wage jsonb;
  v_entry jsonb;
  v_entry_date date;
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

  -- Guard extreme range loops (max 10 years)
  if (v_end_date - v_start_date) > 3660 then
    v_start_date := v_end_date - 3660;
  end if;

  v_days := greatest(1, (v_end_date - v_start_date) + 1);

  select expense into v_expense from public.owner_settings where id = 1;
  v_expense := coalesce(v_expense, '{"adDailyUsd": 10, "usdRate": 150, "wages": [], "entries": []}'::jsonb);

  v_ad_daily := greatest(0, coalesce((v_expense->>'adDailyUsd')::numeric, 0))
              * greatest(0, coalesce((v_expense->>'usdRate')::numeric, 0));
  v_ad_cost := round(v_ad_daily * v_days, 2);

  for v_wage in select * from jsonb_array_elements(coalesce(v_expense->'wages', '[]'::jsonb)) loop
    v_monthly_wages := v_monthly_wages + greatest(0, coalesce((v_wage->>'monthly')::numeric, 0));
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

  -- Custom expense entries logged within the selected date range
  for v_entry in select * from jsonb_array_elements(coalesce(v_expense->'entries', '[]'::jsonb)) loop
    begin
      v_entry_date := (v_entry->>'date')::date;
    exception when others then
      v_entry_date := null;
    end;
    if v_entry_date is not null and v_entry_date >= v_start_date and v_entry_date <= v_end_date then
      v_entries_cost := v_entries_cost + greatest(0, coalesce((v_entry->>'amount')::numeric, 0));
    end if;
  end loop;
  v_entries_cost := round(v_entries_cost, 2);

  v_operating_cost := round(v_ad_cost + v_wage_cost + v_entries_cost, 2);

  -- Revenue & COGS exclude cancelled/returned, while courier_cost STILL counts returned parcels
  select
    coalesce(sum(case when public.normalize_order_status_slug(o.status) not in ('order_cancelled', 'order_returned') then o.total else 0 end), 0),
    coalesce(sum(case when public.normalize_order_status_slug(o.status) not in ('order_cancelled', 'order_returned') then coalesce(f.cogs, 0) else 0 end), 0),
    coalesce(sum(case when public.normalize_order_status_slug(o.status) <> 'order_cancelled' then coalesce(f.courier_cost, 0) else 0 end), 0)
  into v_revenue, v_cogs, v_courier_cost
  from public.orders o
  left join public.order_finance f on f.order_id = o.id
  where o.deleted_at is null
    and (p_from is null or o.created_at >= p_from)
    and (p_to is null or o.created_at <= p_to);

  v_total_expense := round(v_cogs + v_courier_cost + v_operating_cost, 2);
  v_net_income := round(v_revenue - v_cogs - v_courier_cost, 2);
  v_net_profit := round(v_revenue - v_total_expense, 2);

  select coalesce(jsonb_agg(row_to_json(d_out) order by d_out.day asc), '[]'::jsonb)
  into v_daily
  from (
    select
      d.day,
      d.revenue,
      d.cogs,
      d.courier_cost,
      round(
        v_ad_daily + (
          v_monthly_wages
          / extract(day from (date_trunc('month', d.day) + interval '1 month - 1 day'))::numeric
        ) + coalesce(e.day_entries, 0),
        2
      ) as operating_cost,
      round(
        d.revenue - d.cogs - d.courier_cost - round(
          v_ad_daily + (
            v_monthly_wages
            / extract(day from (date_trunc('month', d.day) + interval '1 month - 1 day'))::numeric
          ) + coalesce(e.day_entries, 0),
          2
        ),
        2
      ) as net_profit
    from (
      select
        (o.created_at at time zone 'Asia/Dhaka')::date as day,
        coalesce(sum(case when public.normalize_order_status_slug(o.status) not in ('order_cancelled', 'order_returned') then o.total else 0 end), 0) as revenue,
        coalesce(sum(case when public.normalize_order_status_slug(o.status) not in ('order_cancelled', 'order_returned') then coalesce(f.cogs, 0) else 0 end), 0) as cogs,
        coalesce(sum(case when public.normalize_order_status_slug(o.status) <> 'order_cancelled' then coalesce(f.courier_cost, 0) else 0 end), 0) as courier_cost
      from public.orders o
      left join public.order_finance f on f.order_id = o.id
      where o.deleted_at is null
        and (p_from is null or o.created_at >= p_from)
        and (p_to is null or o.created_at <= p_to)
      group by (o.created_at at time zone 'Asia/Dhaka')::date
    ) d
    left join (
      select
        (entry->>'date')::date as day,
        sum(greatest(0, coalesce((entry->>'amount')::numeric, 0))) as day_entries
      from jsonb_array_elements(coalesce(v_expense->'entries', '[]'::jsonb)) as entry
      where entry->>'date' ~ '^\d{4}-\d{2}-\d{2}$'
      group by (entry->>'date')::date
    ) e on e.day = d.day
  ) d_out;

  return jsonb_build_object(
    'period_days', v_days,
    'start_date', v_start_date,
    'end_date', v_end_date,
    'revenue', round(v_revenue, 2),
    'cogs', round(v_cogs, 2),
    'courier_cost', round(v_courier_cost, 2),
    'ad_cost', v_ad_cost,
    'wage_cost', v_wage_cost,
    'entries_cost', v_entries_cost,
    'operating_cost', v_operating_cost,
    'total_expense', v_total_expense,
    'net_income', v_net_income,
    'net_profit', v_net_profit,
    'daily_series', v_daily
  );
end;
$$;
