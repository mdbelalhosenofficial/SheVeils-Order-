-- ============================================================================
-- Migration 020 (Self-Contained & Idempotent):
-- 1. Column-level protection for orders_update (stops direct staff mutation of totals/ownership)
-- 2. Fix dead permission branch in update_order_status RPC
-- 3. Strict DM Privacy (only sender & recipient can read 1-to-1 DMs)
-- 4. Feedback admin flag (replaces hardcoded email/display-name matching)
-- 5. Unified profit_summary RPC: collected amount for partly_delivered, proportional COGS,
--    returned courier cost included, and custom expense.entries included
-- 6. updated_at triggers on staff_notes and app_feedback
-- ============================================================================

-- 1. Column-level guard trigger on public.orders for non-owner updates
create or replace function public.protect_order_sensitive_columns()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  -- Service role / SQL editor (auth.uid() is null) or owner can update all columns
  if auth.uid() is null or public.is_owner() then
    return new;
  end if;

  -- Prevent reassigning ownership or soft-deleting via direct table UPDATE
  if new.created_by is distinct from old.created_by then
    raise exception 'FORBIDDEN: Only owner can change order creator';
  end if;

  if new.deleted_at is distinct from old.deleted_at then
    raise exception 'FORBIDDEN: Only owner can delete or restore orders';
  end if;

  -- Require explicit edit_all_orders (or own order + edit_own_orders) to change financial totals
  if (
    new.total is distinct from old.total
    or new.discount is distinct from old.discount
    or new.product_total is distinct from old.product_total
    or new.delivery_charge is distinct from old.delivery_charge
  ) then
    if not (
      public.staff_has_permission('edit_all_orders')
      or (old.created_by = auth.uid() and public.staff_has_permission('edit_own_orders'))
    ) then
      raise exception 'FORBIDDEN: Order edit permission required to modify totals';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_order_sensitive_columns on public.orders;
create trigger trg_protect_order_sensitive_columns
  before update on public.orders
  for each row
  execute function public.protect_order_sensitive_columns();

-- 2. Fix dead code & enforce clean ownership check inside update_order_status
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
  v_is_owner boolean := public.is_owner();
  v_norm_status text := public.normalize_order_status_slug(p_status);
  v_order public.orders%rowtype;
  v_prev_status text;
  v_reason text := nullif(btrim(coalesce(p_cancel_reason, '')), '');
  v_delivered_at timestamptz;
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN: Staff access required';
  end if;

  if not v_is_owner and not public.staff_has_permission('change_order_status') then
    raise exception 'FORBIDDEN: Status change permission required';
  end if;

  select * into v_order from public.orders where id = p_order_id and deleted_at is null;
  if not found then
    raise exception 'Order not found';
  end if;

  if not v_is_owner
     and v_order.created_by is distinct from v_uid
     and not public.staff_has_permission('edit_all_orders')
     and not public.staff_has_permission('view_all_orders') then
    raise exception 'FORBIDDEN: Cannot modify another staff member''s order';
  end if;

  if p_expected_updated_at is not null and v_order.updated_at is distinct from p_expected_updated_at then
    raise exception 'CONFLICT: Order was modified by another user';
  end if;

  v_prev_status := v_order.status;
  v_delivered_at := case
    when v_norm_status in ('order_delivered', 'order_completed', 'partly_delivered') and v_order.delivered_at is null then now()
    else v_order.delivered_at
  end;

  update public.orders
  set status = v_norm_status,
      cancel_reason = case
        when v_norm_status in ('order_cancelled', 'order_returned') then v_reason
        else null
      end,
      delivered_at = v_delivered_at,
      updated_by = v_uid,
      updated_at = now()
  where id = p_order_id
  returning * into v_order;

  insert into public.order_events (order_id, staff_id, action, detail)
  values (
    p_order_id,
    v_uid,
    'status_changed',
    jsonb_build_object(
      'from', v_prev_status,
      'to', v_norm_status,
      'cancel_reason', v_order.cancel_reason
    )
  );

  return to_jsonb(v_order);
end;
$$;

revoke all on function public.update_order_status(uuid, text, text, timestamptz) from public;
grant execute on function public.update_order_status(uuid, text, text, timestamptz) to authenticated;

-- 3. Strict DM Privacy: Only sender & recipient can read 1-to-1 Direct Messages
drop policy if exists team_messages_select on public.team_messages;
create policy team_messages_select on public.team_messages
  for select to authenticated
  using (
    public.is_staff()
    and (
      channel = 'group'
      or sender_id = auth.uid()
      or recipient_id = auth.uid()
    )
  );

