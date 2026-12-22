-- Migration 019: Add `partly_delivered` to orders.status CHECK constraint & normalize helper

do $$
declare
  v_conname text;
begin
  for v_conname in
    select conname
    from pg_constraint
    where conrelid = 'public.orders'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.orders drop constraint if exists %I', v_conname);
  end loop;
end $$;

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

-- Update normalize_order_status_slug if present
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
