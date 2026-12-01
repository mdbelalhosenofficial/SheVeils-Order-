-- ============================================================================
-- SheVeils Order Management — 002: RLS Policies, Realtime & Storage
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Security Definer Role Helpers
-- ----------------------------------------------------------------------------

create or replace function public.is_staff()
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
  );
$$;

create or replace function public.is_owner()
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
      and s.role = 'owner'
  );
$$;

revoke all on function public.is_staff() from public;
revoke all on function public.is_owner() from public;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.is_owner() to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Enable RLS on All Tables
-- ----------------------------------------------------------------------------

alter table public.staff enable row level security;
alter table public.products enable row level security;
alter table public.sizes enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_events enable row level security;
alter table public.saved_messages enable row level security;
alter table public.settings enable row level security;
alter table public.product_costs enable row level security;
alter table public.order_finance enable row level security;
alter table public.owner_settings enable row level security;

-- ----------------------------------------------------------------------------
-- 3. RLS Policies
-- ----------------------------------------------------------------------------

-- staff: all staff can read names/roles (for created_by display), only owner can mutate
drop policy if exists staff_select on public.staff;
create policy staff_select on public.staff
  for select to authenticated
  using (public.is_staff());

drop policy if exists staff_owner_insert on public.staff;
create policy staff_owner_insert on public.staff
  for insert to authenticated
  with check (public.is_owner());

drop policy if exists staff_owner_update on public.staff;
create policy staff_owner_update on public.staff
  for update to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists staff_owner_delete on public.staff;
create policy staff_owner_delete on public.staff
  for delete to authenticated
  using (public.is_owner());

-- products: staff can read, only owner can modify
drop policy if exists products_select on public.products;
create policy products_select on public.products
  for select to authenticated
  using (public.is_staff());

drop policy if exists products_owner_insert on public.products;
create policy products_owner_insert on public.products
  for insert to authenticated
  with check (public.is_owner());

drop policy if exists products_owner_update on public.products;
create policy products_owner_update on public.products
  for update to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists products_owner_delete on public.products;
create policy products_owner_delete on public.products
  for delete to authenticated
  using (public.is_owner());

-- sizes: staff can read, only owner can modify
drop policy if exists sizes_select on public.sizes;
create policy sizes_select on public.sizes
  for select to authenticated
  using (public.is_staff());

drop policy if exists sizes_owner_insert on public.sizes;
create policy sizes_owner_insert on public.sizes
  for insert to authenticated
  with check (public.is_owner());

drop policy if exists sizes_owner_update on public.sizes;
create policy sizes_owner_update on public.sizes
  for update to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists sizes_owner_delete on public.sizes;
create policy sizes_owner_delete on public.sizes
  for delete to authenticated
  using (public.is_owner());

-- settings: staff can read (company, delivery, team_sales_visible), only owner can modify
drop policy if exists settings_select on public.settings;
create policy settings_select on public.settings
  for select to authenticated
  using (public.is_staff());

drop policy if exists settings_owner_insert on public.settings;
create policy settings_owner_insert on public.settings
  for insert to authenticated
  with check (public.is_owner());

drop policy if exists settings_owner_update on public.settings;
create policy settings_owner_update on public.settings
  for update to authenticated
  using (public.is_owner())
  with check (public.is_owner());

-- saved_messages: staff & owner can read/write/delete
drop policy if exists saved_messages_select on public.saved_messages;
create policy saved_messages_select on public.saved_messages
  for select to authenticated
  using (public.is_staff());

drop policy if exists saved_messages_insert on public.saved_messages;
create policy saved_messages_insert on public.saved_messages
  for insert to authenticated
  with check (public.is_staff());

drop policy if exists saved_messages_update on public.saved_messages;
create policy saved_messages_update on public.saved_messages
  for update to authenticated
  using (public.is_staff())
  with check (public.is_staff());

drop policy if exists saved_messages_delete on public.saved_messages;
create policy saved_messages_delete on public.saved_messages
  for delete to authenticated
  using (public.is_staff());

-- orders: staff & owner can read/insert/update (soft-delete sets deleted_at); ONLY owner can hard DELETE
drop policy if exists orders_select on public.orders;
create policy orders_select on public.orders
  for select to authenticated
  using (public.is_staff());

drop policy if exists orders_insert on public.orders;
create policy orders_insert on public.orders
  for insert to authenticated
  with check (public.is_staff() and created_by = auth.uid());

drop policy if exists orders_update on public.orders;
create policy orders_update on public.orders
  for update to authenticated
  using (public.is_staff())
  with check (public.is_staff());

drop policy if exists orders_owner_hard_delete on public.orders;
create policy orders_owner_hard_delete on public.orders
  for delete to authenticated
  using (public.is_owner());

-- order_items: staff & owner can read/write
drop policy if exists order_items_select on public.order_items;
create policy order_items_select on public.order_items
  for select to authenticated
  using (public.is_staff());

drop policy if exists order_items_insert on public.order_items;
create policy order_items_insert on public.order_items
  for insert to authenticated
  with check (public.is_staff());

drop policy if exists order_items_update on public.order_items;
create policy order_items_update on public.order_items
  for update to authenticated
  using (public.is_staff())
  with check (public.is_staff());

drop policy if exists order_items_delete on public.order_items;
create policy order_items_delete on public.order_items
  for delete to authenticated
  using (public.is_staff());

-- order_events: audit log — staff can read and insert own events, nobody edits/deletes (except owner cleanup)
drop policy if exists order_events_select on public.order_events;
create policy order_events_select on public.order_events
  for select to authenticated
  using (public.is_staff());

drop policy if exists order_events_insert on public.order_events;
create policy order_events_insert on public.order_events
  for insert to authenticated
  with check (public.is_staff() and staff_id = auth.uid());

drop policy if exists order_events_owner_delete on public.order_events;
create policy order_events_owner_delete on public.order_events
  for delete to authenticated
  using (public.is_owner());

-- OWNER-ONLY TABLES (Costs, Order Finance, Operating Expenses)
drop policy if exists product_costs_owner_all on public.product_costs;
create policy product_costs_owner_all on public.product_costs
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists order_finance_owner_all on public.order_finance;
create policy order_finance_owner_all on public.order_finance
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists owner_settings_owner_all on public.owner_settings;
create policy owner_settings_owner_all on public.owner_settings
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

-- ----------------------------------------------------------------------------
-- 4. Realtime Publication
-- ----------------------------------------------------------------------------

alter table public.orders replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'orders'
  ) then
    alter publication supabase_realtime add table public.orders;
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Storage Bucket for Company Logo & 200px WebP Product Thumbnails
-- ----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'sheveils-media',
  'sheveils-media',
  true,
  2097152, -- 2 MB max
  array['image/webp', 'image/png', 'image/jpeg', 'image/jpg']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists media_public_read on storage.objects;
create policy media_public_read on storage.objects
  for select to public
  using (bucket_id = 'sheveils-media');

drop policy if exists media_owner_insert on storage.objects;
create policy media_owner_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'sheveils-media' and public.is_owner());

drop policy if exists media_owner_update on storage.objects;
create policy media_owner_update on storage.objects
  for update to authenticated
  using (bucket_id = 'sheveils-media' and public.is_owner())
  with check (bucket_id = 'sheveils-media' and public.is_owner());

drop policy if exists media_owner_delete on storage.objects;
create policy media_owner_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'sheveils-media' and public.is_owner());