-- 4. Replace hardcoded email/name check in is_belal() with explicit staff column flag
alter table public.staff
  add column if not exists is_feedback_admin boolean not null default false;

-- Migrate existing feedback admins safely once if none is flagged yet
do $$
begin
  if not exists (select 1 from public.staff where is_feedback_admin = true) then
    update public.staff
    set is_feedback_admin = true
    where id in (
      select id from public.staff where role = 'owner' order by created_at asc limit 1
    );
  end if;
end $$;

create or replace function public.is_feedback_admin()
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
      and s.is_feedback_admin = true
  );
$$;

revoke all on function public.is_feedback_admin() from public;
grant execute on function public.is_feedback_admin() to authenticated;

-- Keep legacy RPC name pointing to the safe flag-based check so older policies stay compatible
create or replace function public.is_belal()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select public.is_feedback_admin();
$$;

drop policy if exists app_feedback_select on public.app_feedback;
create policy app_feedback_select on public.app_feedback
  for select to authenticated
  using (public.is_feedback_admin() or staff_id = auth.uid());

drop policy if exists app_feedback_owner_update on public.app_feedback;
create policy app_feedback_owner_update on public.app_feedback
  for update to authenticated
  using (public.is_feedback_admin())
  with check (public.is_feedback_admin());

drop policy if exists app_feedback_delete on public.app_feedback;
create policy app_feedback_delete on public.app_feedback
  for delete to authenticated
  using (public.is_feedback_admin() or staff_id = auth.uid());

-- 5. Unified profit_summary RPC:
--    - `partly_delivered` counts ONLY collected amount (full total when paid, else advance_amount clamped 0..total)
--      and scales COGS proportionally to collected/total so P&L reflects actual delivered value!
--    - `order_returned` excludes revenue & COGS, STILL includes courier_cost
--    - `order_cancelled` excluded completely
--    - Includes custom expense.entries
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
  v_entries_cost numeric := 0;
  v_monthly_wages numeric := 0;
  v_operating_cost numeric := 0;
  v_revenue numeric := 0;
  v_cogs numeric := 0;
  v_courier_cost numeric := 0;
  v_total_expense numeric := 0;
  v_net_income numeric := 0;
  v_net_profit numeric := 0;
  v_wage jsonb;
  v_entry jsonb;
  v_entry_date date;
  v_cursor date;
  v_last_month date;
  v_month_start date;
  v_month_end date;
  v_cov_from date;
  v_cov_to date;
  v_cov_days int;
  v_daily jsonb;
