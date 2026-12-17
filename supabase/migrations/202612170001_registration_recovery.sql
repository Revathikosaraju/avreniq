begin;
-- Reconstructed from the uploaded baseline. Apply only after checking the target's migration history.
create table public.registration_requests (
  id uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references auth.users(id) on delete cascade,
  email text not null check (length(email) <= 250),
  name text not null check (length(btrim(name)) between 1 and 160),
  requested_role public.placement_role not null check (requested_role in ('student','recruiter')),
  organization_name text not null check (length(btrim(organization_name)) between 1 and 160),
  affiliation text not null check (length(btrim(affiliation)) between 1 and 250),
  organization_id uuid references public.organizations(id),
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create unique index registration_one_pending on public.registration_requests(applicant_id) where status='pending';
create index registration_org_status on public.registration_requests(organization_id,status);
alter table public.registration_requests enable row level security;
revoke all on public.registration_requests from public, anon, authenticated;
grant select on public.registration_requests to authenticated;
grant all on public.registration_requests to service_role;
create policy registration_read on public.registration_requests for select to authenticated using (
  applicant_id=(select auth.uid()) or
  (organization_id=(select avreniq_private.org()) and (select avreniq_private.role()) in ('admin','officer'))
);
create table avreniq_private.registration_reviews (
  request_id uuid primary key references public.registration_requests(id) on delete cascade,
  reviewer_id uuid not null,
  verification_reference text not null check (length(btrim(verification_reference)) between 1 and 500),
  reviewed_at timestamptz not null default now()
);
revoke all on avreniq_private.registration_reviews from public, anon, authenticated;
create function public.request_registration(requested_role text, display_name text, organization_name text, affiliation text)
returns uuid language plpgsql security definer set search_path='' as $$
declare applicant auth.users%rowtype; request_id uuid;
begin
  select * into applicant from auth.users where id=auth.uid() and email_confirmed_at is not null;
  if not found or applicant.email is null then raise exception using errcode='42501',message='Verify your email first.'; end if;
  if exists (select 1 from public.profiles where id=applicant.id) then raise exception using errcode='42501',message='You already have a placement profile.'; end if;
  if requested_role is null or requested_role not in ('student','recruiter') then raise exception using errcode='22023',message='Choose student or recruiter.'; end if;
  insert into public.registration_requests(applicant_id,email,name,requested_role,organization_name,affiliation)
    values(applicant.id,lower(applicant.email),btrim(display_name),requested_role::public.placement_role,btrim(organization_name),btrim(affiliation))
    returning id into request_id;
  return request_id;
end $$;
revoke all on function public.request_registration(text,text,text,text) from public, anon, authenticated;
grant execute on function public.request_registration(text,text,text,text) to authenticated;

-- Platform administrator routes an independently verified request to the correct tenant.
-- Applicants cannot select a tenant ID or grant themselves access.
create function avreniq_private.route_registration(request_id uuid, verified_organization_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  update public.registration_requests set organization_id=verified_organization_id
  where id=request_id and status='pending' and organization_id is null;
  if not found then raise exception using errcode='22023',message='Request not available for routing.'; end if;
end $$;
revoke all on function avreniq_private.route_registration(uuid,uuid) from public, anon, authenticated;
grant usage on schema avreniq_private to service_role;
grant execute on function avreniq_private.route_registration(uuid,uuid) to service_role;

create function public.review_registration(request_id uuid, verified_college_id uuid, verified_record_id uuid, verification_reference text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor public.profiles%rowtype; req public.registration_requests%rowtype; confirmed_email text;
begin
  select * into actor from public.profiles where id=auth.uid();
  if not found or actor.role not in ('admin','officer') then raise exception using errcode='42501',message='College staff access required.'; end if;
  select * into req from public.registration_requests where id=request_id and status='pending' and organization_id=actor.organization_id for update;
  if not found then raise exception using errcode='42501',message='Pending request not available in your college.'; end if;
  if verification_reference is null or length(btrim(verification_reference)) not between 1 and 500 then raise exception using errcode='22023',message='Verification reference required.'; end if;
  if verified_college_id is null and verified_record_id is null then
    update public.registration_requests set status='declined',reviewed_at=now() where id=req.id;
  else
    if verified_college_id is distinct from actor.organization_id or verified_record_id is null then raise exception using errcode='42501',message='Verified record must belong to your college.'; end if;
    select lower(email) into confirmed_email from auth.users where id=req.applicant_id and email_confirmed_at is not null;
    if confirmed_email is distinct from req.email then raise exception using errcode='42501',message='Verified email changed. Decline this request and request a new submission.'; end if;
    if exists (select 1 from public.profiles where id=req.applicant_id) then raise exception using errcode='23505',message='Account already has a profile.'; end if;
    if req.requested_role='student' then
      perform 1 from public.students where id=verified_record_id and organization_id=actor.organization_id and profile_id is null and lower(email)=req.email for update;
      if not found then raise exception using errcode='42501',message='An unlinked matching student email is required.'; end if;
      insert into public.profiles(id,organization_id,role,name,email) values(req.applicant_id,actor.organization_id,'student',req.name,req.email);
      update public.students set profile_id=req.applicant_id where id=verified_record_id;
    else
      perform 1 from public.companies where id=verified_record_id and organization_id=actor.organization_id;
      if not found then raise exception using errcode='42501',message='Verified company is outside your college.'; end if;
      insert into public.profiles(id,organization_id,role,name,email) values(req.applicant_id,actor.organization_id,'recruiter',req.name,req.email);
      insert into public.recruiters(organization_id,profile_id,company_id) values(actor.organization_id,req.applicant_id,verified_record_id);
    end if;
    update public.registration_requests set status='approved',reviewed_at=now() where id=req.id;
  end if;
  insert into avreniq_private.registration_reviews(request_id,reviewer_id,verification_reference) values(req.id,actor.id,btrim(verification_reference));
  return req.id;
end $$;
revoke all on function public.review_registration(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.review_registration(uuid,uuid,uuid,text) to authenticated;
commit;
