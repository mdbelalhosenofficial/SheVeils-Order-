-- ============================================================================
-- SheVeils — টিম মেম্বার (Belal Owner, Azmir Owner, Sajid Staff) সিঙ্ক SQL
-- ============================================================================
-- নির্দেশনা:
-- ১. নিশ্চিত করুন Supabase Dashboard -> Authentication -> Users-এ এই ৩টি ইমেইল
--    তৈরি আছে।
-- ২. নিচের SQL-টি Supabase SQL Editor-এ Run করলে ডুপ্লিকেট অ্যাকাউন্টগুলো পরিষ্কার
--    হয়ে শুধু আসল ৩টি অ্যাকাউন্ট থাকবে এবং পুরাতন অর্ডারগুলো আসল অ্যাকাউন্টে যুক্ত হবে।
-- ============================================================================

insert into public.staff (id, name, role)
select id, 'Belal', 'owner'
from auth.users
where lower(email) = 'mdbelalhosen5432@gmail.com'
on conflict (id) do update set name = excluded.name, role = excluded.role;

insert into public.staff (id, name, role)
select id, 'Azmir', 'owner'
from auth.users
where lower(email) = 'azmir@gmail.com'
on conflict (id) do update set name = excluded.name, role = excluded.role;

insert into public.staff (id, name, role)
select id, 'Sajid', 'staff'
from auth.users
where lower(email) = 'sajid@gmail.com'
on conflict (id) do update set name = excluded.name, role = excluded.role;

-- যাচাই করুন:
select s.id, u.email, s.name, s.role
from public.staff s
join auth.users u on u.id = s.id
order by s.role, s.name;
