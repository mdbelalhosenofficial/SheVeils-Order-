-- ============================================================================
-- SheVeils — 3 জন টিম মেম্বার (1 Owner + 2 Staff) যোগ করার SQL
-- ============================================================================
-- নির্দেশনা:
-- ১. প্রথমে Supabase Dashboard -> Authentication -> Users -> "Add user" থেকে
--    ৩ জনের Email ও Password দিয়ে অ্যাকাউন্ট বানান (Auto Confirm User চালু রাখুন)।
-- ২. নিচের ইমেইল ও নামগুলো আপনার আসল ৩ জন টিম মেম্বারের ইমেইল/নাম দিয়ে বদলে
--    Supabase SQL Editor-এ Run করুন।
-- ============================================================================

insert into public.staff (id, name, role)
select id, 'Owner Name', 'owner'
from auth.users
where email = 'owner@sheveils.com'
on conflict (id) do update set name = excluded.name, role = excluded.role;

insert into public.staff (id, name, role)
select id, 'Staff 1', 'staff'
from auth.users
where email = 'staff1@sheveils.com'
on conflict (id) do update set name = excluded.name, role = excluded.role;

insert into public.staff (id, name, role)
select id, 'Staff 2', 'staff'
from auth.users
where email = 'staff2@sheveils.com'
on conflict (id) do update set name = excluded.name, role = excluded.role;

-- যাচাই করুন:
select s.id, u.email, s.name, s.role
from public.staff s
join auth.users u on u.id = s.id
order by s.role, s.name;
