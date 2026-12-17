begin;

create index eligibility_rules_department on public.eligibility_rules (organization_id, department_id);

create index recruiters_company on public.recruiters (organization_id, company_id);

create function public.delete_workspace_reference(module_name text, record_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  actor public.profiles%rowtype;
  removed uuid;
begin
  select * into actor from public.profiles where id=auth.uid() for share;
  if not found or actor.role <> 'admin' then
    raise exception using errcode='42501', message='Only college administrators can delete reference records.';
  end if;

  case module_name
    when 'Departments' then
      delete from public.departments where id=record_id and organization_id=actor.organization_id returning id into removed;
    when 'Companies' then
      delete from public.companies where id=record_id and organization_id=actor.organization_id returning id into removed;
    else
      raise exception using errcode='22023', message='Choose a department or company.';
  end case;
  if removed is null then
    raise exception using errcode='42501', message='Record is unavailable.';
  end if;
  return removed;
exception when foreign_key_violation then
  -- The foreign keys also protect against a dependency created at the same time.
  raise exception using errcode='22023', message='This record is in use and cannot be deleted.';
end $$;

revoke all on function public.delete_workspace_reference(text,uuid) from public, anon, authenticated, service_role;

grant execute on function public.delete_workspace_reference(text,uuid) to authenticated;

commit;
