-- Small local stand-in for the Auth and Storage database contracts.
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
create schema storage;
create table auth.users (id uuid primary key,email text unique,email_confirmed_at timestamptz default now(),confirmation_sent_at timestamptz default now(),raw_user_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth,storage to authenticated;
create table storage.buckets (
  id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),name text, unique (bucket_id,name)
);
alter table storage.objects enable row level security;
grant select,insert,update on storage.objects to authenticated;

