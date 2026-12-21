-- ============================================================================
-- Migration 018 (Idempotent):
-- Route Complaints & Suggestions (public.app_feedback) exclusively to Belal.
-- Other staff (even co-owners) can submit and view/delete only their own rows.
-- ============================================================================

create or replace function public.is_belal()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from auth.users u
    left join public.staff s on s.id = u.id
    where u.id = auth.uid()
      and (
        lower(coalesce(u.email, '')) in (
          'mdbelalhosen5432@gmail.com',
          'mdbelalhosan5432@gmail.com'
        )
        or (
          s.role = 'owner'
          and (
            lower(btrim(coalesce(s.name, ''))) = 'belal'
            or lower(btrim(coalesce(s.name, ''))) like 'belal %'
          )
        )
      )
  );
$$;

grant execute on function public.is_belal() to authenticated;

drop policy if exists app_feedback_select on public.app_feedback;
create policy app_feedback_select on public.app_feedback
  for select to authenticated
  using (public.is_belal() or staff_id = auth.uid());

drop policy if exists app_feedback_insert on public.app_feedback;
create policy app_feedback_insert on public.app_feedback
  for insert to authenticated
  with check (public.is_staff() and staff_id = auth.uid());

drop policy if exists app_feedback_owner_update on public.app_feedback;
create policy app_feedback_owner_update on public.app_feedback
  for update to authenticated
  using (public.is_belal())
  with check (public.is_belal());

drop policy if exists app_feedback_delete on public.app_feedback;
create policy app_feedback_delete on public.app_feedback
  for delete to authenticated
  using (public.is_belal() or staff_id = auth.uid());
