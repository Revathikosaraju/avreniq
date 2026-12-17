-- Run only after creating these four exact addresses in local Supabase Auth.
begin;
insert into public.profiles (id,organization_id,role,name,email)
select u.id,'10000000-0000-4000-8000-000000000001',sample.role::public.placement_role,sample.name,u.email
from auth.users u join (values
  ('admin@avreniq.example','admin','Jordan Lee'),
  ('officer@avreniq.example','officer','Maya Patel'),
  ('recruiter@avreniq.example','recruiter','Morgan Chen'),
  ('student@avreniq.example','student','Aarav Mehta')
) as sample(email,role,name) on sample.email=u.email
on conflict (id) do nothing;

insert into public.recruiters (organization_id,profile_id,company_id)
select organization_id,id,'30000000-0000-4000-8000-000000000001' from public.profiles
where organization_id='10000000-0000-4000-8000-000000000001' and email='recruiter@avreniq.example' and role='recruiter'
on conflict (profile_id) do nothing;

update public.students s set profile_id=p.id
from public.profiles p where p.organization_id=s.organization_id and p.email=s.email and p.role='student'
  and s.id='50000000-0000-4000-8000-000000000001' and s.profile_id is null;
commit;

