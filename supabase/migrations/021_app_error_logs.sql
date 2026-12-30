-- ============================================================================
-- Migration 021 (Self-Contained & Idempotent):
-- Remote crash & runtime error logging table (public.app_error_logs)
-- Security:
--   - Staff can ONLY insert their own sanitized error reports.
--   - Only owners (public.is_owner()) can read, update, or delete logs.
--   - Strict CHECK constraints cap payload size to prevent storage abuse.
--   - Parameterized SECURITY DEFINER RPC deduplicates repeated errors from the
--     same user within 5 minutes by incrementing occurrence_count.
-- ============================================================================

create table if not exists public.app_error_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  staff_name text not null default '' check (char_length(staff_name) <= 120),
  source text not null default 'runtime' check (source in ('boundary', 'runtime', 'rejection', 'manual')),
  fingerprint text not null check (char_length(fingerprint) between 1 and 240),
  message text not null check (char_length(message) between 1 and 1200),
  stack text check (stack is null or char_length(stack) <= 2400),
  route text not null default '/' check (char_length(route) <= 240),
  app_version text not null default 'unknown' check (char_length(app_version) <= 40),
  user_agent text not null default '' check (char_length(user_agent) <= 240),
  online boolean not null default true,
  occurrence_count integer not null default 1 check (occurrence_count >= 1),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_app_error_logs_last_seen
  on public.app_error_logs (last_seen_at desc);

create index if not exists idx_app_error_logs_user_fp
  on public.app_error_logs (user_id, fingerprint, last_seen_at desc);

alter table public.app_error_logs enable row level security;

drop policy if exists app_error_logs_select_owner on public.app_error_logs;
create policy app_error_logs_select_owner on public.app_error_logs
  for select to authenticated
  using (public.is_owner());

drop policy if exists app_error_logs_insert_staff on public.app_error_logs;
create policy app_error_logs_insert_staff on public.app_error_logs
  for insert to authenticated
  with check (public.is_staff() and user_id = auth.uid());

drop policy if exists app_error_logs_update_owner on public.app_error_logs;
create policy app_error_logs_update_owner on public.app_error_logs
  for update to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists app_error_logs_delete_owner on public.app_error_logs;
create policy app_error_logs_delete_owner on public.app_error_logs
  for delete to authenticated
  using (public.is_owner());

-- Atomic deduplicating RPC for reporting an app error safely from any staff device.
create or replace function public.report_app_error(
  p_source text,
  p_fingerprint text,
  p_message text,
  p_stack text default null,
  p_route text default '/',
  p_app_version text default 'unknown',
  p_user_agent text default '',
  p_online boolean default true,
  p_count integer default 1
)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_staff_name text := '';
  v_source text := case
    when p_source in ('boundary', 'runtime', 'rejection', 'manual') then p_source
    else 'runtime'
  end;
  v_fp text := left(btrim(coalesce(p_fingerprint, '')), 240);
  v_msg text := left(btrim(coalesce(p_message, '')), 1200);
  v_stack text := case
    when p_stack is null or btrim(p_stack) = '' then null
    else left(p_stack, 2400)
  end;
  v_route text := left(coalesce(nullif(btrim(p_route), ''), '/'), 240);
  v_ver text := left(coalesce(nullif(btrim(p_app_version), ''), 'unknown'), 40);
  v_ua text := left(coalesce(p_user_agent, ''), 240);
  v_inc integer := greatest(1, least(coalesce(p_count, 1), 100));
  v_existing_id uuid;
begin
  if v_uid is null or not public.is_staff() then
    raise exception 'FORBIDDEN: Staff authentication required';
  end if;

  if v_msg = '' then
    raise exception 'INVALID: Error message is required';
  end if;

  if v_fp = '' then
    v_fp := left(v_source || '|' || v_route || '|' || left(v_msg, 140), 240);
  end if;

  select coalesce(nullif(btrim(s.name), ''), '')
    into v_staff_name
  from public.staff s
  where s.id = v_uid;

  -- Merge duplicate reports from the same user within 5 minutes
  select l.id
    into v_existing_id
  from public.app_error_logs l
  where l.user_id = v_uid
    and l.fingerprint = v_fp
    and l.last_seen_at >= now() - interval '5 minutes'
  order by l.last_seen_at desc
  limit 1;

  if v_existing_id is not null then
    update public.app_error_logs
       set occurrence_count = least(occurrence_count + v_inc, 10000),
           last_seen_at = now(),
           online = coalesce(p_online, true),
           app_version = v_ver
     where id = v_existing_id;
    return v_existing_id;
  end if;

  insert into public.app_error_logs (
    user_id,
    staff_name,
    source,
    fingerprint,
    message,
    stack,
    route,
    app_version,
    user_agent,
    online,
    occurrence_count,
    first_seen_at,
    last_seen_at
  ) values (
    v_uid,
    left(coalesce(v_staff_name, ''), 120),
    v_source,
    v_fp,
    v_msg,
    v_stack,
    v_route,
    v_ver,
    v_ua,
    coalesce(p_online, true),
    v_inc,
    now(),
    now()
  )
  returning id into v_existing_id;

  return v_existing_id;
end;
$$;

revoke all on function public.report_app_error(text, text, text, text, text, text, text, boolean, integer) from public;
grant execute on function public.report_app_error(text, text, text, text, text, text, text, boolean, integer) to authenticated;
