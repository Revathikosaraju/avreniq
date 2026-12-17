begin;

create function avreniq_private.notify_application_submission() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.notifications(organization_id,recipient_id,message,event_key)
    select new.organization_id,p.id,
      case when p.id=s.profile_id then 'Application submitted for ' else 'New application for ' end||j.title,
      'application:'||new.id||':submitted'
    from public.jobs j
    join public.students s on (s.id,s.organization_id)=(new.student_id,new.organization_id)
    join public.organizations o on o.id=new.organization_id and o.synthetic_dataset is null
    join public.profiles p on p.organization_id=o.id and
      (p.id=s.profile_id or p.role in ('admin','officer') or (p.role='recruiter' and exists (
        select 1 from public.recruiters r where r.profile_id=p.id and r.organization_id=o.id and r.company_id=j.company_id
      )))
    where (j.id,j.organization_id)=(new.job_id,new.organization_id)
    on conflict (recipient_id,event_key) where event_key is not null do nothing;
  return new;
end $$;

revoke all on function avreniq_private.notify_application_submission() from public, anon, authenticated, service_role;

create trigger notify_application_submission after insert on public.applications
  for each row execute function avreniq_private.notify_application_submission();

create function avreniq_private.notify_offer_response() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.notifications(organization_id,recipient_id,message,event_key)
    select new.organization_id,p.id,'Offer '||lower(new.status)||' for '||j.title,
      'offer:'||new.id||':'||lower(new.status)
    from public.applications a join public.jobs j on (j.id,j.organization_id)=(a.job_id,a.organization_id)
    join public.organizations o on o.id=new.organization_id and o.synthetic_dataset is null
    join public.profiles p on p.organization_id=o.id and
      (p.role in ('admin','officer') or (p.role='recruiter' and exists (
        select 1 from public.recruiters r where r.profile_id=p.id and r.organization_id=o.id and r.company_id=j.company_id
      )))
    where (a.id,a.organization_id)=(new.application_id,new.organization_id)
    on conflict (recipient_id,event_key) where event_key is not null do nothing;
  return new;
end $$;

revoke all on function avreniq_private.notify_offer_response() from public, anon, authenticated, service_role;

create trigger notify_offer_response after update of status on public.offers
  for each row when (old.status is distinct from new.status and new.status in ('Accepted','Declined'))
  execute function avreniq_private.notify_offer_response();

commit;
