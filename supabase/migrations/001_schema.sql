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
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  legacy_id text unique,
  name text not null,
  short text not null,
  price numeric not null default 0 check (price >= 0),
  variants text[] not null default '{}',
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
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'delivered', 'cancelled')),
  cancel_reason text,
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
