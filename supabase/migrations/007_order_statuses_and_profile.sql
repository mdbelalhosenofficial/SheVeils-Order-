-- ============================================================================
-- SheVeils Order Management — 007 Migration: 10 Order Statuses & Developer Profile
--   - Expands `public.orders.status` CHECK constraint to the exact 10 statuses:
--       order_placed, order_confirmed, order_shipped, order_delivered,
--       order_completed, order_cancelled, order_returned, on_hold,
--       payment_onprocess, payment_failed
--   - Migrates existing rows:
--       pending -> order_placed
--       confirmed -> order_confirmed
--       delivered -> order_delivered
--       cancelled -> order_cancelled
--   - Updates default status to 'order_placed'
--   - Updates `orders_sync_delivered_at()` for order_delivered & order_completed
--   - Updates `create_order`, `update_order_status`, `customer_lookup`,
--     `sales_summary`, and `profit_summary` RPCs
-- ============================================================================

-- 1. Drop any existing status CHECK constraint on public.orders safely
do $$
declare
  v_conname text;
begin
  for v_conname in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'public.orders'::regclass
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ~* '\mstatus\M'
  loop
    execute format('alter table public.orders drop constraint if exists %I', v_conname);
  end loop;
end $$;

-- 2. Normalize existing statuses to new canonical slugs
update public.orders
set status = case status
  when 'pending' then 'order_placed'
  when 'confirmed' then 'order_confirmed'
  when 'delivered' then 'order_delivered'
  when 'cancelled' then 'order_cancelled'
  else status
end
where status in ('pending', 'confirmed', 'delivered', 'cancelled');

-- 3. Default & new CHECK constraint
alter table public.orders
  alter column status set default 'order_placed';

alter table public.orders
  add constraint orders_status_check
  check (status in (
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
  ));

-- 4. Backfill delivered_at for delivered/completed orders
update public.orders
set delivered_at = coalesce(delivered_at, updated_at)
where status in ('order_delivered', 'order_completed')
  and delivered_at is null;

-- 5. Update trigger for delivered_at
create or replace function public.orders_sync_delivered_at()
returns trigger
language plpgsql
as $$
begin
  if new.status in ('order_delivered', 'order_completed')
     and (old.status is distinct from new.status or new.delivered_at is null) then
    new.delivered_at := coalesce(new.delivered_at, now());
  end if;
  return new;
end;
$$;

drop trigger if exists trg_orders_delivered_at on public.orders;
create trigger trg_orders_delivered_at
  before insert or update of status on public.orders
  for each row execute function public.orders_sync_delivered_at();

-- 6. Update create_order RPC default status -> 'order_placed'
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

-- 7. Update update_order_status RPC for all 10 statuses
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

  if not public.is_owner() and v_cur.created_by is distinct from v_uid then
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

-- 8. Update customer_lookup RPC
create or replace function public.customer_lookup(p_phone text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_is_owner boolean := public.is_owner();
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
    and (v_is_owner or created_by = v_uid);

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
    and (v_is_owner or created_by = v_uid)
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
    and (v_is_owner or o.created_by = v_uid)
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

-- 9. Update sales_summary RPC (all 10 statuses; exclude cancelled & returned from revenue)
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
    'returned_orders', count(*) filter (where status = 'order_returned'),
    'on_hold_orders', count(*) filter (where status = 'on_hold'),
    'payment_onprocess_orders', count(*) filter (where status = 'payment_onprocess'),
    'payment_failed_orders', count(*) filter (where status = 'payment_failed'),
    'revenue', coalesce(sum(total) filter (where status not in ('order_cancelled', 'order_returned')), 0),
    'advance_collected', coalesce(sum(
      case
        when payment_status = 'paid' then total
        else least(coalesce(advance_amount, 0), total)
      end
    ) filter (where status not in ('order_cancelled', 'order_returned')), 0),
    'outstanding_due', coalesce(sum(
      greatest(0, total - case
        when payment_status = 'paid' then total
        else least(coalesce(advance_amount, 0), total)
      end)
    ) filter (where status not in ('order_cancelled', 'order_returned')), 0),
    'inside_count', count(*) filter (where status not in ('order_cancelled', 'order_returned') and location = 'inside'),
    'outside_count', count(*) filter (where status not in ('order_cancelled', 'order_returned') and location = 'outside')
  )
  into v_totals
  from public.orders o
  where o.deleted_at is null
    and (v_is_owner or o.created_by = v_uid)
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
      coalesce(sum(o.total) filter (where o.status not in ('order_cancelled', 'order_returned')), 0) as revenue
    from public.orders o
    left join public.staff s on s.id = o.created_by
    where o.deleted_at is null
      and (v_is_owner or o.created_by = v_uid)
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
        and (v_is_owner or o.created_by = v_uid)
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
      coalesce(sum(o.total) filter (where o.status not in ('order_cancelled', 'order_returned')), 0) as revenue
    from public.orders o
    where o.deleted_at is null
      and (v_is_owner or o.created_by = v_uid)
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
      coalesce(sum(o.total) filter (where o.status not in ('order_cancelled', 'order_returned')), 0) as revenue,
      count(*) filter (where o.status not in ('order_cancelled', 'order_returned') and o.location = 'inside')::int as inside_count,
      count(*) filter (where o.status not in ('order_cancelled', 'order_returned') and o.location = 'outside')::int as outside_count
    from public.orders o
    where o.deleted_at is null
      and (v_is_owner or o.created_by = v_uid)
      and (p_from is null or o.created_at >= p_from)
      and (p_to is null or o.created_at <= p_to)
    group by (o.created_at at time zone 'Asia/Dhaka')::date
  ) d;

  return jsonb_build_object(
    'team_sales_visible', case when v_is_owner then v_team_visible else false end,
    'is_owner', v_is_owner,
    'totals', v_totals,
    'by_staff', v_by_staff,
    'by_product', v_by_product,
    'by_source', v_by_source,
    'daily_series', v_daily
  );
end;
$$;

-- 10. Update profit_summary RPC to exclude order_cancelled & order_returned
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
  if not public.is_owner() then
    raise exception 'FORBIDDEN: Owner access only';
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
