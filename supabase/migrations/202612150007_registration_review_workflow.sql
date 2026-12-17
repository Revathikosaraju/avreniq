begin;

alter table public.registration_requests
  add column applicant_feedback text check (length(applicant_feedback) <= 500),
  add column details_updated_at timestamptz not null default now(),
  add column correction_requested boolean not null default false,
  add check (not correction_requested or status='declined');

alter table public.notifications add column event_key text;

create unique index notifications_event_once on public.notifications(recipient_id,event_key) where event_key is not null;

create table avreniq_private.registration_routes (
  request_id uuid primary key references public.registration_requests(id) on delete cascade,
  organization_id uuid not null references public.organizations(id),
  target_id uuid not null,
  routed_at timestamptz not null default now()
);

create index registration_routes_tenant on avreniq_private.registration_routes(organization_id,request_id);

create table avreniq_private.registration_decisions (
  request_id uuid primary key references public.registration_requests(id) on delete cascade,
  organization_id uuid not null references public.organizations(id),
  reviewer_id uuid references auth.users(id) on delete set null,
  decision text not null check (decision in ('approve','reject','correction')),
  recorded_at timestamptz not null default now()
);

revoke all on avreniq_private.registration_routes, avreniq_private.registration_decisions from public, anon, authenticated, service_role;

-- The database owner can route independently verified claims, including recruiter claims.
-- A public applicant's college name is never used as authorization or as a tenant key.
create function avreniq_private.route_registration(request uuid, college uuid, target uuid) returns void
language plpgsql security definer set search_path='' as $$
declare
  claim public.registration_requests%rowtype;
begin
  select r.* into claim from public.registration_requests r
    join auth.users u on u.id=r.user_id and lower(u.email)=lower(r.email)
    where r.id=request and r.status='pending' and u.email_confirmed_at is not null for update of r;
  if not found or college is null or target is null or not exists (
    select 1 from public.organizations o where o.id=college and o.synthetic_dataset is null
  ) then raise exception using errcode='22023', message='A verified pending request and real college are required.'; end if;

  if claim.requested_role='student' and not exists (
    select 1 from public.students s where (s.id,s.organization_id)=(target,college)
      and s.profile_id is null and lower(s.email)=lower(claim.email)
  ) then raise exception using errcode='22023', message='An unlinked roster record matching the verified email is required.'; end if;
  if claim.requested_role='recruiter' and not exists (
    select 1 from public.companies c where (c.id,c.organization_id)=(target,college)
  ) then raise exception using errcode='22023', message='Choose the verified company in this college.'; end if;

  insert into avreniq_private.registration_routes(request_id,organization_id,target_id)
    values (request,college,target) on conflict (request_id) do nothing;
  if not exists (select 1 from avreniq_private.registration_routes r
    where (r.request_id,r.organization_id,r.target_id)=(request,college,target)) then
    raise exception using errcode='22023', message='This request is already routed to a different target.';
  end if;
  insert into public.notifications (organization_id,recipient_id,message,event_key)
    select college,p.id,'New verified-email '||claim.requested_role::text||' registration requires review.',
      'registration:'||request||':submitted'
    from public.profiles p where p.organization_id=college and p.role='admin'
    on conflict (recipient_id,event_key) where event_key is not null do nothing;
end $$;

revoke all on function avreniq_private.route_registration(uuid,uuid,uuid) from public, anon, authenticated, service_role;

create function avreniq_private.route_matching_student() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  roster_id uuid;
  college_id uuid;
begin
  select matches.id,matches.organization_id into roster_id,college_id
  from (
    select s.id,s.organization_id,count(*) over () as matches from public.students s
    join public.organizations o on o.id=s.organization_id and o.synthetic_dataset is null
    where s.profile_id is null and lower(s.email)=lower(new.email)
  ) matches where matches.matches=1;
  if roster_id is not null then perform avreniq_private.route_registration(new.id,college_id,roster_id); end if;
  return new;
end $$;

revoke all on function avreniq_private.route_matching_student() from public, anon, authenticated, service_role;

create index registration_roster_email on public.students(lower(email)) where profile_id is null;

create trigger route_matching_student after insert on public.registration_requests
  for each row when (new.requested_role='student') execute function avreniq_private.route_matching_student();

