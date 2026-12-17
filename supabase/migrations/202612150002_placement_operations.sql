begin;

create function avreniq_private.record_audit() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  row_id uuid := coalesce(new.id,old.id);
  row_org uuid := coalesce(new.organization_id,old.organization_id);
begin
  insert into public.audit_logs (organization_id,actor_id,table_name,entity_id,operation)
  values (row_org,auth.uid(),tg_table_name,row_id,tg_op);
  return null;
end $$;

revoke all on function avreniq_private.record_audit() from public, anon, authenticated;

do $$
declare entry text;
begin
  foreach entry in array array['profiles','departments','students','companies','recruiters','jobs','eligibility_rules','applications','interviews','offers'] loop
    execute format('create trigger record_audit after insert or update or delete on public.%I for each row execute function avreniq_private.record_audit()',entry);
  end loop;
end $$;

create function avreniq_private.detach_student() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.students set profile_id=null,resume_path=null where profile_id=old.id;
  return old;
end $$;

revoke all on function avreniq_private.detach_student() from public, anon, authenticated;

create trigger profile_detach before delete on public.profiles
  for each row execute function avreniq_private.detach_student();

create function public.placement_action(action_name text,module_name text,record_id uuid,input jsonb default '{}'::jsonb)
returns uuid
language plpgsql security definer set search_path='' as $$
declare
  actor public.profiles%rowtype;
  candidate public.students%rowtype;
  posting public.jobs%rowtype;
  rule public.eligibility_rules%rowtype;
  application public.applications%rowtype;
  offer public.offers%rowtype;
  employer uuid;
  stage public.application_stage;
  output_id uuid;
  due_at timestamptz;
  notify_text text;
  staff boolean;
