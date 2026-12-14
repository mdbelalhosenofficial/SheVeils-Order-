-- ============================================================================
-- Migration 012: Cancelled Amount Tracking + Payment Summary Accuracy Sync
-- - Adds cancelled_amount & returned_amount to sales_summary RPC totals,
--   and cancelled_amount to by_staff, by_source, and daily_series.
-- - Aligns advance_collected & outstanding_due calculation when payment_status = 'unpaid'.
-- ============================================================================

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
