-- Migration 019 (Safe & Idempotent): Add `partly_delivered` to orders.status CHECK constraint
-- Fixes ERROR 23514 on existing rows by normalizing legacy statuses FIRST,
-- and targets ONLY constraints on the `status` column (never `payment_status`).

-- 1. Create / update normalize_order_status_slug FIRST so existing rows can be migrated cleanly
create or replace function public.normalize_order_status_slug(raw_status text)
returns text
language sql
immutable
as $$
  select case lower(trim(coalesce(raw_status, '')))
    when 'pending' then 'order_placed'
    when 'order_placed' then 'order_placed'
    when 'order placed' then 'order_placed'
    when 'confirmed' then 'order_confirmed'
    when 'order_confirmed' then 'order_confirmed'
    when 'order confirmed' then 'order_confirmed'
    when 'shipped' then 'order_shipped'
    when 'order_shipped' then 'order_shipped'
    when 'order shipped' then 'order_shipped'
    when 'partly_delivered' then 'partly_delivered'
    when 'partly delivered' then 'partly_delivered'
    when 'partial_delivered' then 'partly_delivered'
    when 'partial delivered' then 'partly_delivered'
    when 'partially_delivered' then 'partly_delivered'
    when 'partially delivered' then 'partly_delivered'
    when 'delivered' then 'order_delivered'
    when 'order_delivered' then 'order_delivered'
    when 'order delivered' then 'order_delivered'
    when 'completed' then 'order_completed'
    when 'order_completed' then 'order_completed'
    when 'order completed' then 'order_completed'
    when 'cancelled' then 'order_cancelled'
    when 'canceled' then 'order_cancelled'
    when 'order_cancelled' then 'order_cancelled'
    when 'order cancelled' then 'order_cancelled'
    when 'returned' then 'order_returned'
    when 'order_returned' then 'order_returned'
    when 'order returned' then 'order_returned'
    when 'on_hold' then 'on_hold'
    when 'on hold' then 'on_hold'
    when 'payment_onprocess' then 'payment_onprocess'
    when 'payment onprocess' then 'payment_onprocess'
    when 'payment on process' then 'payment_onprocess'
    when 'payment_failed' then 'payment_failed'
    when 'payment failed' then 'payment_failed'
    else 'order_placed'
  end;
$$;

-- 2. Drop ONLY check constraints tied specifically to the `status` column (or named `orders_status_check`)
do $$
declare
  v_conname text;
  v_status_attnum smallint;
begin
  select attnum
    into v_status_attnum
  from pg_attribute
  where attrelid = 'public.orders'::regclass
    and attname = 'status'
    and not attisdropped;

  for v_conname in
    select conname
    from pg_constraint
    where conrelid = 'public.orders'::regclass
      and contype = 'c'
      and (
        conname = 'orders_status_check'
        or (v_status_attnum is not null and conkey = array[v_status_attnum])
      )
  loop
    execute format('alter table public.orders drop constraint if exists %I', v_conname);
  end loop;
end $$;

-- 3. Normalize any legacy/unrecognized status rows BEFORE adding the new CHECK constraint
update public.orders
set status = public.normalize_order_status_slug(status)
where status is distinct from public.normalize_order_status_slug(status);

-- 4. Also promote any fallback `partly_delivered` events (written before migration 019) directly into orders.status
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'order_events'
  ) then
    with latest_status_event as (
      select distinct on (order_id)
        order_id,
        detail->>'to' as to_status,
        coalesce((detail->>'cleared_partial')::boolean, false) as cleared_partial
      from public.order_events
      where action = 'status_changed'
        and detail ? 'to'
      order by order_id, created_at desc, id desc
    )
    update public.orders o
    set status = 'partly_delivered'
    from latest_status_event e
    where o.id = e.order_id
      and e.cleared_partial = false
      and public.normalize_order_status_slug(e.to_status) = 'partly_delivered'
      and o.status in ('order_delivered', 'order_shipped', 'order_confirmed');
  end if;
end $$;

-- 5. Now safely add the updated CHECK constraint
alter table public.orders
  add constraint orders_status_check
  check (status in (
    'order_placed',
    'order_confirmed',
    'order_shipped',
    'partly_delivered',
    'order_delivered',
    'order_completed',
    'order_cancelled',
    'order_returned',
    'on_hold',
    'payment_onprocess',
    'payment_failed'
  ));
