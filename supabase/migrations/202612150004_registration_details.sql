begin;

alter table public.registration_requests add column recruiter_designation text
  check (recruiter_designation is null
    or (requested_role = 'recruiter' and length(recruiter_designation) between 1 and 160));

create table avreniq_private.registration_drafts (
  user_id uuid primary key references auth.users(id) on delete cascade deferrable initially deferred,
  details jsonb not null
);

revoke all on avreniq_private.registration_drafts from public, anon, authenticated, service_role;

-- Capture signup claims privately before Auth stores user metadata or issues a JWT.
-- The deferred foreign key is checked when the Auth user insert commits.
create function avreniq_private.capture_registration_draft() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  draft jsonb := new.raw_user_meta_data -> 'avreniq_registration_draft';
  requested_role text := draft ->> 'role';
  organization_key text;
  affiliation_key text;
  organization_claim text;
  affiliation_claim text;
begin
  if draft is null then return new; end if;
  new.raw_user_meta_data := new.raw_user_meta_data - 'avreniq_registration_draft';

  case requested_role
    when 'student' then organization_key := 'college_name'; affiliation_key := 'enrollment_number';
    when 'recruiter' then organization_key := 'company_name'; affiliation_key := 'designation';
    else return new;
  end case;
  organization_claim := btrim(draft ->> organization_key);
  affiliation_claim := btrim(draft ->> affiliation_key);
  if jsonb_typeof(draft -> organization_key) = 'string'
    and jsonb_typeof(draft -> affiliation_key) = 'string'
    and length(organization_claim) between 1 and (case when requested_role='student' then 160 else 250 end)
    and length(affiliation_claim) between 1 and (case when requested_role='student' then 250 else 160 end) then
    insert into avreniq_private.registration_drafts (user_id,details)
      values (new.id,jsonb_build_object('role',requested_role,organization_key,organization_claim,affiliation_key,affiliation_claim));
  end if;
  return new;
end $$;

revoke all on function avreniq_private.capture_registration_draft() from public, anon, authenticated, service_role;

create trigger avreniq_capture_registration_draft before insert on auth.users
  for each row execute function avreniq_private.capture_registration_draft();

create function public.get_registration_draft() returns jsonb
language sql stable security definer set search_path='' as $$
  select draft.details from avreniq_private.registration_drafts draft
  join auth.users applicant on applicant.id=draft.user_id
  where applicant.id=(select auth.uid())
    and applicant.email_confirmed_at is not null and applicant.confirmation_sent_at is not null
$$;

revoke all on function public.get_registration_draft() from public, anon, authenticated, service_role;

grant execute on function public.get_registration_draft() to authenticated;

create function public.request_registration(
  requested_role text, applicant_name text, organization_name text, affiliation text, recruiter_designation text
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
    or coalesce(length(btrim(affiliation)),0) not between 1 and 250
    or (recruiter_designation is not null
      and (requested_role <> 'recruiter' or length(btrim(recruiter_designation)) not between 1 and 160)) then
    raise exception using errcode='22023', message='Complete the access request with a valid role and affiliation.';
  end if;

  insert into public.registration_requests (user_id,requested_role,name,email,organization_name,affiliation,recruiter_designation)
    values (applicant.id,requested_role::public.placement_role,btrim(applicant_name),applicant.email,
      btrim(organization_name),btrim(affiliation),btrim(recruiter_designation))
    on conflict (user_id) where status='pending' do nothing
    returning id into request_id;
  if request_id is null then
    select r.id into request_id from public.registration_requests r where r.user_id=applicant.id and r.status='pending';
  end if;
  delete from avreniq_private.registration_drafts where user_id=applicant.id;
  return request_id;
end $$;

revoke all on function public.request_registration(text,text,text,text,text) from public, anon, authenticated, service_role;

grant execute on function public.request_registration(text,text,text,text,text) to authenticated;

-- Keep the four-argument RPC for clients that predate designation collection.
create or replace function public.request_registration(
  requested_role text, applicant_name text, organization_name text, affiliation text
) returns uuid
language sql security definer set search_path='' as $$
  select public.request_registration(requested_role,applicant_name,organization_name,affiliation,null)
$$;

commit;
