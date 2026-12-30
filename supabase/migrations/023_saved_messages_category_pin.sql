-- Optional migration: persistent category, pin flag, and realtime sync for saved_messages
-- Fully idempotent. App also works smoothly via local fallback if not run yet.

alter table public.saved_messages
  add column if not exists category text,
  add column if not exists is_pinned boolean not null default false;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'saved_messages_category_check'
      and conrelid = 'public.saved_messages'::regclass
  ) then
    alter table public.saved_messages
      add constraint saved_messages_category_check
      check (category is null or category in ('order', 'courier', 'offer', 'greeting'));
  end if;
end $$;

create index if not exists idx_saved_messages_pinned_sort
  on public.saved_messages (is_pinned desc, sort asc, created_at asc);

-- Enable realtime broadcasts for saved_messages so all staff devices stay live-synced
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'saved_messages'
    ) then
      alter publication supabase_realtime add table public.saved_messages;
    end if;
  end if;
end $$;
