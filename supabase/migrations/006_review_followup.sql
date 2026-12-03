-- ============================================================================
-- SheVeils Order Management — 006 Migration: Customer Review & Follow-up Radar
--   - Adds `review_requested`, `review_requested_at`, and `delivered_at` columns
--   - Automatically stamps `delivered_at` whenever status transitions to 'delivered'
--   - Adds `mark_order_review_requested(p_order_id uuid)` RPC + backfills existing rows
-- ============================================================================

alter table public.orders
  add column if not exists review_requested boolean not null default false;

alter table public.orders
  add column if not exists review_requested_at timestamptz;

alter table public.orders
  add column if not exists delivered_at timestamptz;

-- Backfill delivered_at for already-delivered orders using updated_at
update public.orders
set delivered_at = coalesce(delivered_at, updated_at)
where status = 'delivered'
  and delivered_at is null;

create index if not exists idx_orders_followup_review
  on public.orders (status, review_requested, delivered_at desc)
  where deleted_at is null;

-- Trigger to automatically maintain delivered_at whenever status changes to 'delivered'
create or replace function public.orders_sync_delivered_at()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'delivered' and (old.status is distinct from 'delivered' or new.delivered_at is null) then
    new.delivered_at := coalesce(new.delivered_at, now());
  end if;
  return new;
end;
$$;

drop trigger if exists trg_orders_delivered_at on public.orders;
create trigger trg_orders_delivered_at
  before insert or update of status on public.orders
  for each row execute function public.orders_sync_delivered_at();

-- Update JSON helper to expose review_requested, review_requested_at, delivered_at
create or replace function public._order_with_items_json(p_order_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, auth
as $$
  select jsonb_build_object(
    'id', o.id,
    'client_id', o.client_id,
    'order_no', o.order_no,
    'legacy_id', o.legacy_id,
    'source', o.source,
    'created_by', o.created_by,
    'created_by_name', coalesce(cs.name, ''),
    'updated_by', o.updated_by,
    'updated_by_name', coalesce(us.name, ''),
    'name', o.name,
    'phone', o.phone,
    'phone_norm', o.phone_norm,
    'address', o.address,
    'notes', o.notes,
    'receipt_link', o.receipt_link,
    'location', o.location,
    'is_exchange', o.is_exchange,
    'product_total', o.product_total,
    'delivery_charge', o.delivery_charge,
    'is_free_delivery', o.is_free_delivery,
    'discount', o.discount,
    'total', o.total,
    'advance_amount', o.advance_amount,
    'advance_method', o.advance_method,
    'payment_status', o.payment_status,
    'status', o.status,
    'cancel_reason', o.cancel_reason,
    'review_requested', o.review_requested,
    'review_requested_at', o.review_requested_at,
    'delivered_at', o.delivered_at,
    'created_at', o.created_at,
    'updated_at', o.updated_at,
    'deleted_at', o.deleted_at,
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', oi.id,
          'order_id', oi.order_id,
          'kind', oi.kind,
          'product_id', oi.product_id,
          'name', oi.name,
          'short', oi.short,
          'variant', oi.variant,
          'size', oi.size,
          'qty', oi.qty,
          'unit_price', oi.unit_price,
          'subtotal', oi.subtotal,
          'image_path', p.image_path
        )
        order by oi.kind, oi.id
      )
      from public.order_items oi
      left join public.products p on p.id = oi.product_id
      where oi.order_id = o.id
    ), '[]'::jsonb)
  )
  from public.orders o
  left join public.staff cs on cs.id = o.created_by
  left join public.staff us on us.id = o.updated_by
  where o.id = p_order_id;
$$;

revoke all on function public._order_with_items_json(uuid) from public;

-- RPC: mark_order_review_requested(p_order_id uuid)
create or replace function public.mark_order_review_requested(p_order_id uuid)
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

  select id, created_by, deleted_at
  into v_cur
  from public.orders
  where id = p_order_id
  for update;

  if not found or v_cur.deleted_at is not null then
    raise exception 'NOT_FOUND: Order not found';
  end if;

  if not public.is_owner() and v_cur.created_by is distinct from v_uid then
    raise exception 'UNAUTHORIZED: You can only update your own orders';
  end if;

  update public.orders
  set review_requested = true,
      review_requested_at = coalesce(review_requested_at, now()),
      updated_by = v_uid
  where id = p_order_id;

  insert into public.order_events (order_id, staff_id, action, detail)
  values (p_order_id, v_uid, 'review_requested', '{}'::jsonb);

  return public._order_with_items_json(p_order_id);
end;
$$;

revoke all on function public.mark_order_review_requested(uuid) from public;
grant execute on function public.mark_order_review_requested(uuid) to authenticated;
