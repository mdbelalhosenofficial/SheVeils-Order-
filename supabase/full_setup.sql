-- ============================================================================
-- SheVeils Order Management — 001: Database Schema, Indexes & Triggers
-- Region recommendation: Singapore (ap-southeast-1) or Mumbai (ap-south-1)
-- ============================================================================

-- Extensions
create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ----------------------------------------------------------------------------
-- 1. Helper Functions (Phone Normalization & Updated Timestamp)
-- ----------------------------------------------------------------------------

create or replace function public.normalize_bd_phone(raw text)
returns text
language plpgsql
immutable
as $$
declare
  v_parts text[];
  v_part text;
  v_digits text;
begin
  if raw is null or btrim(raw) = '' then
    return '';
  end if;

  v_parts := regexp_split_to_array(raw, '[,;/\n\r|]+');
  foreach v_part in array v_parts loop
    v_digits := regexp_replace(v_part, '\D', '', 'g');
    if length(v_digits) >= 10 then
      if v_digits ~ '^8801\d{9}$' then
        return substring(v_digits from 3); -- 8801XXXXXXXXX -> 01XXXXXXXXX
      elsif v_digits ~ '^01\d{9}$' then
        return v_digits;
      elsif v_digits ~ '^1\d{9}$' then
        return '0' || v_digits;
      elsif length(v_digits) >= 11 and right(v_digits, 11) ~ '^01\d{9}$' then
        return right(v_digits, 11);
      end if;
      return v_digits;
    end if;
  end loop;

  v_digits := regexp_replace(raw, '\D', '', 'g');
  if v_digits ~ '^8801\d{9}$' then
    return substring(v_digits from 3);
  elsif v_digits ~ '^1\d{9}$' then
    return '0' || v_digits;
  end if;
  return v_digits;
end;
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  -- Do not bump updated_at when only search_text is refreshed internally
  if tg_table_name = 'orders' then
    if new.search_text is distinct from old.search_text
       and (to_jsonb(new) - 'search_text' - 'updated_at') = (to_jsonb(old) - 'search_text' - 'updated_at') then
      return new;
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. Core Tables
-- ----------------------------------------------------------------------------

create table if not exists public.staff (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  role text not null default 'staff' check (role in ('owner', 'staff')),
  duty_schedule jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  legacy_id text unique,
  name text not null,
  short text not null,
  price numeric not null default 0 check (price >= 0),
  variants text[] not null default '{}',
  sizes text[] not null default '{}',
  image_path text,
  sort int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sizes (
  name text primary key,
  sort int not null default 0
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  client_id uuid unique,
  order_no bigint generated always as identity (start with 1001),
  legacy_id bigint unique,
  source text not null default 'other'
    check (source in ('messenger', 'whatsapp', 'instagram', 'tiktok', 'facebook', 'phone', 'other')),
  created_by uuid references public.staff(id) on delete set null,
  updated_by uuid references public.staff(id) on delete set null,
  name text not null,
  phone text not null,
  phone_norm text not null default '',
  address text not null,
  notes text default '',
  receipt_link text default '',
  location text not null check (location in ('inside', 'outside')),
  is_exchange boolean not null default false,
  product_total numeric not null default 0 check (product_total >= 0),
  delivery_charge numeric not null default 0 check (delivery_charge >= 0),
  is_free_delivery boolean not null default false,
  discount numeric not null default 0 check (discount >= 0),
  total numeric not null default 0 check (total >= 0),
  advance_amount numeric not null default 0 check (advance_amount >= 0),
  advance_method text default '',
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'partial', 'paid')),
  status text not null default 'order_placed' check (status in (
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
  )),
  cancel_reason text,
  review_requested boolean not null default false,
  review_requested_at timestamptz,
  delivered_at timestamptz,
  search_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  kind text not null default 'new' check (kind in ('new', 'return')),
  product_id uuid references public.products(id) on delete set null,
  name text not null,
  short text not null default '',
  variant text not null default '',
  size text not null default '',
  qty int not null default 1 check (qty > 0),
  unit_price numeric not null default 0 check (unit_price >= 0),
  subtotal numeric not null default 0 check (subtotal >= 0)
);

