begin;

create table public.registration_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  requested_role public.placement_role not null check (requested_role in ('student','recruiter')),
  name text not null check (length(name) between 1 and 160),
  email text not null check (length(email) <= 250 and position('@' in email) > 1),
  organization_name text not null check (length(organization_name) between 1 and 160),
  affiliation text not null check (length(affiliation) between 1 and 250),
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  created_at timestamptz not null default clock_timestamp(),
  reviewed_at timestamptz,
  check ((status = 'pending') = (reviewed_at is null))
);

create unique index registration_one_pending on public.registration_requests(user_id) where status='pending';

create index registration_user_history on public.registration_requests(user_id,created_at desc);

alter table public.registration_requests enable row level security;

revoke all on public.registration_requests from public, anon, authenticated, service_role;

grant select on public.registration_requests to authenticated;

create policy registration_own_request on public.registration_requests for select to authenticated
  using (user_id=(select auth.uid()));

-- Keep reviewer evidence out of the browser-facing request rows.
create table avreniq_private.registration_reviews (
  request_id uuid primary key references public.registration_requests(id) on delete cascade,
  organization_id uuid references public.organizations(id),
  target_id uuid,
  verification_reference text not null check (length(verification_reference) between 1 and 250)
);

revoke all on avreniq_private.registration_reviews from public, anon, authenticated, service_role;

create function public.request_registration(
  requested_role text, applicant_name text, organization_name text, affiliation text
) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  applicant auth.users%rowtype;
  request_id uuid;
begin
  select * into applicant from auth.users where id=auth.uid() for update;
  if not found or applicant.email_confirmed_at is null or applicant.confirmation_sent_at is null then
    raise exception using errcode='42501', message='Verify your email before requesting access.';
  end if;
  if exists (select 1 from public.profiles where id=applicant.id) then
    raise exception using errcode='42501', message='This account already has workspace access.';
  end if;
  if requested_role is null or requested_role not in ('student','recruiter')
    or coalesce(length(btrim(applicant_name)),0) not between 1 and 160
    or coalesce(length(btrim(organization_name)),0) not between 1 and 160
    or coalesce(length(btrim(affiliation)),0) not between 1 and 250 then
    raise exception using errcode='22023', message='Complete the access request with a valid role and affiliation.';
  end if;

  insert into public.registration_requests (user_id,requested_role,name,email,organization_name,affiliation)
  values (applicant.id,requested_role::public.placement_role,btrim(applicant_name),applicant.email,
    btrim(organization_name),btrim(affiliation))
  on conflict (user_id) where status='pending' do nothing
  returning id into request_id;
  if request_id is null then
    select r.id into request_id from public.registration_requests r where r.user_id=applicant.id and r.status='pending';
  end if;
  return request_id;
end $$;

revoke all on function public.request_registration(text,text,text,text) from public, anon, authenticated, service_role;

grant execute on function public.request_registration(text,text,text,text) to authenticated;

-- Execute from the database owner's SQL console after independent verification.
-- The verified target is a student roster row or an employer company row.
create function public.review_registration(
  request_id uuid, verified_organization uuid, verified_target uuid, verification_reference text
) returns void
language plpgsql security definer set search_path='' as $$
declare
  applicant auth.users%rowtype;
  request public.registration_requests%rowtype;
  roster public.students%rowtype;
begin
  select u.* into applicant from auth.users u
    join public.registration_requests r on r.user_id=u.id
    where r.id=request_id for update of u;
  select * into request from public.registration_requests r where r.id=request_id for update;
  if not found or request.status <> 'pending' then
    raise exception using errcode='22023', message='A pending registration request is required.';
  end if;

  if verified_target is not null then
    if applicant.email_confirmed_at is null
      or lower(applicant.email) is distinct from lower(request.email)
      or exists (select 1 from public.profiles where id=request.user_id) then
      raise exception using errcode='42501', message='The verified applicant email or membership has changed.';
    end if;
    if request.requested_role='student' then
      select * into roster from public.students
        where id=verified_target and organization_id=verified_organization for update;
      if not found or roster.profile_id is not null or lower(roster.email) <> lower(applicant.email) then
        raise exception using errcode='42501', message='An unlinked, email-matched enrollment record is required.';
      end if;
    elsif not exists (
      select 1 from public.companies where id=verified_target and organization_id=verified_organization
    ) then
      raise exception using errcode='42501', message='The verified company must belong to the selected college.';
    end if;

    insert into public.profiles (id,organization_id,role,name,email)
      values (request.user_id,verified_organization,request.requested_role,request.name,applicant.email);
    if request.requested_role='student' then
      update public.students set profile_id=request.user_id where id=roster.id;
    else
      insert into public.recruiters (organization_id,profile_id,company_id)
        values (verified_organization,request.user_id,verified_target);
    end if;
  elsif verified_organization is not null then
    raise exception using errcode='22023', message='Declining a request requires no organization or target.';
  end if;

  insert into avreniq_private.registration_reviews (request_id,organization_id,target_id,verification_reference)
    values (request.id,verified_organization,verified_target,btrim(verification_reference));
  update public.registration_requests
    set status=case when verified_target is null then 'declined' else 'approved' end, reviewed_at=clock_timestamp()
    where id=request.id;
end $$;

revoke all on function public.review_registration(uuid,uuid,uuid,text) from public, anon, authenticated, service_role;

-- Scope relationship helpers to their account role and tenant, including when
-- called by SECURITY DEFINER placement and private Storage functions.
create or replace function avreniq_private.employer() returns uuid
language sql stable security definer set search_path='' as $$
  select r.company_id from public.recruiters r join public.profiles p
    on (p.id,p.organization_id)=(r.profile_id,r.organization_id)
  where p.id=(select auth.uid()) and p.role='recruiter'
$$;

create or replace function avreniq_private.owns_student(student uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.students s join public.profiles p
      on (p.id,p.organization_id)=(s.profile_id,s.organization_id)
    where s.id=student and p.id=(select auth.uid()) and p.role='student'
  )
$$;

create or replace function avreniq_private.has_applied(job uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.applications a where a.job_id=job
      and a.organization_id=(select avreniq_private.org()) and avreniq_private.owns_student(a.student_id)
  )
$$;

alter policy notification_read on public.notifications to authenticated
  using (recipient_id=(select auth.uid()) and organization_id=(select avreniq_private.org()));

commit;
