begin;

create schema avreniq_private;

revoke all on schema avreniq_private from public;

grant usage on schema avreniq_private to authenticated;

create type public.placement_role as enum ('admin','officer','recruiter','student');

create type public.application_stage as enum (
  'Applied','Under Review','Shortlisted','Interview Scheduled',
  'Selected','Rejected','Offer Accepted','Offer Declined'
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 160),
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id),
  role public.placement_role not null,
  name text not null check (length(btrim(name)) between 1 and 160),
  email text not null check (length(email) <= 250 and position('@' in email) > 1),
  email_updates boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id,organization_id)
);

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 1 and 160),
  code text not null check (length(btrim(code)) between 1 and 32),
  unique (organization_id,code), unique (id,organization_id)
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  profile_id uuid unique,
  department_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 160),
  email text not null check (length(email) <= 250 and position('@' in email) > 1),
  cgpa numeric(4,2) not null check (cgpa between 0 and 10),
  graduation_year integer not null check (graduation_year between 2000 and 2100),
  backlogs integer not null default 0 check (backlogs between 0 and 50),
  skills text not null default '' check (length(skills) <= 250),
  resume_path text check (resume_path is null or (profile_id is not null and resume_path = profile_id::text || '/resume.pdf')),
  created_at timestamptz not null default now(),
  foreign key (department_id,organization_id) references public.departments(id,organization_id),
  foreign key (profile_id,organization_id) references public.profiles(id,organization_id) on delete set null (profile_id),
  unique (id,organization_id)
);

create unique index students_org_email on public.students (organization_id,lower(email));

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 1 and 160),
  industry text not null check (length(btrim(industry)) between 1 and 160),
  website text check (length(website) <= 250 and website ~* '^https?://[^[:space:]]+$'),
  unique (organization_id,name), unique (id,organization_id)
);

create table public.recruiters (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  profile_id uuid unique not null,
  company_id uuid not null,
  foreign key (profile_id,organization_id) references public.profiles(id,organization_id) on delete cascade,
  foreign key (company_id,organization_id) references public.companies(id,organization_id),
  unique (id,organization_id)
);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  company_id uuid not null,
  title text not null check (length(btrim(title)) between 1 and 160),
  location text not null check (length(btrim(location)) between 1 and 160),
  description text not null check (length(btrim(description)) between 1 and 4000),
  closes_at timestamptz not null,
  state text not null check (state in ('Draft','Open','Closed')),
  created_at timestamptz not null default now(),
  foreign key (company_id,organization_id) references public.companies(id,organization_id),
  unique (id,organization_id)
);

create table public.eligibility_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  job_id uuid unique not null,
  min_cgpa numeric(4,2) not null default 0 check (min_cgpa between 0 and 10),
  max_backlogs integer not null default 0 check (max_backlogs between 0 and 50),
  graduation_year integer check (graduation_year between 2000 and 2100),
  department_id uuid,
  foreign key (job_id,organization_id) references public.jobs(id,organization_id) on delete cascade,
  foreign key (department_id,organization_id) references public.departments(id,organization_id)
);

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  student_id uuid not null,
  job_id uuid not null,
  status public.application_stage not null default 'Applied',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (student_id,organization_id) references public.students(id,organization_id),
  foreign key (job_id,organization_id) references public.jobs(id,organization_id),
  unique (student_id,job_id), unique (id,organization_id)
);

create table public.interviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  application_id uuid unique not null,
  scheduled_at timestamptz not null,
  mode text not null check (mode in ('Online','On campus','On site')),
  venue text not null check (length(btrim(venue)) between 1 and 250),
  created_at timestamptz not null default now(),
  foreign key (application_id,organization_id) references public.applications(id,organization_id)
);

create table public.offers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  application_id uuid unique not null,
  package text not null check (length(btrim(package)) between 1 and 250),
  respond_by timestamptz not null,
  notes text not null default '' check (length(notes)<=4000),
  status text not null default 'Pending' check (status in ('Pending','Accepted','Declined')),
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'Pending') = (responded_at is null)),
  foreign key (application_id,organization_id) references public.applications(id,organization_id)
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  recipient_id uuid not null,
  message text not null check (length(message) between 1 and 500),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  foreign key (recipient_id,organization_id) references public.profiles(id,organization_id) on delete cascade
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  actor_id uuid references auth.users(id) on delete set null,
  table_name text not null,
  entity_id uuid not null,
  operation text not null check (operation in ('INSERT','UPDATE','DELETE')),
  created_at timestamptz not null default now()
);

create index profiles_organization on public.profiles(organization_id);

create index students_department on public.students(organization_id,department_id);

create index jobs_company on public.jobs(organization_id,company_id);

