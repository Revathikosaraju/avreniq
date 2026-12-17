begin;

alter table public.organizations add column synthetic_dataset text
  check (synthetic_dataset in ('avreniq-medium-v1','avreniq-large-v1'));

comment on column public.organizations.synthetic_dataset is 'Identifies a dedicated fictional dataset. Never use for real memberships.';

alter table public.jobs add column employment_type text
  check (employment_type in ('Full-time','Part-time','Internship','Contract')),
  add column work_mode text check (work_mode in ('On-site','Hybrid','Remote')),
  add column compensation_inr integer check (compensation_inr > 0);

alter table public.jobs alter column employment_type set default 'Full-time';

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  department_id uuid not null,
  qualification text not null,
  name text not null,
  foreign key (department_id,organization_id) references public.departments(id,organization_id),
  unique (id,organization_id), unique (id,organization_id,department_id), unique (organization_id,department_id,name)
);

create table public.academic_batches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  course_id uuid not null,
  intake_year integer not null check (intake_year between 1980 and 2100),
  graduation_year integer not null check (graduation_year between intake_year and intake_year+8),
  foreign key (course_id,organization_id) references public.courses(id,organization_id),
  unique (id,organization_id,course_id), unique (organization_id,course_id,intake_year)
);

alter table public.students add column enrollment_number text,
  add column course_id uuid, add column batch_id uuid,
  add constraint student_course_fk foreign key (course_id,organization_id,department_id) references public.courses(id,organization_id,department_id),
  add constraint student_batch_fk foreign key (batch_id,organization_id,course_id) references public.academic_batches(id,organization_id,course_id),
  add constraint student_batch_course check (batch_id is null or course_id is not null);

create unique index students_enrollment_unique on public.students (organization_id,lower(enrollment_number)) where enrollment_number is not null;

create table public.placement_drives (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  job_id uuid not null,
  name text not null,
  mode text not null check (mode in ('Campus','Off campus','Virtual','Walk-in')),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  foreign key (job_id,organization_id) references public.jobs(id,organization_id)
);

create table public.assessments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  application_id uuid not null,
  kind text not null check (kind in ('Aptitude','Technical','Group discussion','Case study')),
  scheduled_at timestamptz not null,
  score integer check (score between 0 and 100),
  foreign key (application_id,organization_id) references public.applications(id,organization_id),
  unique (application_id,kind)
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  registration_deadline timestamptz not null check (registration_deadline < starts_at),
  venue text not null,
  capacity integer not null check (capacity > 0),
  unique (id,organization_id)
);

create table public.training_programs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  event_id uuid not null unique,
  topic text not null,
  duration_hours integer not null check (duration_hours > 0),
  foreign key (event_id,organization_id) references public.events(id,organization_id)
);

create table public.event_registrations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  event_id uuid not null,
  student_id uuid not null,
  registered_at timestamptz not null,
  attended boolean not null default false,
  foreign key (event_id,organization_id) references public.events(id,organization_id),
  foreign key (student_id,organization_id) references public.students(id,organization_id),
  unique (event_id,student_id)
);

create function avreniq_private.check_event_registration() returns trigger
language plpgsql set search_path='' as $$
declare event public.events%rowtype;
begin
  select * into event from public.events
    where (id,organization_id)=(new.event_id,new.organization_id) for update;
  if not found or new.registered_at > event.registration_deadline then
    raise exception using errcode='23514', message='Event registration is closed or unavailable.';
  end if;
  if (select count(*) from public.event_registrations where event_id=new.event_id and id<>new.id) >= event.capacity then
    raise exception using errcode='23514', message='Event registration is at capacity.';
  end if;
  return new;
end $$;

revoke all on function avreniq_private.check_event_registration() from public, anon, authenticated;

create trigger check_event_registration before insert or update of event_id, organization_id, registered_at
  on public.event_registrations for each row execute function avreniq_private.check_event_registration();

do $$
declare entry text;
begin
  foreach entry in array array['courses','academic_batches','placement_drives','assessments','events','training_programs','event_registrations'] loop
    execute format('alter table public.%I enable row level security',entry);
    execute format('revoke all on public.%I from public, anon, authenticated',entry);
    execute format('grant select on public.%I to authenticated',entry);
  end loop;
end $$;

create policy course_read on public.courses for select to authenticated using (organization_id=(select avreniq_private.org()));

create policy batch_read on public.academic_batches for select to authenticated using (organization_id=(select avreniq_private.org()));

create policy drive_read on public.placement_drives for select to authenticated using (
  organization_id=(select avreniq_private.org()) and exists (select 1 from public.jobs where id=job_id));

create policy assessment_read on public.assessments for select to authenticated using (avreniq_private.application_visible(application_id));

create policy event_read on public.events for select to authenticated using (organization_id=(select avreniq_private.org()));

create policy training_read on public.training_programs for select to authenticated using (organization_id=(select avreniq_private.org()));

create policy event_registration_read on public.event_registrations for select to authenticated using (
  organization_id=(select avreniq_private.org()) and
  ((select avreniq_private.role()) in ('admin','officer') or avreniq_private.owns_student(student_id)));

create table avreniq_private.synthetic_staff (
  id uuid primary key, organization_id uuid not null references public.organizations(id),
  company_id uuid, role public.placement_role not null,
  name text not null, email text not null unique check (email like '%@avreniq.example'),
  check ((role='recruiter' and company_id is not null) or (role='officer' and company_id is null)),
  foreign key (company_id,organization_id) references public.companies(id,organization_id)
);

create table avreniq_private.synthetic_notifications (
  id uuid primary key, organization_id uuid not null references public.organizations(id),
  student_id uuid not null, message text not null, created_at timestamptz not null,
  foreign key (student_id,organization_id) references public.students(id,organization_id)
);

create table avreniq_private.synthetic_activity (
  id uuid primary key, organization_id uuid not null references public.organizations(id),
  application_id uuid not null, action text not null, occurred_at timestamptz not null,
  foreign key (application_id,organization_id) references public.applications(id,organization_id)
);

revoke all on avreniq_private.synthetic_staff, avreniq_private.synthetic_notifications,
  avreniq_private.synthetic_activity from public, anon, authenticated, service_role;

create function avreniq_private.prevent_synthetic_membership() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists (select 1 from public.organizations where id=new.organization_id and synthetic_dataset is not null) then
    raise exception using errcode='42501', message='Synthetic colleges cannot have Auth-backed memberships.';
  end if;
  return new;
end $$;

revoke all on function avreniq_private.prevent_synthetic_membership() from public, anon, authenticated, service_role;

create trigger prevent_synthetic_membership before insert or update of organization_id on public.profiles
  for each row execute function avreniq_private.prevent_synthetic_membership();

create or replace function avreniq_private.record_audit() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  row_id uuid := coalesce(new.id,old.id);
  row_org uuid := coalesce(new.organization_id,old.organization_id);
begin
  if exists (select 1 from public.organizations where id=row_org and synthetic_dataset is not null) then return null; end if;
  insert into public.audit_logs (organization_id,actor_id,table_name,entity_id,operation)
    values (row_org,auth.uid(),tg_table_name,row_id,tg_op);
  return null;
end $$;

commit;
