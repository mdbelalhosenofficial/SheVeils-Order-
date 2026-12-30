-- ============================================================================
-- Migration 022 (Self-Contained & Idempotent):
-- Connected staff device tracking table (public.staff_devices)
-- Security:
--   - Only owners (public.is_owner()) can view all devices or remove stale rows.
--   - Staff can ONLY register/heartbeat/remove their own device row (user_id = auth.uid()).
--   - SECURITY DEFINER RPC resolves staff_name server-side from public.staff
--     so callers cannot spoof another team member's identity.
-- ============================================================================

create table if not exists public.staff_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  device_key text not null check (char_length(device_key) between 8 and 120),
  staff_name text not null default '' check (char_length(staff_name) <= 120),
  device_label text not null default 'Unknown Device' check (char_length(device_label) <= 140),
  platform text not null default 'web' check (platform in ('android', 'ios', 'web')),
  is_native boolean not null default false,
  app_version text not null default 'unknown' check (char_length(app_version) <= 40),
  last_seen_at timestamptz not null default now(),
  first_seen_at timestamptz not null default now(),
  unique (user_id, device_key)
);

create index if not exists idx_staff_devices_last_seen
  on public.staff_devices (last_seen_at desc);

create index if not exists idx_staff_devices_user
  on public.staff_devices (user_id, last_seen_at desc);

alter table public.staff_devices enable row level security;

drop policy if exists staff_devices_select on public.staff_devices;
create policy staff_devices_select on public.staff_devices
  for select to authenticated
  using (public.is_owner() or (public.is_staff() and user_id = auth.uid()));

drop policy if exists staff_devices_insert_own on public.staff_devices;
create policy staff_devices_insert_own on public.staff_devices
  for insert to authenticated
  with check (public.is_staff() and user_id = auth.uid());

drop policy if exists staff_devices_update_own on public.staff_devices;
create policy staff_devices_update_own on public.staff_devices
  for update to authenticated
  using (public.is_staff() and user_id = auth.uid())
  with check (public.is_staff() and user_id = auth.uid());

drop policy if exists staff_devices_delete_owner_or_own on public.staff_devices;
create policy staff_devices_delete_owner_or_own on public.staff_devices
  for delete to authenticated
  using (public.is_owner() or (public.is_staff() and user_id = auth.uid()));

create or replace function public.heartbeat_staff_device(
  p_device_key text,
  p_device_label text default 'Unknown Device',
  p_platform text default 'web',
  p_is_native boolean default false,
  p_app_version text default 'unknown'
)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_staff_name text := '';
  v_key text := left(btrim(coalesce(p_device_key, '')), 120);
  v_label text := left(coalesce(nullif(btrim(p_device_label), ''), 'Unknown Device'), 140);
  v_platform text := case
    when p_platform in ('android', 'ios', 'web') then p_platform
    else 'web'
  end;
  v_ver text := left(coalesce(nullif(btrim(p_app_version), ''), 'unknown'), 40);
  v_id uuid;
begin
  if v_uid is null or not public.is_staff() then
    raise exception 'FORBIDDEN: Staff authentication required';
  end if;

  if char_length(v_key) < 8 then
    raise exception 'INVALID: Device key is required';
  end if;

  select coalesce(nullif(btrim(s.name), ''), '')
    into v_staff_name
  from public.staff s
  where s.id = v_uid;

  insert into public.staff_devices (
    user_id,
    device_key,
    staff_name,
    device_label,
    platform,
    is_native,
    app_version,
    last_seen_at,
    first_seen_at
  ) values (
    v_uid,
    v_key,
    left(coalesce(v_staff_name, ''), 120),
    v_label,
    v_platform,
    coalesce(p_is_native, false),
    v_ver,
    now(),
    now()
  )
  on conflict (user_id, device_key) do update
    set staff_name = excluded.staff_name,
        device_label = excluded.device_label,
        platform = excluded.platform,
        is_native = excluded.is_native,
        app_version = excluded.app_version,
        last_seen_at = now()
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.heartbeat_staff_device(text, text, text, boolean, text) from public;
grant execute on function public.heartbeat_staff_device(text, text, text, boolean, text) to authenticated;