-- Existing matches get routed only when there is exactly one eligible real roster across colleges.
do $$
declare match record;
begin
  for match in
    select id,target_id,organization_id from (
      select r.id,s.id as target_id,s.organization_id,count(*) over (partition by r.id) as candidates
      from public.registration_requests r
      join auth.users u on u.id=r.user_id and u.email_confirmed_at is not null and lower(u.email)=lower(r.email)
      join public.students s on lower(s.email)=lower(r.email) and s.profile_id is null
      join public.organizations o on o.id=s.organization_id and o.synthetic_dataset is null
      where r.status='pending' and r.requested_role='student'
    ) matching where candidates=1
  loop
    perform avreniq_private.route_registration(match.id,match.organization_id,match.target_id);
  end loop;
end $$;

create function public.registration_admin_queue(
  search_text text default '', state_filter text default '', page_offset integer default 0,
  submitted_from date default null, submitted_to date default null, oldest_first boolean default false
) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare college uuid;
begin
  select p.organization_id into college from public.profiles p where p.id=auth.uid() and p.role='admin';
  if not found then raise exception using errcode='42501', message='College administrator access is required.'; end if;
  return (
    with queue as (
      select r.id,r.name,r.email,r.requested_role,r.organization_name,r.affiliation,r.recruiter_designation,
        r.created_at,r.reviewed_at,r.details_updated_at,r.applicant_feedback,(u.email_confirmed_at is not null and lower(u.email)=lower(r.email)) as email_verified,
        case when r.correction_requested then 'correction' else r.status end as state,
        coalesce(s.name,c.name) as verified_target,s.enrollment_number,course.qualification,course.name as course,
        department.name as department,batch.graduation_year,
        decision.reviewer_id,reviewer.name as reviewer_name,verification.verification_reference
      from avreniq_private.registration_routes route
      join public.registration_requests r on r.id=route.request_id
      join auth.users u on u.id=r.user_id
      left join public.students s on r.requested_role='student' and (s.id,s.organization_id)=(route.target_id,college)
      left join public.companies c on r.requested_role='recruiter' and (c.id,c.organization_id)=(route.target_id,college)
      left join public.courses course on course.id=s.course_id
      left join public.departments department on department.id=s.department_id
      left join public.academic_batches batch on batch.id=s.batch_id
      left join avreniq_private.registration_decisions decision on decision.request_id=r.id
      left join avreniq_private.registration_reviews verification on verification.request_id=r.id
      left join public.profiles reviewer on (reviewer.id,reviewer.organization_id)=(decision.reviewer_id,college)
      where route.organization_id=college
    ), filtered as (
      select * from queue
      where (nullif(state_filter,'') is null or state=state_filter)
        and (submitted_from is null or created_at>=submitted_from::timestamp at time zone 'UTC')
        and (submitted_to is null or created_at<(submitted_to+1)::timestamp at time zone 'UTC')
        and strpos(lower(concat_ws(' ',name,email,affiliation,verified_target,course,department)),lower(left(coalesce(search_text,''),200)))>0
    ), page as (
      select * from filtered order by case when oldest_first then created_at end,
        case when not oldest_first then created_at end desc,id
      offset greatest(coalesce(page_offset,0),0) limit 25
    )
    select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(page) order by
      case when oldest_first then created_at end,case when not oldest_first then created_at end desc,id) from page),'[]'::jsonb),
      'total',(select count(*) from filtered),'counts',
      (select jsonb_build_object('total',count(*),'pending',count(*) filter (where state='pending'),
        'new',count(*) filter (where state='pending' and created_at>=now()-interval '7 days'),
        'approved',count(*) filter (where state='approved'),'declined',count(*) filter (where state='declined'),
        'correction',count(*) filter (where state='correction')) from queue))
  );
end $$;

create function public.decide_registration(request uuid, decision text, reference_text text, expected_version timestamptz default null) returns void
language plpgsql security definer set search_path='' as $$
declare
  actor public.profiles%rowtype;
  route avreniq_private.registration_routes%rowtype;
  applicant uuid;
  current_version timestamptz;
  feedback text := btrim(reference_text);
