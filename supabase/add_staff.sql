-- ============================================================================
-- SheVeils — আসল ৩টি অ্যাকাউন্ট রাখা ও ডুপ্লিকেট পরিষ্কারের SQL
-- ============================================================================
-- শুধু নিচের ৩টি ইমেইল থাকবে (বাকি সব পুরাতন ডুপ্লিকেট অ্যাকাউন্টের অর্ডার
-- আসল অ্যাকাউন্টে স্থানান্তর হয়ে ডিলিট হয়ে যাবে):
--   1. mdbelalhosen5432@gmail.com -> Belal (owner)
--   2. azmir@gmail.com            -> Azmir (owner)
--   3. sajid@gmail.com            -> Sajid (staff)
-- ============================================================================

do $$
declare
  v_belal_id uuid;
  v_azmir_id uuid;
  v_sajid_id uuid;
  v_dup record;
  v_target_id uuid;
begin
  select id into v_belal_id
  from auth.users
  where lower(email) = 'mdbelalhosen5432@gmail.com'
  order by created_at desc
  limit 1;

  select id into v_azmir_id
  from auth.users
  where lower(email) = 'azmir@gmail.com'
  order by created_at desc
  limit 1;

  select id into v_sajid_id
  from auth.users
  where lower(email) = 'sajid@gmail.com'
  order by created_at desc
  limit 1;

  if v_belal_id is null or v_azmir_id is null or v_sajid_id is null then
    raise exception '৩টি আসল ইমেইল (mdbelalhosen5432@gmail.com, azmir@gmail.com, sajid@gmail.com) auth.users-এ পাওয়া যায়নি';
  end if;

  insert into public.staff (id, name, role)
  values
    (v_belal_id, 'Belal', 'owner'),
    (v_azmir_id, 'Azmir', 'owner'),
    (v_sajid_id, 'Sajid', 'staff')
  on conflict (id) do update
    set name = excluded.name,
        role = excluded.role;

  for v_dup in
    select s.id, s.name, lower(coalesce(u.email, '')) as email
    from public.staff s
    left join auth.users u on u.id = s.id
    where s.id not in (v_belal_id, v_azmir_id, v_sajid_id)
  loop
    v_target_id := case
      when v_dup.email like '%azmir%' or lower(v_dup.name) like '%azmir%' then v_azmir_id
      when v_dup.email like '%sajid%' or lower(v_dup.name) like '%sajid%' then v_sajid_id
      else v_belal_id
    end;

    update public.orders set created_by = v_target_id where created_by = v_dup.id;
    update public.orders set updated_by = v_target_id where updated_by = v_dup.id;
    update public.order_events set staff_id = v_target_id where staff_id = v_dup.id;

    delete from public.staff where id = v_dup.id;

    begin
      delete from auth.users
      where id = v_dup.id
        and lower(coalesce(email, '')) not in (
          'mdbelalhosen5432@gmail.com',
          'azmir@gmail.com',
          'sajid@gmail.com'
        );
    exception when others then
      null;
    end;
  end loop;
end;
$$;

-- যাচাই করুন (এখানে এখন ঠিক ৩টি রো দেখাবে):
select s.id, u.email, s.name, s.role
from public.staff s
join auth.users u on u.id = s.id
order by s.role, s.name;
