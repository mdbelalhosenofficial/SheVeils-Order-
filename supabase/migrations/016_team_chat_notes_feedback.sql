-- ============================================================================
-- Migration 016 (Self-Contained & Idempotent):
-- Team Messaging (Group + Direct Messages), Cross-Device Staff Notes & Feedback
-- ============================================================================

-- 1. Team Messages (Group chat + 1-to-1 Direct Messages with Realtime)
create table if not exists public.team_messages (
  id uuid primary key default gen_random_uuid(),
  channel text not null default 'group' check (channel in ('group', 'dm')),
  sender_id uuid not null references public.staff(id) on delete cascade,
  recipient_id uuid references public.staff(id) on delete cascade,
  body text not null check (char_length(btrim(body)) > 0 and char_length(body) <= 4000),
  read_by jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint team_messages_dm_recipient check (
    (channel = 'group' and recipient_id is null)
    or (channel = 'dm' and recipient_id is not null)
  )
);

create index if not exists idx_team_messages_created on public.team_messages (created_at desc);
create index if not exists idx_team_messages_sender on public.team_messages (sender_id);
create index if not exists idx_team_messages_recipient on public.team_messages (recipient_id);

alter table public.team_messages enable row level security;

drop policy if exists team_messages_select on public.team_messages;
create policy team_messages_select on public.team_messages
  for select to authenticated
  using (
    public.is_staff()
    and (
      channel = 'group'
      or sender_id = auth.uid()
      or recipient_id = auth.uid()
      or public.is_owner()
    )
  );

drop policy if exists team_messages_insert on public.team_messages;
create policy team_messages_insert on public.team_messages
  for insert to authenticated
  with check (
    public.is_staff()
    and sender_id = auth.uid()
  );

drop policy if exists team_messages_delete on public.team_messages;
create policy team_messages_delete on public.team_messages
  for delete to authenticated
  using (
    sender_id = auth.uid()
    or public.is_owner()
  );

-- 2. Personal Daily Notes (cross-device sync for pasted order forms & reminders)
create table if not exists public.staff_notes (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  title text not null default '',
  body text not null default '',
  tag text,
  pinned boolean not null default false,
  done boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_staff_notes_owner on public.staff_notes (staff_id, updated_at desc);

alter table public.staff_notes enable row level security;

drop policy if exists staff_notes_select on public.staff_notes;
create policy staff_notes_select on public.staff_notes
  for select to authenticated
  using (staff_id = auth.uid());

drop policy if exists staff_notes_insert on public.staff_notes;
create policy staff_notes_insert on public.staff_notes
  for insert to authenticated
  with check (public.is_staff() and staff_id = auth.uid());

drop policy if exists staff_notes_update on public.staff_notes;
create policy staff_notes_update on public.staff_notes
  for update to authenticated
  using (staff_id = auth.uid())
  with check (staff_id = auth.uid());

drop policy if exists staff_notes_delete on public.staff_notes;
create policy staff_notes_delete on public.staff_notes
  for delete to authenticated
  using (staff_id = auth.uid());

-- 3. App Feedback / Bug Reports / Improvement Suggestions
create table if not exists public.app_feedback (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  staff_name text not null default '',
  type text not null default 'bug' check (type in ('bug', 'improvement', 'complaint')),
  priority text not null default 'normal' check (priority in ('normal', 'urgent')),
  title text not null check (char_length(btrim(title)) > 0 and char_length(title) <= 200),
  description text not null default '' check (char_length(description) <= 4000),
  page_path text,
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved')),
  owner_reply text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_app_feedback_created on public.app_feedback (created_at desc);
create index if not exists idx_app_feedback_staff on public.app_feedback (staff_id);

alter table public.app_feedback enable row level security;

drop policy if exists app_feedback_select on public.app_feedback;
create policy app_feedback_select on public.app_feedback
  for select to authenticated
  using (public.is_owner() or staff_id = auth.uid());

drop policy if exists app_feedback_insert on public.app_feedback;
create policy app_feedback_insert on public.app_feedback
  for insert to authenticated
  with check (public.is_staff() and staff_id = auth.uid());

drop policy if exists app_feedback_owner_update on public.app_feedback;
create policy app_feedback_owner_update on public.app_feedback
  for update to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists app_feedback_delete on public.app_feedback;
create policy app_feedback_delete on public.app_feedback
  for delete to authenticated
  using (public.is_owner() or staff_id = auth.uid());

-- 4. Enable Realtime Publication for live chat & feedback notifications
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'team_messages'
  ) then
    alter publication supabase_realtime add table public.team_messages;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'app_feedback'
  ) then
    alter publication supabase_realtime add table public.app_feedback;
  end if;
end;
$$;