begin
  select * into actor from public.profiles where id=auth.uid() for no key update;
  if not found then raise exception using errcode='42501', message='A placement profile is required.'; end if;
  if jsonb_typeof(input) is distinct from 'object' or length(input::text)>15000 then
    raise exception using errcode='22023', message='Invalid placement data.';
  end if;
  staff := actor.role in ('admin','officer');
  employer := avreniq_private.employer();

  if action_name='save' then
    case module_name
      when 'Profile' then
        update public.profiles set name=btrim(input->>'name'),email=btrim(input->>'email')
          where id=actor.id returning id into output_id;
        if actor.role='student' then
          update public.students set name=btrim(input->>'name'),email=btrim(input->>'email'),skills=coalesce(input->>'skills','')
            where profile_id=actor.id;
        end if;
      when 'Settings' then
        update public.profiles set email_updates=(input->>'email_updates')::boolean where id=actor.id returning id into output_id;
      when 'Departments' then
        if not staff then raise exception using errcode='42501', message='Department changes require a college role.'; end if;
        if record_id is null then
          insert into public.departments (organization_id,name,code)
            values (actor.organization_id,btrim(input->>'name'),upper(btrim(input->>'code'))) returning id into output_id;
        else
          update public.departments set name=btrim(input->>'name'),code=upper(btrim(input->>'code'))
            where id=record_id and organization_id=actor.organization_id returning id into output_id;
        end if;
      when 'Companies' then
        if not staff then raise exception using errcode='42501', message='Company changes require a college role.'; end if;
        if record_id is null then
          insert into public.companies (organization_id,name,industry,website)
            values (actor.organization_id,btrim(input->>'name'),btrim(input->>'industry'),nullif(btrim(input->>'website'),'')) returning id into output_id;
        else
          update public.companies set name=btrim(input->>'name'),industry=btrim(input->>'industry'),website=nullif(btrim(input->>'website'),'')
            where id=record_id and organization_id=actor.organization_id returning id into output_id;
        end if;
      when 'Students' then
        if not staff then raise exception using errcode='42501', message='Academic records require a college role.'; end if;
        if record_id is null then
          insert into public.students (organization_id,department_id,name,email,cgpa,graduation_year,backlogs,skills)
            values (actor.organization_id,(input->>'department_id')::uuid,btrim(input->>'name'),btrim(input->>'email'),
              (input->>'cgpa')::numeric,(input->>'graduation_year')::integer,(input->>'backlogs')::integer,coalesce(input->>'skills',''))
            returning id into output_id;
        else
          update public.students set department_id=(input->>'department_id')::uuid,name=btrim(input->>'name'),email=btrim(input->>'email'),
            cgpa=(input->>'cgpa')::numeric,graduation_year=(input->>'graduation_year')::integer,
            backlogs=(input->>'backlogs')::integer,skills=coalesce(input->>'skills','')
            where id=record_id and organization_id=actor.organization_id returning id into output_id;
        end if;
      when 'Jobs' then
        if not staff and (actor.role<>'recruiter' or employer is null or employer is distinct from (input->>'company_id')::uuid) then
          raise exception using errcode='42501', message='Choose your assigned company.';
        end if;
        if record_id is null then
          insert into public.jobs (organization_id,company_id,title,location,description,closes_at,state)
            values (actor.organization_id,(input->>'company_id')::uuid,btrim(input->>'title'),btrim(input->>'location'),
              btrim(input->>'description'),(input->>'closes_at')::timestamptz,input->>'state') returning id into output_id;
        else
          select * into posting from public.jobs
            where id=record_id and organization_id=actor.organization_id and (staff or company_id=employer) for update;
          if not found then raise exception using errcode='42501', message='Job is unavailable.'; end if;
          if posting.company_id is distinct from (input->>'company_id')::uuid and exists (select 1 from public.applications where job_id=record_id) then
            raise exception using errcode='22023', message='A job with applications cannot change companies.';
          end if;
          update public.jobs set company_id=(input->>'company_id')::uuid,title=btrim(input->>'title'),location=btrim(input->>'location'),
            description=btrim(input->>'description'),closes_at=(input->>'closes_at')::timestamptz,state=input->>'state'
            where id=posting.id returning id into output_id;
        end if;
        insert into public.eligibility_rules (organization_id,job_id,min_cgpa,max_backlogs,graduation_year,department_id)
          values (actor.organization_id,output_id,(input->>'min_cgpa')::numeric,(input->>'max_backlogs')::integer,
            (input->>'graduation_year')::integer,(input->>'department_id')::uuid)
          on conflict (job_id) do update set min_cgpa=excluded.min_cgpa,max_backlogs=excluded.max_backlogs,
            graduation_year=excluded.graduation_year,department_id=excluded.department_id;
      else
        raise exception using errcode='42501', message='This record cannot be edited.';
    end case;
    if output_id is null then raise exception using errcode='42501', message='Record is unavailable.'; end if;
    return output_id;
  end if;

  if module_name='Notifications' and action_name='read' then
    update public.notifications set read_at=coalesce(read_at,now())
      where id=record_id and recipient_id=actor.id returning id into output_id;
    if not found then raise exception using errcode='42501', message='Notification is unavailable.'; end if;
    return output_id;
  end if;

  if module_name='Jobs' and action_name='apply' and actor.role='student' then
    select * into candidate from public.students where profile_id=actor.id for share;
    if not found then raise exception using errcode='22023', message='Complete your student profile before applying.'; end if;
    select * into posting from public.jobs where id=record_id and organization_id=actor.organization_id for share;
    if not found or posting.state<>'Open' or posting.closes_at<=clock_timestamp() then
      raise exception using errcode='22023', message='Applications are closed.';
    end if;
    select * into rule from public.eligibility_rules where job_id=posting.id;
    if found and (candidate.cgpa<rule.min_cgpa or candidate.backlogs>rule.max_backlogs
      or (rule.graduation_year is not null and candidate.graduation_year<>rule.graduation_year)
      or (rule.department_id is not null and candidate.department_id<>rule.department_id)) then
      raise exception using errcode='22023', message='Your academic record does not meet the eligibility criteria.';
    end if;
    insert into public.applications (organization_id,student_id,job_id)
      values (actor.organization_id,candidate.id,posting.id) on conflict (student_id,job_id) do nothing returning id into output_id;
    if not found then raise exception using errcode='23505', message='You have already applied to this job.'; end if;
    return output_id;
  end if;

  if module_name='Offers' and action_name in ('Accepted','Declined') and actor.role='student' then
    select a.* into application
      from public.offers o join public.applications a on a.id=o.application_id
      join public.students s on s.id=a.student_id
      where o.id=record_id and s.profile_id=actor.id and a.organization_id=actor.organization_id for update of a;
    if not found then raise exception using errcode='42501', message='Offer is unavailable.'; end if;
    select * into offer from public.offers where id=record_id for update;
    if application.status<>'Selected' or offer.status<>'Pending' or offer.respond_by<=clock_timestamp() then
      raise exception using errcode='22023', message='This offer no longer accepts responses.';
    end if;
    update public.offers set status=action_name,responded_at=now() where id=offer.id;
    stage := ('Offer ' || action_name)::public.application_stage;
  elsif module_name='Applications' and (staff or actor.role='recruiter') then
    select a.* into application from public.applications a join public.jobs j on j.id=a.job_id
      where a.id=record_id and a.organization_id=actor.organization_id and (staff or j.company_id=employer)
      for update of a;
    if not found then raise exception using errcode='42501', message='Application is unavailable.'; end if;

    case
      when application.status='Applied' and action_name='Under Review' then stage:='Under Review';
      when application.status='Under Review' and action_name='Shortlisted' then stage:='Shortlisted';
      when application.status in ('Under Review','Shortlisted','Interview Scheduled') and action_name='Rejected' then stage:='Rejected';
      when application.status='Interview Scheduled' and action_name='Selected' then stage:='Selected';
      when application.status='Shortlisted' and action_name='schedule' then
        due_at := (input->>'scheduled_at')::timestamptz;
        if due_at is null or due_at<=clock_timestamp() then raise exception using errcode='22023', message='Choose a future interview time.'; end if;
        insert into public.interviews (organization_id,application_id,scheduled_at,mode,venue)
          values (actor.organization_id,application.id,due_at,input->>'mode',btrim(input->>'venue'));
        stage:='Interview Scheduled';
      when application.status='Selected' and action_name='offer' then
        due_at := (input->>'respond_by')::timestamptz;
        if due_at is null or due_at<=clock_timestamp() then raise exception using errcode='22023', message='Choose a future response deadline.'; end if;
        insert into public.offers (organization_id,application_id,package,respond_by,notes)
          values (actor.organization_id,application.id,btrim(input->>'package'),due_at,coalesce(input->>'notes',''))
          on conflict (application_id) do nothing returning id into output_id;
        if not found then raise exception using errcode='23505', message='An offer already exists for this application.'; end if;
      else
        raise exception using errcode='22023', message='This action is unavailable for the current application stage.';
    end case;
  else
    raise exception using errcode='42501', message='This action is unavailable to your role.';
  end if;

  select * into posting from public.jobs where id=application.job_id;
  select * into candidate from public.students where id=application.student_id;
  if stage is not null then
    update public.applications set status=stage,updated_at=now() where id=application.id;
    notify_text := posting.title || ' · ' || stage::text;
  else
    notify_text := 'New offer for ' || posting.title;
  end if;
  if candidate.profile_id is not null then
    insert into public.notifications (organization_id,recipient_id,message)
      values (actor.organization_id,candidate.profile_id,notify_text);
  end if;
  return coalesce(output_id,application.id);
