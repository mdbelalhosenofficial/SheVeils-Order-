-- ============================================================================
-- SheVeils Order Management — 004 Migration: Strict Staff vs Owner Visibility
--   - Staff (`role = 'staff'`) can ONLY view/edit/delete their own orders (`created_by = auth.uid()`)
--   - Owner (`role = 'owner'`) can view/manage ALL orders across all staff
--   - Enforces ownership inside RLS policies AND all security definer RPCs
-- ============================================================================

-- 1. RLS Policies for orders, order_items, order_events
drop policy if exists orders_select on public.orders;
create policy orders_select on public.orders
  for select to authenticated
  using (public.is_owner() or (public.is_staff() and created_by = auth.uid()));

drop policy if exists orders_update on public.orders;
create policy orders_update on public.orders
  for update to authenticated
  using (public.is_owner() or (public.is_staff() and created_by = auth.uid()))
  with check (public.is_owner() or (public.is_staff() and created_by = auth.uid()));

drop policy if exists order_items_select on public.order_items;
create policy order_items_select on public.order_items
  for select to authenticated
  using (
    public.is_owner()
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
    or (
      public.is_staff()
      and exists (
        select 1 from public.orders o
        where o.id = order_id and o.created_by = auth.uid()
      )
    )
  );

-- 2. RPCs: Enforce owner OR created_by = auth.uid() inside security definer RPCs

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

  if not public.is_owner() and v_cur.created_by is distinct from v_uid then
    raise exception 'UNAUTHORIZED: You can only edit your own orders';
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

  if v_is_exchange then
    v_is_free_delivery := false;
    v_discount := 0;
    v_advance_amount := 0;
    v_advance_method := '';
    v_delivery_charge := greatest(0, coalesce((payload->>'delivery_charge')::numeric, v_courier_cost));
  else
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
  end if;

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
      v_item_price := greatest(0, coalesce((v_item->>'unit_price')::numeric, v_prod_rec.price));
      v_prod_cost := v_prod_rec.cost;
    else
      v_item_name := btrim(coalesce(v_item->>'name', ''));
      if v_item_name = '' then raise exception 'VALIDATION_ERROR: Item name is required'; end if;
      v_item_price := greatest(0, coalesce((v_item->>'unit_price')::numeric, 0));
    end if;

    if v_kind = 'new' then
      v_new_count := v_new_count + 1;
      if not v_is_exchange then v_product_total := v_product_total + (v_item_price * v_item_qty); end if;
      v_cogs := v_cogs + (v_prod_cost * v_item_qty);
    else
      v_ret_count := v_ret_count + 1;
    end if;
  end loop;

  if v_new_count = 0 then raise exception 'VALIDATION_ERROR: At least one new item is required'; end if;
  if v_is_exchange and v_ret_count = 0 then raise exception 'VALIDATION_ERROR: Exchange order requires a returned item'; end if;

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
      v_item_price := greatest(0, coalesce((v_item->>'unit_price')::numeric, v_prod_rec.price));
    else
      v_item_name := btrim(coalesce(v_item->>'name', ''));
      v_item_short := btrim(coalesce(v_item->>'short', ''));
      v_item_price := greatest(0, coalesce((v_item->>'unit_price')::numeric, 0));
    end if;

    v_item_sub := case when v_kind = 'new' and not v_is_exchange then v_item_price * v_item_qty else 0 end;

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

  if p_status not in ('pending', 'confirmed', 'delivered', 'cancelled') then
    raise exception 'VALIDATION_ERROR: Invalid status';
  end if;

  v_reason := nullif(btrim(coalesce(p_cancel_reason, '')), '');
  if p_status = 'cancelled' and v_reason is null then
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
      cancel_reason = case when p_status = 'cancelled' then v_reason else null end,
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

  select * into v_cur from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'NOT_FOUND: Order not found';
  end if;

  if not public.is_owner() and v_cur.created_by is distinct from v_uid then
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

  select id, created_by, deleted_at into v_cur from public.orders where id = p_order_id for update;
  if not found or v_cur.deleted_at is not null then
    raise exception 'NOT_FOUND: Active order not found';
  end if;

  if not public.is_owner() and v_cur.created_by is distinct from v_uid then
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

