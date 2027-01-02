-- Supabase look-alike for a plain local Postgres (15 or newer).
-- Test-only. Never apply this to a real Supabase project: Supabase
-- already has every object below.
--
-- It provides: roles anon, authenticated, service_role, authenticator;
-- schemas auth, storage, extensions; auth.users; auth.mfa_factors and
-- auth.mfa_challenges (the
-- authenticator apps a login has set up); the role supabase_auth_admin
-- (Supabase Auth runs its hooks as it); auth.uid(); auth.jwt();
-- pgcrypto in schema extensions; minimal storage.buckets (with the real
-- limit columns file_size_limit and allowed_mime_types) and
-- storage.objects with RLS on; Supabase-style default privileges.
--
-- It also creates ptc_migrator, a NON-superuser role that the test
-- runner uses to apply the migrations. That proves the migrations do
-- not need superuser rights, as on Supabase where they run as postgres
-- (which is not a superuser there).

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator login noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_storage_admin') then
    create role supabase_storage_admin nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    create role supabase_auth_admin nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'ptc_migrator') then
    create role ptc_migrator login nosuperuser nocreatedb nocreaterole;
  end if;
end
$$;

grant anon, authenticated, service_role to authenticator;
-- On Supabase, postgres can manage policies on storage.objects.
grant supabase_storage_admin to ptc_migrator;

-- The migration role may create schemas and objects in this database.
do $$
begin
  execute format('grant create, connect, temporary on database %I to ptc_migrator', current_database());
end
$$;
grant all on schema public to ptc_migrator;
grant usage on schema public to anon, authenticated, service_role, supabase_auth_admin;

-- Supabase default privileges: everything a migration role creates in
-- public is granted to the API roles unless the migration revokes it.
-- The migrations must therefore revoke explicitly; the tests prove it.
alter default privileges for role ptc_migrator in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges for role ptc_migrator in schema public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges for role ptc_migrator in schema public
  grant all on functions to anon, authenticated, service_role;

-- extensions schema with pgcrypto
create schema if not exists extensions;
grant usage on schema extensions to anon, authenticated, service_role, ptc_migrator;
create extension if not exists pgcrypto with schema extensions;

-- auth schema
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role, ptc_migrator;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  email_confirmed_at timestamptz
);
grant select, references on auth.users to ptc_migrator;
grant select on auth.users to service_role;

-- Authenticator apps (and other second steps) per login, as Supabase
-- Auth keeps them. Only the columns the migrations read. status and
-- factor_type are enums on Supabase too.
do $$
begin
  if not exists (select 1 from pg_type t join pg_namespace s on s.oid = t.typnamespace
                  where s.nspname = 'auth' and t.typname = 'factor_type') then
    create type auth.factor_type as enum ('totp', 'webauthn', 'phone');
  end if;
  if not exists (select 1 from pg_type t join pg_namespace s on s.oid = t.typnamespace
                  where s.nspname = 'auth' and t.typname = 'factor_status') then
    create type auth.factor_status as enum ('unverified', 'verified');
  end if;
end
$$;

create table if not exists auth.mfa_factors (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  status      auth.factor_status not null,
  factor_type auth.factor_type not null,
  created_at  timestamptz not null default now()
);
grant select on auth.mfa_factors to ptc_migrator;
-- As on Supabase: row level security is on for the auth tables the
-- migrations read here, with no policies, and the migration role reads
-- them because it bypasses row level security (it is still not a
-- superuser).
alter table auth.mfa_factors enable row level security;

-- Code checks per app, as Supabase Auth keeps them: verified_at is set
-- when a code is accepted.
create table if not exists auth.mfa_challenges (
  id          uuid primary key default gen_random_uuid(),
  factor_id   uuid not null references auth.mfa_factors (id) on delete cascade,
  created_at  timestamptz not null default now(),
  verified_at timestamptz,
  ip_address  inet
);
grant select on auth.mfa_challenges to ptc_migrator;
alter table auth.mfa_challenges enable row level security;
alter role ptc_migrator bypassrls;

create or replace function auth.jwt() returns jsonb
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb
$$;

create or replace function auth.uid() returns uuid
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

create or replace function auth.role() returns text
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )::text
$$;

grant execute on function auth.jwt(), auth.uid(), auth.role()
  to anon, authenticated, service_role, ptc_migrator;

-- storage schema (minimal)
create schema if not exists storage authorization supabase_storage_admin;
grant usage on schema storage to anon, authenticated, service_role, ptc_migrator;

create table if not exists storage.buckets (
  id text primary key,
  name text not null unique,
  owner uuid,
  public boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  file_size_limit bigint,
  allowed_mime_types text[]
);
alter table storage.buckets owner to supabase_storage_admin;

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  metadata jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (bucket_id, name)
);
alter table storage.objects owner to supabase_storage_admin;

alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;

grant all on storage.buckets to anon, authenticated, service_role, ptc_migrator;
grant all on storage.objects to anon, authenticated, service_role, ptc_migrator;
