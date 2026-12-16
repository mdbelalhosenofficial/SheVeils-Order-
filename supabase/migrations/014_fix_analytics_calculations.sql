-- ============================================================================
-- Migration 014 (Self-Contained & Idempotent):
-- Comprehensive Analytics & Profit Calculation Fix
-- - Normalizes ALL canonical + legacy order statuses ('cancelled', 'canceled',
--   'returned', 'pending', 'confirmed', 'shipped', 'delivered', 'completed')
--   across customer_lookup, sales_summary, and profit_summary.
-- - Ensures cancelled/returned orders NEVER count in Daily Orders & Sales,
--   totals, staff breakdown, source breakdown, product sales, or profit math.
-- - Aligns profit_summary daily_series wage proration with calendar month days.
-- ============================================================================

create or replace function public.normalize_order_status_slug(p_raw text)
returns text
language sql
immutable
as $$
  select case lower(btrim(coalesce(p_raw, 'order_placed')))
    when 'pending' then 'order_placed'
    when 'order placed' then 'order_placed'
    when 'order_placed' then 'order_placed'
    when 'confirmed' then 'order_confirmed'
    when 'order confirmed' then 'order_confirmed'
    when 'order_confirmed' then 'order_confirmed'
    when 'shipped' then 'order_shipped'
    when 'order shipped' then 'order_shipped'
    when 'order_shipped' then 'order_shipped'
    when 'delivered' then 'order_delivered'
    when 'order delivered' then 'order_delivered'
    when 'order_delivered' then 'order_delivered'
    when 'completed' then 'order_completed'
    when 'order completed' then 'order_completed'
    when 'order_completed' then 'order_completed'
    when 'cancelled' then 'order_cancelled'
    when 'canceled' then 'order_cancelled'
    when 'order cancelled' then 'order_cancelled'
    when 'order_cancelled' then 'order_cancelled'
    when 'returned' then 'order_returned'
    when 'order returned' then 'order_returned'
    when 'order_returned' then 'order_returned'
    when 'on hold' then 'on_hold'
    when 'on_hold' then 'on_hold'
    when 'payment onprocess' then 'payment_onprocess'
    when 'payment on process' then 'payment_onprocess'
    when 'payment_onprocess' then 'payment_onprocess'
    when 'payment failed' then 'payment_failed'
    when 'payment_failed' then 'payment_failed'
    else 'order_placed'
  end;
$$;

revoke all on function public.normalize_order_status_slug(text) from public;
grant execute on function public.normalize_order_status_slug(text) to authenticated;

