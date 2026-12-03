-- ============================================================================
-- SheVeils Order Management — 005 Migration: Exchange Real Pricing & Difference
--   - Preserves actual product unit_price & subtotal for both 'new' & 'return' items
--   - Computes exchange product_total = GREATEST(0, send_total - return_total)
--   - Supports optional free delivery, discount, and advance payment on exchanges
-- ============================================================================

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
  v_order_id uuid;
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

  if payload is null then
    raise exception 'INVALID_PAYLOAD: Payload is required';
  end if;

  -- Idempotency check via client_id
  if nullif(btrim(payload->>'client_id'), '') is not null then
    v_client_id := (payload->>'client_id')::uuid;
    select id into v_existing_id
    from public.orders
    where client_id = v_client_id;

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

  -- Validate items and calculate real send_total, return_total + server-side COGS
  for v_item in select * from jsonb_array_elements(v_items) loop
    v_kind := coalesce(nullif(btrim(v_item->>'kind'), ''), 'new');
    if v_kind not in ('new', 'return') then
      raise exception 'VALIDATION_ERROR: Invalid item kind';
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
      v_item_short := btrim(coalesce(v_item->>'short', ''));
      v_item_price := greatest(0, coalesce((v_item->>'unit_price')::numeric, 0));
      if v_item_name = '' then
        raise exception 'VALIDATION_ERROR: Item name is required';
      end if;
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
    raise exception 'VALIDATION_ERROR: Exchange order requires at least one returned item';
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
    v_effective_advance, v_advance_method, v_payment_status, 'pending'
  )
  returning id into v_order_id;

  -- Insert order_items with real unit_price & subtotal for both 'new' and 'return'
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

  -- Populate owner-only finance record
  insert into public.order_finance (order_id, cogs, courier_cost)
  values (v_order_id, v_cogs, v_courier_cost);

  -- Audit event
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