create or replace function public.restore_order(p_order_id uuid)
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

  select id, created_by, deleted_at into v_cur from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'NOT_FOUND: Order not found';
  end if;

  if not public.is_owner() and v_cur.created_by is distinct from v_uid then
    raise exception 'UNAUTHORIZED: You can only restore your own orders';
  end if;

  if v_cur.deleted_at is not null and v_cur.deleted_at < now() - interval '30 days' and not public.is_owner() then
    raise exception 'EXPIRED: Only owner can restore orders deleted over 30 days ago';
  end if;

  update public.orders
  set deleted_at = null, updated_by = v_uid
  where id = p_order_id;

  insert into public.order_events (order_id, staff_id, action, detail)
  values (p_order_id, v_uid, 'restored', '{}'::jsonb);

  return public._order_with_items_json(p_order_id);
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
    count(*) filter (where status = 'cancelled')::int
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

  -- Overall sales totals: staff strictly sees ONLY their own orders; owner sees ALL orders
  select jsonb_build_object(
    'total_orders', count(*) filter (where status <> 'cancelled'),
    'pending_orders', count(*) filter (where status = 'pending'),
    'confirmed_orders', count(*) filter (where status = 'confirmed'),
    'delivered_orders', count(*) filter (where status = 'delivered'),
    'cancelled_orders', count(*) filter (where status = 'cancelled'),
    'revenue', coalesce(sum(total) filter (where status <> 'cancelled'), 0),
    'advance_collected', coalesce(sum(
      case
        when payment_status = 'paid' then total
        else least(coalesce(advance_amount, 0), total)
      end
    ) filter (where status <> 'cancelled'), 0),
    'outstanding_due', coalesce(sum(
      greatest(0, total - case
        when payment_status = 'paid' then total
        else least(coalesce(advance_amount, 0), total)
      end)
    ) filter (where status <> 'cancelled'), 0),
    'inside_count', count(*) filter (where status <> 'cancelled' and location = 'inside'),
    'outside_count', count(*) filter (where status <> 'cancelled' and location = 'outside')
  )
  into v_totals
  from public.orders o
  where o.deleted_at is null
    and (v_is_owner or o.created_by = v_uid)
    and (p_from is null or o.created_at >= p_from)
    and (p_to is null or o.created_at <= p_to);

  -- Staff-wise sales (restricted strictly to self for non-owners)
  select coalesce(jsonb_agg(row_to_json(t) order by t.revenue desc), '[]'::jsonb)
  into v_by_staff
  from (
    select
      o.created_by as staff_id,
      coalesce(s.name, 'Unassigned') as staff_name,
      count(*) filter (where o.status <> 'cancelled')::int as total_orders,
      count(*) filter (where o.status in ('confirmed', 'delivered'))::int as confirmed_orders,
      count(*) filter (where o.status = 'delivered')::int as delivered_orders,
      count(*) filter (where o.status = 'cancelled')::int as cancelled_orders,
      coalesce(sum(o.total) filter (where o.status <> 'cancelled'), 0) as revenue
    from public.orders o
    left join public.staff s on s.id = o.created_by
    where o.deleted_at is null
      and (v_is_owner or o.created_by = v_uid)
      and (p_from is null or o.created_at >= p_from)
      and (p_to is null or o.created_at <= p_to)
    group by o.created_by, s.name
  ) t;

  -- Product-wise sales with variant & size breakdown (scoped to own orders for staff)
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
        and o.status <> 'cancelled'
        and oi.kind = 'new'
        and (v_is_owner or o.created_by = v_uid)
        and (p_from is null or o.created_at >= p_from)
        and (p_to is null or o.created_at <= p_to)
      group by oi.name, coalesce(oi.variant, ''), coalesce(oi.size, '')
    ) p_base
    group by p_base.name
  ) p_agg;

  -- Source-wise orders & revenue (scoped to own orders for staff)
  select coalesce(jsonb_agg(row_to_json(src) order by src.total_orders desc), '[]'::jsonb)
  into v_by_source
  from (
    select
      o.source,
      count(*) filter (where o.status <> 'cancelled')::int as total_orders,
      count(*) filter (where o.status = 'cancelled')::int as cancelled_orders,
      coalesce(sum(o.total) filter (where o.status <> 'cancelled'), 0) as revenue
    from public.orders o
    where o.deleted_at is null
      and (v_is_owner or o.created_by = v_uid)
      and (p_from is null or o.created_at >= p_from)
      and (p_to is null or o.created_at <= p_to)
    group by o.source
  ) src;

  -- Daily series (Asia/Dhaka timezone, scoped to own orders for staff)
  select coalesce(jsonb_agg(row_to_json(d) order by d.day asc), '[]'::jsonb)
  into v_daily
  from (
    select
      (o.created_at at time zone 'Asia/Dhaka')::date as day,
      count(*) filter (where o.status <> 'cancelled')::int as total_orders,
      count(*) filter (where o.status = 'cancelled')::int as cancelled_orders,
      coalesce(sum(o.total) filter (where o.status <> 'cancelled'), 0) as revenue,
      count(*) filter (where o.status <> 'cancelled' and o.location = 'inside')::int as inside_count,
      count(*) filter (where o.status <> 'cancelled' and o.location = 'outside')::int as outside_count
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