alter table public.staff
  add column if not exists permissions jsonb not null default '{}'::jsonb;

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
    count(*) filter (
      where public.normalize_order_status_slug(status) in ('order_cancelled', 'order_returned')
    )::int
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
      'status', public.normalize_order_status_slug(o.status),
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
    'total_orders', count(*) filter (where st not in ('order_cancelled', 'order_returned')),
    'pending_orders', count(*) filter (where st = 'order_placed'),
    'placed_orders', count(*) filter (where st = 'order_placed'),
    'confirmed_orders', count(*) filter (where st = 'order_confirmed'),
    'shipped_orders', count(*) filter (where st = 'order_shipped'),
    'delivered_orders', count(*) filter (where st = 'order_delivered'),
    'completed_orders', count(*) filter (where st = 'order_completed'),
    'cancelled_orders', count(*) filter (where st = 'order_cancelled'),
    'cancelled_amount', coalesce(sum(total) filter (where st = 'order_cancelled'), 0),
    'returned_orders', count(*) filter (where st = 'order_returned'),
    'returned_amount', coalesce(sum(total) filter (where st = 'order_returned'), 0),
    'on_hold_orders', count(*) filter (where st = 'on_hold'),
    'payment_onprocess_orders', count(*) filter (where st = 'payment_onprocess'),
    'payment_failed_orders', count(*) filter (where st = 'payment_failed'),
    'revenue', coalesce(sum(total) filter (where st not in ('order_cancelled', 'order_returned')), 0),
    'advance_collected', coalesce(sum(
      case
        when payment_status = 'paid' then total
        when payment_status = 'unpaid' then 0
        else least(coalesce(advance_amount, 0), total)
      end
    ) filter (where st not in ('order_cancelled', 'order_returned')), 0),
    'outstanding_due', coalesce(sum(
      greatest(0, total - case
        when payment_status = 'paid' then total
        when payment_status = 'unpaid' then 0
        else least(coalesce(advance_amount, 0), total)
      end)
    ) filter (where st not in ('order_cancelled', 'order_returned')), 0),
    'inside_count', count(*) filter (where st not in ('order_cancelled', 'order_returned') and location = 'inside'),
    'outside_count', count(*) filter (where st not in ('order_cancelled', 'order_returned') and location = 'outside')
  )
  into v_totals
  from (
    select
      o.*,
      public.normalize_order_status_slug(o.status) as st
    from public.orders o
    where o.deleted_at is null
      and (v_can_all or o.created_by = v_uid)
      and (p_from is null or o.created_at >= p_from)
      and (p_to is null or o.created_at <= p_to)
  ) norm;

  select coalesce(jsonb_agg(row_to_json(t) order by t.revenue desc), '[]'::jsonb)
  into v_by_staff
  from (
    select
      o.created_by as staff_id,
      coalesce(s.name, 'Unassigned') as staff_name,
      count(*) filter (where public.normalize_order_status_slug(o.status) not in ('order_cancelled', 'order_returned'))::int as total_orders,
      count(*) filter (where public.normalize_order_status_slug(o.status) in ('order_confirmed', 'order_shipped', 'order_delivered', 'order_completed'))::int as confirmed_orders,
      count(*) filter (where public.normalize_order_status_slug(o.status) in ('order_delivered', 'order_completed'))::int as delivered_orders,
      count(*) filter (where public.normalize_order_status_slug(o.status) in ('order_cancelled', 'order_returned'))::int as cancelled_orders,
      coalesce(sum(o.total) filter (where public.normalize_order_status_slug(o.status) in ('order_cancelled', 'order_returned')), 0) as cancelled_amount,
      coalesce(sum(o.total) filter (where public.normalize_order_status_slug(o.status) not in ('order_cancelled', 'order_returned')), 0) as revenue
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
        and public.normalize_order_status_slug(o.status) not in ('order_cancelled', 'order_returned')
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
      count(*) filter (where public.normalize_order_status_slug(o.status) not in ('order_cancelled', 'order_returned'))::int as total_orders,
      count(*) filter (where public.normalize_order_status_slug(o.status) in ('order_cancelled', 'order_returned'))::int as cancelled_orders,
      coalesce(sum(o.total) filter (where public.normalize_order_status_slug(o.status) in ('order_cancelled', 'order_returned')), 0) as cancelled_amount,
      coalesce(sum(o.total) filter (where public.normalize_order_status_slug(o.status) not in ('order_cancelled', 'order_returned')), 0) as revenue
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
      count(*) filter (where public.normalize_order_status_slug(o.status) not in ('order_cancelled', 'order_returned'))::int as total_orders,
      count(*) filter (where public.normalize_order_status_slug(o.status) in ('order_cancelled', 'order_returned'))::int as cancelled_orders,
      coalesce(sum(o.total) filter (where public.normalize_order_status_slug(o.status) in ('order_cancelled', 'order_returned')), 0) as cancelled_amount,
      coalesce(sum(o.total) filter (where public.normalize_order_status_slug(o.status) not in ('order_cancelled', 'order_returned')), 0) as revenue,
      count(*) filter (where public.normalize_order_status_slug(o.status) not in ('order_cancelled', 'order_returned') and o.location = 'inside')::int as inside_count,
      count(*) filter (where public.normalize_order_status_slug(o.status) not in ('order_cancelled', 'order_returned') and o.location = 'outside')::int as outside_count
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
  v_monthly_wages numeric := 0;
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
  v_operating_cost := round(v_ad_cost + v_wage_cost, 2);

  select
    coalesce(sum(o.total), 0),
    coalesce(sum(coalesce(f.cogs, 0)), 0),
    coalesce(sum(coalesce(f.courier_cost, 0)), 0)
  into v_revenue, v_cogs, v_courier_cost
  from public.orders o
  left join public.order_finance f on f.order_id = o.id
  where o.deleted_at is null
    and public.normalize_order_status_slug(o.status) not in ('order_cancelled', 'order_returned')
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
        ),
        2
      ) as operating_cost,
      round(
        d.revenue - d.cogs - d.courier_cost - round(
          v_ad_daily + (
            v_monthly_wages
            / extract(day from (date_trunc('month', d.day) + interval '1 month - 1 day'))::numeric
          ),
          2
        ),
        2
      ) as net_profit
    from (
      select
        (o.created_at at time zone 'Asia/Dhaka')::date as day,
        coalesce(sum(o.total), 0) as revenue,
        coalesce(sum(coalesce(f.cogs, 0)), 0) as cogs,
        coalesce(sum(coalesce(f.courier_cost, 0)), 0) as courier_cost
      from public.orders o
      left join public.order_finance f on f.order_id = o.id
      where o.deleted_at is null
        and public.normalize_order_status_slug(o.status) not in ('order_cancelled', 'order_returned')
        and (p_from is null or o.created_at >= p_from)
        and (p_to is null or o.created_at <= p_to)
      group by (o.created_at at time zone 'Asia/Dhaka')::date
    ) d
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
    'operating_cost', v_operating_cost,
    'total_expense', v_total_expense,
    'net_income', v_net_income,
    'net_profit', v_net_profit,
    'daily_series', v_daily
  );
end;
$$;