create table if not exists public.order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  staff_id uuid references public.staff(id) on delete set null,
  action text not null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.saved_messages (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Readable by all staff, editable only by owner
create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  company jsonb not null default '{}',
  delivery jsonb not null default '{"inside": 80, "outside": 120}',
  team_sales_visible boolean not null default false,
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 3. Owner-Only Tables (Costs, Finance, Operating Expenses)
-- ----------------------------------------------------------------------------

create table if not exists public.product_costs (
  product_id uuid primary key references public.products(id) on delete cascade,
  cost numeric not null default 0 check (cost >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_finance (
  order_id uuid primary key references public.orders(id) on delete cascade,
  cogs numeric not null default 0 check (cogs >= 0),
  courier_cost numeric not null default 0 check (courier_cost >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.owner_settings (
  id int primary key default 1 check (id = 1),
  expense jsonb not null default '{"adDailyUsd": 10, "usdRate": 150, "wages": []}',
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 4. Indexes for High-Speed Pagination, Search & Lookup (10,000+ Orders)
-- ----------------------------------------------------------------------------

create index if not exists idx_orders_created_at_active
  on public.orders (created_at desc) where deleted_at is null;

create index if not exists idx_orders_phone
  on public.orders (phone);

create index if not exists idx_orders_phone_norm_active
  on public.orders (phone_norm, created_at desc) where deleted_at is null;

create index if not exists idx_orders_status_created_active
  on public.orders (status, created_at desc) where deleted_at is null;

create index if not exists idx_orders_created_by_active
  on public.orders (created_by, created_at desc) where deleted_at is null;

create index if not exists idx_orders_source_active
  on public.orders (source, created_at desc) where deleted_at is null;

create index if not exists idx_orders_deleted_at
  on public.orders (deleted_at desc) where deleted_at is not null;

create index if not exists idx_orders_order_no
  on public.orders (order_no desc);

create index if not exists idx_orders_followup_review
  on public.orders (status, review_requested, delivered_at desc) where deleted_at is null;

create index if not exists idx_orders_search_trgm
  on public.orders using gin (search_text gin_trgm_ops);

create index if not exists idx_order_items_order_id
  on public.order_items (order_id);

create index if not exists idx_order_items_product_id
  on public.order_items (product_id);

create index if not exists idx_order_events_order_id
  on public.order_events (order_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 5. Triggers (updated_at, phone_norm, search_text)
-- ----------------------------------------------------------------------------

drop trigger if exists trg_products_updated_at on public.products;
create trigger trg_products_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

drop trigger if exists trg_orders_updated_at on public.orders;
create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

drop trigger if exists trg_saved_messages_updated_at on public.saved_messages;
create trigger trg_saved_messages_updated_at
  before update on public.saved_messages
  for each row execute function public.set_updated_at();

drop trigger if exists trg_settings_updated_at on public.settings;
create trigger trg_settings_updated_at
  before update on public.settings
  for each row execute function public.set_updated_at();

drop trigger if exists trg_product_costs_updated_at on public.product_costs;
create trigger trg_product_costs_updated_at
  before update on public.product_costs
  for each row execute function public.set_updated_at();

drop trigger if exists trg_order_finance_updated_at on public.order_finance;
create trigger trg_order_finance_updated_at
  before update on public.order_finance
  for each row execute function public.set_updated_at();

drop trigger if exists trg_owner_settings_updated_at on public.owner_settings;
create trigger trg_owner_settings_updated_at
  before update on public.owner_settings
  for each row execute function public.set_updated_at();

create or replace function public.compose_order_search_text(
  p_order_no bigint,
  p_name text,
  p_phone text,
  p_phone_norm text,
  p_address text,
  p_order_id uuid
)
returns text
language sql
stable
as $$
  select lower(
    coalesce('#' || p_order_no::text || ' ', '') ||
    coalesce(p_order_no::text || ' ', '') ||
    coalesce(p_name, '') || ' ' ||
    coalesce(p_phone, '') || ' ' ||
    coalesce(p_phone_norm, '') || ' ' ||
    coalesce(p_address, '') || ' ' ||
    coalesce((
      select string_agg(
        coalesce(oi.name, '') || ' ' || coalesce(oi.short, '') || ' ' || coalesce(oi.variant, '') || ' ' || coalesce(oi.size, ''),
        ' '
      )
      from public.order_items oi
      where oi.order_id = p_order_id
    ), '')
  );
$$;

create or replace function public.orders_before_write()
returns trigger
language plpgsql
as $$
begin
  new.phone_norm := public.normalize_bd_phone(new.phone);
  new.search_text := public.compose_order_search_text(
    new.order_no,
    new.name,
    new.phone,
    new.phone_norm,
    new.address,
    new.id
  );
  return new;
end;
$$;

drop trigger if exists trg_orders_before_write on public.orders;
create trigger trg_orders_before_write
  before insert or update of name, phone, address, order_no on public.orders
  for each row execute function public.orders_before_write();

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

create or replace function public.order_items_sync_search_text()
returns trigger
language plpgsql
as $$
declare
  v_order_id uuid;
begin
  v_order_id := coalesce(new.order_id, old.order_id);
  update public.orders o
  set search_text = public.compose_order_search_text(
    o.order_no, o.name, o.phone, o.phone_norm, o.address, o.id
  )
  where o.id = v_order_id;
  return null;
end;
$$;

drop trigger if exists trg_order_items_sync_search on public.order_items;
create trigger trg_order_items_sync_search
  after insert or update or delete on public.order_items
  for each row execute function public.order_items_sync_search_text();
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

-- orders: owner can read/update all; staff can ONLY read/update own orders (created_by = auth.uid())
drop policy if exists orders_select on public.orders;
create policy orders_select on public.orders
  for select to authenticated
  using (public.is_owner() or (public.is_staff() and created_by = auth.uid()));

drop policy if exists orders_insert on public.orders;
create policy orders_insert on public.orders
  for insert to authenticated
  with check (public.is_staff() and created_by = auth.uid());

drop policy if exists orders_update on public.orders;
create policy orders_update on public.orders
  for update to authenticated
  using (public.is_owner() or (public.is_staff() and created_by = auth.uid()))
  with check (public.is_owner() or (public.is_staff() and created_by = auth.uid()));

drop policy if exists orders_owner_hard_delete on public.orders;
create policy orders_owner_hard_delete on public.orders
  for delete to authenticated
  using (public.is_owner());

-- order_items: scoped to accessible parent order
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

-- order_events: audit log — owner reads all; staff reads events for own orders only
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
alter table public.staff replica identity full;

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

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'staff'
  ) then
    alter publication supabase_realtime add table public.staff;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'settings'
  ) then
    alter publication supabase_realtime add table public.settings;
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
-- ============================================================================
-- SheVeils Order Management — 003: Transactional & Analytics RPC Functions
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Internal helper: fetch order + items + staff names (NO cost/finance exposed)
-- ----------------------------------------------------------------------------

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

-- ----------------------------------------------------------------------------
-- 1. RPC: create_order(payload jsonb)
--    - Transactional insert into orders, order_items, order_finance, order_events
--    - Idempotent via client_id
--    - Validates BD phone, location, variants, and exchange items
--    - Computes COGS & courier_cost internally (staff never sees cost data)
-- ----------------------------------------------------------------------------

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
    v_effective_advance, v_advance_method, v_payment_status, 'order_placed'
  )
  returning id into v_order_id;

  -- Insert order_items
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

-- ----------------------------------------------------------------------------
-- 2. RPC: update_order(p_order_id uuid, p_expected_updated_at timestamptz, payload jsonb)
--    - Checks updated_at concurrency conflict
--    - Replaces items, updates totals, recalculates order_finance, logs event
-- ----------------------------------------------------------------------------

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

-- ----------------------------------------------------------------------------
-- 3. RPCs: Status, Payment, Soft Delete & Restore
-- ----------------------------------------------------------------------------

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

-- ----------------------------------------------------------------------------
-- 4. RPC: customer_lookup(p_phone text)
--    - Auto-fill latest name/address/notes
--    - Total orders & cancelled orders count
--    - Recent orders in last 7 days (for duplicate warning with staff name & time)
-- ----------------------------------------------------------------------------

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
    count(*) filter (
      where public.normalize_order_status_slug(status) in ('order_cancelled', 'order_returned')
    )::int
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

-- ----------------------------------------------------------------------------
-- 5. RPC: sales_summary(p_from timestamptz, p_to timestamptz)
--    - Staff & Owner accessible (ZERO cost/profit/expense data)
--    - Strictly limits non-owners (`staff`) to ONLY their own orders (`created_by = auth.uid()`)
-- ----------------------------------------------------------------------------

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

  -- Overall sales totals (staff sees own orders only; owner sees all)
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
      and (v_is_owner or o.created_by = v_uid)
      and (p_from is null or o.created_at >= p_from)
      and (p_to is null or o.created_at <= p_to)
  ) norm;

  -- Staff-wise sales (restricted strictly to self for non-owners)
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
      and (v_is_owner or o.created_by = v_uid)
      and (p_from is null or o.created_at >= p_from)
      and (p_to is null or o.created_at <= p_to)
    group by o.created_by, s.name
  ) t;

  -- Product-wise sales with variant & size breakdown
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
        and (v_is_owner or o.created_by = v_uid)
        and (p_from is null or o.created_at >= p_from)
        and (p_to is null or o.created_at <= p_to)
      group by oi.name, coalesce(oi.variant, ''), coalesce(oi.size, '')
    ) p_base
    group by p_base.name
  ) p_agg;

  -- Source-wise orders & revenue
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
      and (v_is_owner or o.created_by = v_uid)
      and (p_from is null or o.created_at >= p_from)
      and (p_to is null or o.created_at <= p_to)
    group by o.source
  ) src;

  -- Daily series (Asia/Dhaka timezone)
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