begin
  select * into actor from public.profiles where id=auth.uid() and role='admin' for share;
  if not found then raise exception using errcode='42501', message='College administrator access is required.'; end if;
  select * into route from avreniq_private.registration_routes r
    where r.request_id=request and r.organization_id=actor.organization_id;
  if not found then raise exception using errcode='42501', message='This request is unavailable to your college.'; end if;
  if decision is null or decision not in ('approve','reject','correction') or coalesce(length(feedback),0) not between 1 and 250 then
    raise exception using errcode='22023', message='Choose a decision and enter a verification reference or reason.';
  end if;
  -- Use the same lock order as the existing owner review and applicant edits.
  perform u.id from auth.users u join public.registration_requests r on r.user_id=u.id
    where r.id=request for update of u;
  select r.details_updated_at into current_version from public.registration_requests r where r.id=request for update;
  if expected_version is not null and expected_version is distinct from current_version then
    raise exception using errcode='40001', message='The applicant edited the request. Reload it before recording a decision.';
  end if;

  perform public.review_registration(request,case when decision='approve' then route.organization_id end,
    case when decision='approve' then route.target_id end,feedback);
  update public.registration_requests r
    set correction_requested=(decision='correction'),applicant_feedback=case when decision<>'approve' then feedback end
    where r.id=request returning r.user_id into applicant;
  insert into avreniq_private.registration_decisions(request_id,organization_id,reviewer_id,decision)
    values (request,actor.organization_id,actor.id,decision);
  insert into public.audit_logs(organization_id,actor_id,table_name,entity_id,operation)
    values (actor.organization_id,actor.id,'registration_requests',request,'UPDATE');
  if decision='approve' then
    insert into public.notifications(organization_id,recipient_id,message,event_key)
      values (actor.organization_id,applicant,'Your registration was approved. You can now use your placement workspace.',
        'registration:'||request||':approved')
      on conflict (recipient_id,event_key) where event_key is not null do nothing;
  end if;
end $$;

revoke all on function public.registration_admin_queue(text,text,integer,date,date,boolean),
  public.decide_registration(uuid,text,text,timestamptz) from public, anon, authenticated, service_role;

grant execute on function public.registration_admin_queue(text,text,integer,date,date,boolean),
  public.decide_registration(uuid,text,text,timestamptz) to authenticated;

create function public.update_pending_registration(request uuid, applicant_name text, affiliation_text text, designation text) returns void
language plpgsql security definer set search_path='' as $$
declare
  applicant auth.users%rowtype;
  claim public.registration_requests%rowtype;
begin
  select * into applicant from auth.users where id=auth.uid() for update;
  if not found or applicant.email_confirmed_at is null or applicant.confirmation_sent_at is null then
    raise exception using errcode='42501', message='Verify your email before updating your request.';
  end if;
  select * into claim from public.registration_requests r where r.id=request and r.user_id=applicant.id
    and lower(r.email)=lower(applicant.email) and r.status='pending' for update;
  if not found then raise exception using errcode='42501', message='Your pending request is unavailable.'; end if;
  if coalesce(length(btrim(applicant_name)),0) not between 1 and 160
    or coalesce(length(btrim(affiliation_text)),0) not between 1 and 250
    or (claim.requested_role='recruiter' and coalesce(length(btrim(designation)),0) not between 1 and 160) then
    raise exception using errcode='22023', message='Complete your affiliation details.';
  end if;
  update public.registration_requests r set name=btrim(applicant_name),affiliation=btrim(affiliation_text),
    recruiter_designation=case when claim.requested_role='recruiter' then btrim(designation) end,
    details_updated_at=clock_timestamp() where r.id=request;
end $$;

revoke all on function public.update_pending_registration(uuid,text,text,text) from public, anon, authenticated, service_role;

grant execute on function public.update_pending_registration(uuid,text,text,text) to authenticated;

create function public.mark_all_notifications_read() returns void
language sql security definer set search_path='' as $$
  update public.notifications set read_at=now()
    where recipient_id=(select auth.uid()) and organization_id=(select avreniq_private.org()) and read_at is null
$$;

revoke all on function public.mark_all_notifications_read() from public, anon, authenticated, service_role;

grant execute on function public.mark_all_notifications_read() to authenticated;

commit;