create index applications_job on public.applications(job_id,created_at desc);

create index applications_organization on public.applications(organization_id,created_at desc);

create index interviews_organization on public.interviews(organization_id,scheduled_at);

create index offers_organization on public.offers(organization_id,status);

create index notifications_recipient on public.notifications(recipient_id,created_at desc);

create index audit_organization on public.audit_logs(organization_id,created_at desc);

create function avreniq_private.org() returns uuid
language sql stable security definer set search_path='' as $$
  select organization_id from public.profiles where id=(select auth.uid())
$$;

create function avreniq_private.role() returns public.placement_role
language sql stable security definer set search_path='' as $$
  select role from public.profiles where id=(select auth.uid())
$$;

create function avreniq_private.employer() returns uuid
language sql stable security definer set search_path='' as $$
  select company_id from public.recruiters where profile_id=(select auth.uid())
$$;

create function avreniq_private.owns_student(student uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (select 1 from public.students where id=student and profile_id=(select auth.uid()))
$$;

create function avreniq_private.has_applied(job uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.applications a join public.students s on s.id=a.student_id
    where a.job_id=job and s.profile_id=(select auth.uid())
  )
$$;

create function avreniq_private.employs_job(job uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (select 1 from public.jobs where id=job and company_id=(select avreniq_private.employer()))
$$;

create function avreniq_private.employs_student(student uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.applications a join public.jobs j on a.job_id=j.id
    where a.student_id=student and j.company_id=(select avreniq_private.employer())
  )
$$;

create function avreniq_private.application_visible(application uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.applications a where a.id=application and a.organization_id=(select avreniq_private.org())
      and case (select avreniq_private.role())
        when 'student' then avreniq_private.owns_student(a.student_id)
        when 'recruiter' then avreniq_private.employs_job(a.job_id)
        else (select avreniq_private.role()) in ('admin','officer')
      end
  )
$$;

do $$
declare entry text;
begin
  foreach entry in array array['organizations','profiles','departments','students','companies','recruiters','jobs',
    'eligibility_rules','applications','interviews','offers','notifications','audit_logs'] loop
    execute format('alter table public.%I enable row level security',entry);
    execute format('revoke all on public.%I from public, anon, authenticated',entry);
    execute format('grant select on public.%I to authenticated',entry);
    execute format('grant all on public.%I to service_role',entry);
  end loop;
end $$;

revoke all on all functions in schema avreniq_private from public, anon, authenticated;

grant execute on all functions in schema avreniq_private to authenticated;

create policy organization_read on public.organizations for select to authenticated using (id=(select avreniq_private.org()));

create policy profile_read on public.profiles for select to authenticated using (id=(select auth.uid()));

create policy department_read on public.departments for select to authenticated using (organization_id=(select avreniq_private.org()));

create policy company_read on public.companies for select to authenticated using (organization_id=(select avreniq_private.org()));

create policy recruiter_read on public.recruiters for select to authenticated using (organization_id=(select avreniq_private.org()) and profile_id=(select auth.uid()));

create policy student_read on public.students for select to authenticated using (
  organization_id=(select avreniq_private.org()) and (
    (select avreniq_private.role()) in ('admin','officer') or profile_id=(select auth.uid())
    or ((select avreniq_private.role())='recruiter' and avreniq_private.employs_student(id))
  )
);

create policy job_read on public.jobs for select to authenticated using (
  organization_id=(select avreniq_private.org()) and (
    (select avreniq_private.role()) in ('admin','officer')
    or ((select avreniq_private.role())='recruiter' and company_id=(select avreniq_private.employer()))
    or ((select avreniq_private.role())='student' and (state='Open' or avreniq_private.has_applied(id)))
  )
);

create policy eligibility_read on public.eligibility_rules for select to authenticated using (
  organization_id=(select avreniq_private.org()) and exists (select 1 from public.jobs j where j.id=job_id)
);

create policy application_read on public.applications for select to authenticated using (
  organization_id=(select avreniq_private.org()) and (
    (select avreniq_private.role()) in ('admin','officer')
    or ((select avreniq_private.role())='student' and avreniq_private.owns_student(student_id))
    or ((select avreniq_private.role())='recruiter' and avreniq_private.employs_job(job_id))
  )
);

create policy interview_read on public.interviews for select to authenticated using (avreniq_private.application_visible(application_id));

create policy offer_read on public.offers for select to authenticated using (avreniq_private.application_visible(application_id));

create policy notification_read on public.notifications for select to authenticated using (recipient_id=(select auth.uid()));

create policy audit_read on public.audit_logs for select to authenticated using (organization_id=(select avreniq_private.org()) and (select avreniq_private.role())='admin');

commit;