-- ----------------------------------------------------------------------------
-- 6. RPC: profit_summary(p_from timestamptz, p_to timestamptz)
--    - STRICTLY OWNER ONLY (enforced inside security definer RPC)
--    - Computes revenue, COGS, courier_cost, ad_cost, prorated wages, net_profit
-- ----------------------------------------------------------------------------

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

  -- Prorated monthly wages across exact calendar months in [v_start_date, v_end_date]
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

create or replace function public.update_staff_duty_schedule(
  p_staff_id uuid default null,
  p_schedule jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_target_id uuid;
  v_clean jsonb;
  v_row record;
begin
  if not public.is_staff() then
    raise exception 'UNAUTHORIZED: Staff access required';
  end if;

  v_target_id := coalesce(p_staff_id, v_uid);

  if v_target_id is distinct from v_uid and not public.is_owner() then
    raise exception 'UNAUTHORIZED: Only owner can update another team member duty schedule';
  end if;

  if p_schedule is null or jsonb_typeof(p_schedule) <> 'object' then
    v_clean := '{}'::jsonb;
  else
    v_clean := p_schedule;
  end if;

  update public.staff
  set duty_schedule = v_clean
  where id = v_target_id
  returning id, name, role, duty_schedule, created_at
  into v_row;

  if not found then
    raise exception 'NOT_FOUND: Staff member not found';
  end if;

  return to_jsonb(v_row);
end;
$$;

create or replace function public.get_team_members_with_email()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not public.is_owner() then
    raise exception 'FORBIDDEN: Owner access only';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'name', s.name,
        'role', s.role,
        'email', coalesce(u.email, ''),
        'duty_schedule', coalesce(s.duty_schedule, '{}'::jsonb),
        'created_at', s.created_at
      )
      order by s.role asc, s.name asc, s.created_at asc
    )
    from public.staff s
    left join auth.users u on u.id = s.id
  ), '[]'::jsonb);
