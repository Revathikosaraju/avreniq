begin;

alter policy company_read on public.companies to authenticated using (
  organization_id=(select avreniq_private.org()) and
  ((select avreniq_private.role())<>'recruiter' or id=(select avreniq_private.employer()))
);

create index applications_workspace_order on public.applications(organization_id,created_at desc,id);

create index applications_workspace_stage on public.applications(organization_id,status,created_at desc,id);

create index interviews_workspace_order on public.interviews(organization_id,scheduled_at,id);

create index students_workspace_name on public.students(organization_id,lower(name),id);

create function public.workspace_page(
  module_name text, search_text text default '', stage_filter text default '',
  sort_order text default 'default', page_offset integer default 0, selected_id uuid default null
) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare
  relation text;
  joins text := '';
  projection text := 'to_jsonb(r)';
  label text;
  default_order text := 'id';
  searchable text;
  restriction text := 'true';
  payload jsonb;
begin
  case module_name
    when 'Students' then
      relation := 'students';
      joins := 'left join public.departments d on d.id=r.department_id';
      projection := 'to_jsonb(r)||jsonb_build_object(''_department'',d.name)';
      label := 'r.name';
      searchable := 'r.name,d.name,r.cgpa,r.graduation_year';
    when 'Departments' then
      relation := 'departments'; label := 'r.name'; searchable := 'r.name,r.code';
    when 'Companies' then
      relation := 'companies'; label := 'r.name'; searchable := 'r.name,r.industry,r.website';
    when 'Jobs' then
      relation := 'jobs';
      joins := 'left join public.companies c on c.id=r.company_id
        left join public.eligibility_rules e on e.job_id=r.id
        left join public.departments d on d.id=e.department_id';
      projection := 'to_jsonb(r)||jsonb_build_object(''_company'',c.name,''_department'',d.name,''_rule'',to_jsonb(e),
        ''_applied'',exists(select 1 from public.applications a where a.job_id=r.id))';
      label := 'r.title'; searchable := 'r.title,c.name,r.location,to_char(r.closes_at,''DD Mon YYYY''),r.state';
    when 'Applications' then
      relation := 'applications'; default_order := 'sort_date desc,id';
      restriction := '($2='''' or r.status::text=$2)';
      joins := 'left join public.students s on s.id=r.student_id
        left join public.departments d on d.id=s.department_id
        left join public.jobs j on j.id=r.job_id left join public.companies c on c.id=j.company_id
        left join public.offers o on o.application_id=r.id';
      projection := 'to_jsonb(r)||jsonb_build_object(''_student'',s.name,''_job'',j.title,''_company'',c.name,
        ''_candidate'',case when s.id is not null then to_jsonb(s)||jsonb_build_object(''_department'',d.name) end,
        ''_offer_issued'',o.id is not null)';
      label := 's.name'; searchable := 's.name,j.title,c.name,to_char(r.created_at,''DD Mon YYYY''),r.status';
    when 'Interviews', 'Offers' then
      relation := case module_name when 'Interviews' then 'interviews' else 'offers' end;
      joins := 'left join public.applications a on a.id=r.application_id left join public.students s on s.id=a.student_id
        left join public.jobs j on j.id=a.job_id';
      projection := 'to_jsonb(r)||jsonb_build_object(''_student'',s.name,''_job'',j.title)';
      label := 's.name';
      if module_name='Interviews' then
        default_order := 'sort_date,id';
        searchable := 's.name,j.title,to_char(r.scheduled_at,''DD Mon YYYY HH24:MI''),r.mode,r.venue';
      else
        searchable := 's.name,j.title,r.package,to_char(r.respond_by,''DD Mon YYYY''),r.status';
      end if;
    when 'Notifications' then
      relation := 'notifications'; label := 'r.message'; default_order := 'sort_date desc,id';
      searchable := 'r.message,to_char(r.created_at,''DD Mon YYYY''),case when r.read_at is null then ''Unread'' else ''Read'' end';
      restriction := '($2='''' or ($2=''unread'' and r.read_at is null)
        or ($2=''registration'' and r.event_key like ''registration:%'')
        or ($2=''workspace'' and coalesce(r.event_key,'''') not like ''registration:%''))';
    else raise exception using errcode='22023', message='Choose a workspace record module.';
  end case;

  if sort_order='asc' then default_order := 'sort_label asc nulls last,id';
  elsif sort_order='desc' then default_order := 'sort_label desc nulls last,id'; end if;

  execute format($query$
    with matches as (
      select r.id,%s as payload,lower(%s) as sort_label,
        %s as sort_date
      from public.%I r %s
      where r.organization_id=(select avreniq_private.org()) and %s
        and (strpos(lower(concat_ws(' ',%s)),lower(left(btrim($1),200)))>0)
    ), total as (select count(*) as n from matches), paged as (
      select matches.*,row_number() over (order by %s) as row_index from matches
      order by %s offset (select least(greatest($3,0),greatest(((n-1)/25)*25,0)) from total) limit 25
    )
    select jsonb_build_object('rows',coalesce((select jsonb_agg(payload order by row_index) from paged),'[]'::jsonb),
      'total',(select n from total),
      'selected',(select %s from public.%I r %s where r.id=$4 and r.organization_id=(select avreniq_private.org())))
  $query$,projection,label,case relation when 'interviews' then 'r.scheduled_at'
    when 'departments' then 'null::timestamptz' when 'companies' then 'null::timestamptz' else 'r.created_at' end,
    relation,joins,restriction,searchable,default_order,default_order,projection,relation,joins)
  into payload using coalesce(search_text,''),coalesce(stage_filter,''),coalesce(page_offset,0),selected_id;
  return payload;
end $$;

create function public.workspace_overview(report_only boolean default false) returns jsonb
language sql stable security invoker set search_path='' as $$
  with authorized_applications as (
    select a.* from public.applications a where organization_id=(select avreniq_private.org())
  ), stages as (
    select count(*) as total,count(*) filter (where status in ('Applied','Under Review')) as reviewing,
      count(*) filter (where status='Shortlisted') as shortlisted,count(*) filter (where status='Interview Scheduled') as interviewing,
      count(*) filter (where status in ('Selected','Offer Accepted')) as selected,
      count(*) filter (where status in ('Rejected','Offer Declined')) as rejected,
      count(*) filter (where status='Offer Accepted') as accepted_offers,
      count(distinct student_id) filter (where status='Offer Accepted') as placed
    from authorized_applications
  ), months as (
    select m,count(a.id) as applications,count(a.id) filter (where a.status not in ('Applied','Under Review','Rejected')) as advanced
    from generate_series(date_trunc('month',now())-interval '5 months',date_trunc('month',now()),interval '1 month') m
    left join authorized_applications a on a.created_at>=m and a.created_at<m+interval '1 month' group by m
  ), recent as (
    select a.id,a.status,a.created_at,s.name as "_student",j.title as "_job",c.name as "_company"
    from authorized_applications a left join public.students s on s.id=a.student_id
    left join public.jobs j on j.id=a.job_id left join public.companies c on c.id=j.company_id
    order by a.created_at desc,a.id limit 5
  ), placed_students as (
    select distinct student_id from authorized_applications where status='Offer Accepted'
  ), department_report as (
    select d.name,count(s.id) as total,count(p.student_id) as placed,
      coalesce(round(100.0*count(p.student_id)/nullif(count(s.id),0)),0) as rate
    from public.departments d left join public.students s on s.department_id=d.id
    left join placed_students p on p.student_id=s.id
    where d.organization_id=(select avreniq_private.org()) group by d.id,d.name
  )
  select case when report_only then jsonb_build_object('report',
    case when (select avreniq_private.role()) in ('admin','officer')
      then coalesce((select jsonb_agg(to_jsonb(department_report) order by name) from department_report),'[]'::jsonb)
      else '[]'::jsonb end)
  else jsonb_build_object(
    'students',(select count(*) from public.students where organization_id=(select avreniq_private.org())),
    'active',(select count(*) from public.jobs where organization_id=(select avreniq_private.org()) and state='Open' and closes_at>now()),
    'upcoming',(select count(*) from public.interviews where organization_id=(select avreniq_private.org()) and scheduled_at>now()),
    'placed',stages.placed,'acceptedOffers',stages.accepted_offers,'applications',stages.total,
    'recent',coalesce((select jsonb_agg(to_jsonb(recent) order by created_at desc,id) from recent),'[]'::jsonb),
    'trend',(select jsonb_agg(jsonb_build_object('month',to_char(m,'Mon'),'applications',applications,'advanced',advanced) order by m) from months),
    'chartMax',(select greatest(4,ceil(max(greatest(applications,advanced))/4.0)*4) from months),
    'pipeline',jsonb_build_array(jsonb_build_array('New / reviewing',stages.reviewing,'blue'),
      jsonb_build_array('Shortlisted',stages.shortlisted,'purple'),jsonb_build_array('Interview scheduled',stages.interviewing,'amber'),
      jsonb_build_array('Selected / accepted',stages.selected,'green'),jsonb_build_array('Rejected / declined',stages.rejected,'red'))) end
  from stages
$$;

revoke all on function public.workspace_page(text,text,text,text,integer,uuid),public.workspace_overview(boolean)
  from public, anon, authenticated, service_role;

grant execute on function public.workspace_page(text,text,text,text,integer,uuid), public.workspace_overview(boolean) to authenticated;

commit;