end $$;

revoke all on function public.placement_action(text,text,uuid,jsonb) from public, anon, authenticated;

grant execute on function public.placement_action(text,text,uuid,jsonb) to authenticated;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('resumes','resumes',false,5242880,array['application/pdf'])
on conflict (id) do update set public=false,file_size_limit=5242880,allowed_mime_types=array['application/pdf'];

create function avreniq_private.owns_resume(object_path text) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce(object_path=(select auth.uid())::text || '/resume.pdf',false)
    and (select avreniq_private.role())='student'
    and exists (select 1 from public.students where profile_id=(select auth.uid()))
$$;

create function avreniq_private.can_read_resume(object_path text) returns boolean
language sql stable security definer set search_path='' as $$
  select avreniq_private.owns_resume(object_path) or exists (
    select 1 from public.students s
      where s.resume_path=object_path and s.organization_id=(select avreniq_private.org())
        and ((select avreniq_private.role()) in ('admin','officer')
          or ((select avreniq_private.role())='recruiter' and avreniq_private.employs_student(s.id)))
  )
$$;

revoke all on function avreniq_private.owns_resume(text),avreniq_private.can_read_resume(text) from public, anon, authenticated;

grant execute on function avreniq_private.owns_resume(text),avreniq_private.can_read_resume(text) to authenticated;

create policy resume_read on storage.objects for select to authenticated
  using (bucket_id='resumes' and avreniq_private.can_read_resume(name));

create policy resume_insert on storage.objects for insert to authenticated
  with check (bucket_id='resumes' and avreniq_private.owns_resume(name));

create policy resume_update on storage.objects for update to authenticated
  using (bucket_id='resumes' and avreniq_private.owns_resume(name))
  with check (bucket_id='resumes' and avreniq_private.owns_resume(name));

create function public.set_resume(resume_path text) returns uuid
language plpgsql security definer set search_path='' as $$
declare student_id uuid;
begin
  if not coalesce(avreniq_private.owns_resume(resume_path),false)
    or not exists (select 1 from storage.objects where bucket_id='resumes' and name=resume_path) then
    raise exception using errcode='42501', message='Resume is unavailable.';
  end if;
  update public.students s set resume_path=set_resume.resume_path where s.profile_id=auth.uid() returning id into student_id;
  return student_id;
end $$;

revoke all on function public.set_resume(text) from public, anon, authenticated;

grant execute on function public.set_resume(text) to authenticated;

commit;