end;
$$;

create or replace function public.merge_and_remove_staff(
  p_remove_id uuid,
  p_keep_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_remove_row record;
  v_keep_row record;
begin
  if not public.is_owner() then
    raise exception 'FORBIDDEN: Owner access only';
  end if;

  if p_remove_id is null then
    raise exception 'VALIDATION_ERROR: Target staff ID is required';
  end if;

  if p_remove_id = v_uid then
    raise exception 'VALIDATION_ERROR: You cannot remove your own active account';
  end if;

  select * into v_remove_row from public.staff where id = p_remove_id;
  if not found then
    raise exception 'NOT_FOUND: Staff member not found';
  end if;

  if p_keep_id is not null then
    if p_keep_id = p_remove_id then
      raise exception 'VALIDATION_ERROR: Target keep ID must be different from removed ID';
    end if;

    select * into v_keep_row from public.staff where id = p_keep_id;
    if not found then
      raise exception 'NOT_FOUND: Target account to keep was not found';
    end if;

    update public.orders
    set created_by = p_keep_id
    where created_by = p_remove_id;

    update public.orders
    set updated_by = p_keep_id
    where updated_by = p_remove_id;

    update public.order_events
    set staff_id = p_keep_id
    where staff_id = p_remove_id;

    if coalesce(v_keep_row.duty_schedule, '{}'::jsonb) = '{}'::jsonb
       and coalesce(v_remove_row.duty_schedule, '{}'::jsonb) <> '{}'::jsonb then
      update public.staff
      set duty_schedule = v_remove_row.duty_schedule
      where id = p_keep_id;
    end if;
  end if;

  update public.settings
  set company = jsonb_set(
    company,
    '{duty_schedules}',
    coalesce(company->'duty_schedules', '{}'::jsonb) - p_remove_id::text
  )
  where id = 1
    and company ? 'duty_schedules';

  delete from public.staff where id = p_remove_id;

  return jsonb_build_object(
    'removed_id', p_remove_id,
    'kept_id', p_keep_id
  );
end;
$$;

-- Grant RPC execution to authenticated users (internal checks enforce staff/owner roles)
revoke all on function public.create_order(jsonb) from public;
revoke all on function public.update_order(uuid, timestamptz, jsonb) from public;
revoke all on function public.update_order_status(uuid, text, text, timestamptz) from public;
revoke all on function public.update_order_payment(uuid, numeric, text, text) from public;
revoke all on function public.soft_delete_order(uuid) from public;
revoke all on function public.restore_order(uuid) from public;
revoke all on function public.mark_order_review_requested(uuid) from public;
revoke all on function public.update_staff_duty_schedule(uuid, jsonb) from public;
revoke all on function public.get_team_members_with_email() from public;
revoke all on function public.merge_and_remove_staff(uuid, uuid) from public;
revoke all on function public.customer_lookup(text) from public;
revoke all on function public.sales_summary(timestamptz, timestamptz) from public;
revoke all on function public.profit_summary(timestamptz, timestamptz) from public;

grant execute on function public.create_order(jsonb) to authenticated;
grant execute on function public.update_order(uuid, timestamptz, jsonb) to authenticated;
grant execute on function public.update_order_status(uuid, text, text, timestamptz) to authenticated;
grant execute on function public.update_order_payment(uuid, numeric, text, text) to authenticated;
grant execute on function public.soft_delete_order(uuid) to authenticated;
grant execute on function public.restore_order(uuid) to authenticated;
grant execute on function public.mark_order_review_requested(uuid) to authenticated;
grant execute on function public.update_staff_duty_schedule(uuid, jsonb) to authenticated;
grant execute on function public.get_team_members_with_email() to authenticated;
grant execute on function public.merge_and_remove_staff(uuid, uuid) to authenticated;
grant execute on function public.customer_lookup(text) to authenticated;
grant execute on function public.sales_summary(timestamptz, timestamptz) to authenticated;
grant execute on function public.profit_summary(timestamptz, timestamptz) to authenticated;
-- ============================================================================
-- SheVeils Order Management — 004: Default Seed Data
-- ============================================================================

-- Default products from legacy app
insert into public.products (legacy_id, name, short, price, variants, sort, active)
values
  ('p1', 'Premium Saudi Niqab', 'PSN', 250, '{}', 1, true),
  ('p2', 'Premium Saudi Niqab with Pendant', 'PSNP', 300, array['Pookie', 'Moon', 'Talwar', 'Only Corner'], 2, true)
on conflict (legacy_id) do nothing;

-- Owner-only product costs
insert into public.product_costs (product_id, cost)
select p.id, case p.legacy_id when 'p1' then 180 when 'p2' then 220 else 0 end
from public.products p
where p.legacy_id in ('p1', 'p2')
on conflict (product_id) do nothing;

-- Default sizes
insert into public.sizes (name, sort)
values
  ('5', 1),
  ('6', 2),
  ('7', 3),
  ('8', 4),
  ('10', 5),
  ('12', 6)
on conflict (name) do nothing;

-- Public/staff-readable settings (singleton id = 1)
insert into public.settings (id, company, delivery, team_sales_visible)
values (
  1,
  '{"name": "SheVeils", "address": "Dhaka, Bangladesh", "phone": "+880 1XXX-XXXXXX", "logo_path": ""}'::jsonb,
  '{"inside": 80, "outside": 120}'::jsonb,
  false
)
on conflict (id) do nothing;

-- Owner-only operating expense settings (singleton id = 1)
insert into public.owner_settings (id, expense)
values (
  1,
  '{"adDailyUsd": 10, "usdRate": 150, "wages": []}'::jsonb
)
on conflict (id) do nothing;

-- Default saved messages (idempotent check by title)
insert into public.saved_messages (title, body, sort)
select 'Order Confirmed', 'অর্ডারটি কনফার্ম করা হয়েছে। আগামী ২-৩ দিনের মধ্যে ডেলিভারি পাবেন।', 1
where not exists (
  select 1 from public.saved_messages where title = 'Order Confirmed'
);
