-- Synthetic data for local development. Apply only to a disposable/demo database.
insert into public.organizations (id,name) values
  ('10000000-0000-4000-8000-000000000001','Westbridge College')
on conflict (id) do nothing;

insert into public.departments (id,organization_id,name,code) values
  ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Computer Science','CSE'),
  ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Business Administration','BBA')
on conflict (id) do nothing;

insert into public.companies (id,organization_id,name,industry,website) values
  ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Northstar Labs','Software','https://example.com'),
  ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Meridian Financial','Finance','https://example.com')
on conflict (id) do nothing;

insert into public.jobs (id,organization_id,company_id,title,location,description,closes_at,state) values
  ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','Software Engineer I','Bengaluru','Build and test features with the graduate engineering team.',now()+interval '30 days','Open'),
  ('40000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000002','Finance Graduate','Pune','Support financial planning and reporting projects.',now()+interval '21 days','Open')
on conflict (id) do nothing;

insert into public.eligibility_rules (organization_id,job_id,min_cgpa,max_backlogs,department_id) values
  ('10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',7.5,0,'20000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000002',9,0,'20000000-0000-4000-8000-000000000002')
on conflict (job_id) do nothing;

insert into public.students (id,organization_id,department_id,name,email,cgpa,graduation_year,backlogs,skills) values
  ('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Aarav Mehta','student@avreniq.example',8.7,extract(year from now())::integer+1,0,'TypeScript, SQL'),
  ('50000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','Ishita Rao','ishita@avreniq.example',9.1,extract(year from now())::integer+1,0,'Excel, Financial Modeling')
on conflict (id) do nothing;

insert into public.applications (id,organization_id,student_id,job_id,status) values
  ('60000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000002','Under Review')
on conflict (id) do nothing;

