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
