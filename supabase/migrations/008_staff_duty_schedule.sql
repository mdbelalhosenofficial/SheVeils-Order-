-- ============================================================================
-- SheVeils Order Management — 008 Migration: Staff Duty Schedule & Live Indicator
--   - Adds `duty_schedule jsonb` column to `public.staff`
--   - Adds `update_staff_duty_schedule(p_staff_id, p_schedule)` RPC so any staff
--     member can update their own duty schedule, and Owner can manage any staff
--   - Enables Supabase Realtime on `public.staff` and `public.settings`
-- ============================================================================

alter table public.staff
  add column if not exists duty_schedule jsonb not null default '{}'::jsonb;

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

revoke all on function public.update_staff_duty_schedule(uuid, jsonb) from public;
grant execute on function public.update_staff_duty_schedule(uuid, jsonb) to authenticated;

alter table public.staff replica identity full;

do $$
begin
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
exception
  when undefined_object then
    null;
end;
$$;