begin
  if not public.staff_has_permission('view_profit_loss') then
    raise exception 'FORBIDDEN: Profit & Loss permission required';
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

  if (v_end_date - v_start_date) > 3660 then
    v_start_date := v_end_date - 3660;
  end if;

  v_days := greatest(1, (v_end_date - v_start_date) + 1);

  select expense into v_expense from public.owner_settings where id = 1;
  v_expense := coalesce(v_expense, '{"adDailyUsd": 10, "usdRate": 150, "wages": [], "entries": []}'::jsonb);

  v_ad_daily := greatest(0, coalesce((v_expense->>'adDailyUsd')::numeric, 0))
              * greatest(0, coalesce((v_expense->>'usdRate')::numeric, 0));
  v_ad_cost := round(v_ad_daily * v_days, 2);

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

  for v_entry in select * from jsonb_array_elements(coalesce(v_expense->'entries', '[]'::jsonb)) loop
    begin
      v_entry_date := (v_entry->>'date')::date;
    exception when others then
      v_entry_date := null;
    end;
    if v_entry_date is not null and v_entry_date >= v_start_date and v_entry_date <= v_end_date then
      v_entries_cost := v_entries_cost + greatest(0, coalesce((v_entry->>'amount')::numeric, 0));
    end if;
  end loop;
  v_entries_cost := round(v_entries_cost, 2);

  v_operating_cost := round(v_ad_cost + v_wage_cost + v_entries_cost, 2);

  select
    coalesce(sum(
      case
        when public.normalize_order_status_slug(o.status) in ('order_cancelled', 'order_returned') then 0
        when public.normalize_order_status_slug(o.status) = 'partly_delivered' then
          case
            when o.payment_status = 'paid' then greatest(0, coalesce(o.total, 0))
            else least(greatest(0, coalesce(o.total, 0)), greatest(0, coalesce(o.advance_amount, 0)))
          end
        else coalesce(o.total, 0)
      end
    ), 0),
    coalesce(sum(
      case
        when public.normalize_order_status_slug(o.status) in ('order_cancelled', 'order_returned') then 0
        when public.normalize_order_status_slug(o.status) = 'partly_delivered' then
          case
            when coalesce(o.total, 0) > 0 then
              coalesce(f.cogs, 0) * (
                case
                  when o.payment_status = 'paid' then 1
                  else least(greatest(0, coalesce(o.total, 0)), greatest(0, coalesce(o.advance_amount, 0))) / o.total
                end
              )
            else 0
          end
        else coalesce(f.cogs, 0)
      end
    ), 0),
    coalesce(sum(
      case
        when public.normalize_order_status_slug(o.status) <> 'order_cancelled' then coalesce(f.courier_cost, 0)
        else 0
      end
    ), 0)
  into v_revenue, v_cogs, v_courier_cost
  from public.orders o
  left join public.order_finance f on f.order_id = o.id
  where o.deleted_at is null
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
      round(d.revenue, 2) as revenue,
      round(d.cogs, 2) as cogs,
      round(d.courier_cost, 2) as courier_cost,
      round(
        v_ad_daily + (
          v_monthly_wages
          / extract(day from (date_trunc('month', d.day) + interval '1 month - 1 day'))::numeric
        ) + coalesce(e.day_entries, 0),
        2
      ) as operating_cost,
      round(
        d.revenue - d.cogs - d.courier_cost - round(
          v_ad_daily + (
            v_monthly_wages
            / extract(day from (date_trunc('month', d.day) + interval '1 month - 1 day'))::numeric
          ) + coalesce(e.day_entries, 0),
          2
        ),
        2
      ) as net_profit
    from (
      select
        (o.created_at at time zone 'Asia/Dhaka')::date as day,
        coalesce(sum(
          case
            when public.normalize_order_status_slug(o.status) in ('order_cancelled', 'order_returned') then 0
            when public.normalize_order_status_slug(o.status) = 'partly_delivered' then
              case
                when o.payment_status = 'paid' then greatest(0, coalesce(o.total, 0))
                else least(greatest(0, coalesce(o.total, 0)), greatest(0, coalesce(o.advance_amount, 0)))
              end
            else coalesce(o.total, 0)
          end
        ), 0) as revenue,
        coalesce(sum(
          case
            when public.normalize_order_status_slug(o.status) in ('order_cancelled', 'order_returned') then 0
            when public.normalize_order_status_slug(o.status) = 'partly_delivered' then
              case
                when coalesce(o.total, 0) > 0 then
                  coalesce(f.cogs, 0) * (
                    case
                      when o.payment_status = 'paid' then 1
                      else least(greatest(0, coalesce(o.total, 0)), greatest(0, coalesce(o.advance_amount, 0))) / o.total
                    end
                  )
                else 0
              end
            else coalesce(f.cogs, 0)
          end
        ), 0) as cogs,
        coalesce(sum(
          case
            when public.normalize_order_status_slug(o.status) <> 'order_cancelled' then coalesce(f.courier_cost, 0)
            else 0
          end
        ), 0) as courier_cost
      from public.orders o
      left join public.order_finance f on f.order_id = o.id
      where o.deleted_at is null
        and (p_from is null or o.created_at >= p_from)
        and (p_to is null or o.created_at <= p_to)
      group by (o.created_at at time zone 'Asia/Dhaka')::date
    ) d
    left join (
      select
        (entry->>'date')::date as day,
        sum(greatest(0, coalesce((entry->>'amount')::numeric, 0))) as day_entries
      from jsonb_array_elements(coalesce(v_expense->'entries', '[]'::jsonb)) as entry
      where entry->>'date' ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$'
      group by (entry->>'date')::date
    ) e on e.day = d.day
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
    'entries_cost', v_entries_cost,
    'operating_cost', v_operating_cost,
    'total_expense', v_total_expense,
    'net_income', v_net_income,
    'net_profit', v_net_profit,
    'daily_series', v_daily
  );
end;
$$;

-- 6. Auto-maintain updated_at on staff_notes and app_feedback
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'staff_notes') then
    drop trigger if exists trg_staff_notes_updated_at on public.staff_notes;
    create trigger trg_staff_notes_updated_at
      before update on public.staff_notes
      for each row execute function public.touch_updated_at();
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'app_feedback') then
    drop trigger if exists trg_app_feedback_updated_at on public.app_feedback;
    create trigger trg_app_feedback_updated_at
      before update on public.app_feedback
      for each row execute function public.touch_updated_at();
  end if;
end $$;
