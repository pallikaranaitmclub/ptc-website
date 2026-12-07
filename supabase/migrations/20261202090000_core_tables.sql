-- PTC website: core tables.
-- Times are timestamptz (stored in UTC). Every table is locked as soon as
-- it is created: no rights for anon or authenticated, and RLS on. The
-- admin policies come in the next migration, so until then the API
-- roles can do nothing at all.

create schema if not exists private;
revoke all on schema private from public;
comment on schema private is 'Not exposed through the API. Secrets, rate limits, helper functions.';

-- Supabase grants the API roles every right on new objects in public.
-- Turn that off for the role running these migrations BEFORE any table
-- exists, so nothing is open even for a moment and later migrations
-- cannot expose something by forgetting a revoke.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;

-- Keeps updated_at current on every update.
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;
revoke all on function private.set_updated_at() from public;

-- Storage paths are written as '<bucket>/<object name>'. Every stored
-- path is checked: a known bucket, then one or more non-empty segments
-- with no '/' at the start, no backslash and no '..' anywhere.

create table public.site_settings (
  key         text primary key check (key ~ '^[a-z0-9_.-]{1,64}$'),
  value       jsonb not null default 'null'::jsonb,
  is_public   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
revoke all on table public.site_settings from public, anon, authenticated;
alter table public.site_settings enable row level security;

create table public.people (
  id               uuid primary key default gen_random_uuid(),
  full_name        text not null check (char_length(btrim(full_name)) between 1 and 100),
  bio              text check (char_length(bio) <= 2000),
  photo_path       text check (photo_path ~ '^(public-media|private-media)(/[^/\\]+)+$' and strpos(photo_path, '..') = 0
                        and char_length(photo_path) <= 500),
  phone            text check (char_length(phone) <= 20),
  email            text check (char_length(email) <= 254),
  consent_profile  boolean not null default false,
  consent_photo    boolean not null default false,
  consent_phone    boolean not null default false,
  consent_email    boolean not null default false,
  kind             text not null default 'member' check (kind in ('member', 'alumni', 'guest_of_honour')),
  auth_user_id     uuid unique references auth.users (id) on delete set null, -- reserved for phase 2 member login
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- the path may name public-media only while photo consent is on; the
  -- storage migration keeps the file itself in step with the row
  constraint people_public_photo_needs_consent
    check (photo_path is null or photo_path like 'private-media/%' or consent_photo)
);
revoke all on table public.people from public, anon, authenticated;
alter table public.people enable row level security;
create index people_public_idx on public.people (full_name) where consent_profile;

create table public.admin_users (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  added_by    uuid references auth.users (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
revoke all on table public.admin_users from public, anon, authenticated;
alter table public.admin_users enable row level security;
create index admin_users_added_by_idx on public.admin_users (added_by);

create table public.officer_terms (
  id          uuid primary key default gen_random_uuid(),
  person_id   uuid not null references public.people (id) on delete cascade,
  role        text not null check (char_length(btrim(role)) between 1 and 100),
  term_label  text not null check (term_label ~ '^[0-9]{4}-[0-9]{2}$'),
  starts_on   date,
  ends_on     date,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
revoke all on table public.officer_terms from public, anon, authenticated;
alter table public.officer_terms enable row level security;
create index officer_terms_person_idx on public.officer_terms (person_id);
create index officer_terms_term_idx on public.officer_terms (term_label, sort_order);

create table public.meetings (
  id              uuid primary key default gen_random_uuid(),
  number          integer not null unique check (number > 0),
  title           text not null check (char_length(btrim(title)) between 1 and 200),
  theme           text check (char_length(theme) <= 200),
  starts_at       timestamptz not null,
  ends_at         timestamptz,
  status          text not null default 'draft' check (status in ('draft', 'published')),
  kind            text not null default 'regular' check (kind in ('regular', 'milestone', 'contest')),
  agenda          jsonb not null default '[]'::jsonb,
  recap           text check (char_length(recap) <= 10000),
  venue_override  text check (char_length(venue_override) <= 300),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);
revoke all on table public.meetings from public, anon, authenticated;
alter table public.meetings enable row level security;
create index meetings_published_idx on public.meetings (starts_at) where status = 'published';

create table public.meeting_guests (
  id          uuid primary key default gen_random_uuid(),
  meeting_id  uuid not null references public.meetings (id) on delete cascade,
  person_id   uuid not null references public.people (id) on delete cascade,
  role_label  text not null default 'Chief Guest' check (char_length(btrim(role_label)) between 1 and 100),
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (meeting_id, person_id)
);
revoke all on table public.meeting_guests from public, anon, authenticated;
alter table public.meeting_guests enable row level security;
create index meeting_guests_person_idx on public.meeting_guests (person_id);

create table public.awards (
  id          uuid primary key default gen_random_uuid(),
  person_id   uuid not null references public.people (id) on delete cascade,
  meeting_id  uuid references public.meetings (id) on delete set null,
  category    text not null check (category in ('meeting_award', 'contest', 'pathways')),
  title       text not null check (char_length(btrim(title)) between 1 and 200),
  awarded_on  date not null,
  published   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
revoke all on table public.awards from public, anon, authenticated;
alter table public.awards enable row level security;
create index awards_person_idx on public.awards (person_id);
create index awards_meeting_idx on public.awards (meeting_id);

create table public.photos (
  id                 uuid primary key default gen_random_uuid(),
  meeting_id         uuid references public.meetings (id) on delete set null,
  storage_path       text not null unique
                     check (storage_path ~ '^(public-media|private-media)(/[^/\\]+)+$' and strpos(storage_path, '..') = 0
                        and char_length(storage_path) <= 500),
  caption            text check (char_length(caption) <= 300),
  alt_text           text check (char_length(alt_text) <= 300),
  consent_confirmed  boolean not null default false,
  published          boolean not null default false,
  sort_order         integer not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  -- the path may name public-media only with confirmed consent; the
  -- storage migration keeps the file itself in step with the row
  constraint photos_public_needs_consent
    check (storage_path like 'private-media/%' or consent_confirmed)
);
revoke all on table public.photos from public, anon, authenticated;
alter table public.photos enable row level security;
create index photos_meeting_idx on public.photos (meeting_id);

create table public.milestones (
  id           uuid primary key default gen_random_uuid(),
  happened_on  date not null,
  title        text not null check (char_length(btrim(title)) between 1 and 200),
  body         text check (char_length(body) <= 2000),
  kind         text not null default 'other' check (char_length(btrim(kind)) between 1 and 50),
  meeting_id   uuid references public.meetings (id) on delete set null,
  photo_id     uuid references public.photos (id) on delete set null,
  published    boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
revoke all on table public.milestones from public, anon, authenticated;
alter table public.milestones enable row level security;
create index milestones_meeting_idx on public.milestones (meeting_id);
create index milestones_photo_idx on public.milestones (photo_id);

create table public.testimonials (
  id          uuid primary key default gen_random_uuid(),
  person_id   uuid not null references public.people (id) on delete cascade,
  quote       text not null check (char_length(btrim(quote)) between 1 and 1000),
  consent     boolean not null default false,
  published   boolean not null default false,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
revoke all on table public.testimonials from public, anon, authenticated;
alter table public.testimonials enable row level security;
create index testimonials_person_idx on public.testimonials (person_id);

create table public.newsletters (
  id            uuid primary key default gen_random_uuid(),
  issue_number  integer not null unique check (issue_number > 0),
  title         text not null check (char_length(btrim(title)) between 1 and 200),
  published_on  date,
  pdf_path      text check (pdf_path ~ '^(public-media|private-media)(/[^/\\]+)+$' and strpos(pdf_path, '..') = 0
                        and char_length(pdf_path) <= 500),
  cover_path    text check (cover_path ~ '^(public-media|private-media)(/[^/\\]+)+$' and strpos(cover_path, '..') = 0
                        and char_length(cover_path) <= 500),
  published     boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
revoke all on table public.newsletters from public, anon, authenticated;
alter table public.newsletters enable row level security;

create table public.faqs (
  id          uuid primary key default gen_random_uuid(),
  question    text not null check (char_length(btrim(question)) between 1 and 300),
  answer      text not null check (char_length(btrim(answer)) between 1 and 2000),
  sort_order  integer not null default 0,
  published   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
revoke all on table public.faqs from public, anon, authenticated;
alter table public.faqs enable row level security;

create table public.guestbook_entries (
  id            uuid primary key default gen_random_uuid(),
  display_name  text not null check (char_length(btrim(display_name)) between 1 and 100),
  message       text not null check (char_length(btrim(message)) between 1 and 300),
  relation      text check (char_length(relation) <= 100),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by   uuid references auth.users (id) on delete set null,
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
revoke all on table public.guestbook_entries from public, anon, authenticated;
alter table public.guestbook_entries enable row level security;
create index guestbook_approved_idx on public.guestbook_entries (created_at desc) where status = 'approved';
create index guestbook_status_idx on public.guestbook_entries (status, created_at);
create index guestbook_reviewed_by_idx on public.guestbook_entries (reviewed_by);

create table public.guest_registrations (
  id            uuid primary key default gen_random_uuid(),
  full_name     text not null check (char_length(btrim(full_name)) between 1 and 100),
  phone         text not null check (char_length(phone) between 1 and 20),
  email         text check (char_length(email) <= 254),
  visit_date    date not null,
  heard_from    text check (char_length(heard_from) <= 100),
  consent_at    timestamptz not null,
  alert_status  text not null default 'pending' check (alert_status in ('pending', 'sent', 'failed')),
  handled       boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
revoke all on table public.guest_registrations from public, anon, authenticated;
alter table public.guest_registrations enable row level security;
create index guest_registrations_created_idx on public.guest_registrations (created_at);
create index guest_registrations_open_idx on public.guest_registrations (visit_date) where not handled;

create table public.rsvps (
  id             uuid primary key default gen_random_uuid(),
  meeting_id     uuid not null references public.meetings (id) on delete cascade,
  full_name      text not null check (char_length(btrim(full_name)) between 1 and 100),
  phone          text not null check (char_length(phone) between 1 and 20),
  email          text check (char_length(email) <= 254),
  attendee_type  text not null check (attendee_type in ('member', 'guest')),
  party_size     integer not null check (party_size between 1 and 10),
  consent_at     timestamptz not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
revoke all on table public.rsvps from public, anon, authenticated;
alter table public.rsvps enable row level security;
create index rsvps_meeting_idx on public.rsvps (meeting_id);

create table public.contact_messages (
  id            uuid primary key default gen_random_uuid(),
  full_name     text not null check (char_length(btrim(full_name)) between 1 and 100),
  email         text check (char_length(email) <= 254),
  phone         text check (char_length(phone) <= 20),
  message       text not null check (char_length(btrim(message)) between 1 and 1000),
  consent_at    timestamptz not null,
  alert_status  text not null default 'pending' check (alert_status in ('pending', 'sent', 'failed')),
  handled       boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
revoke all on table public.contact_messages from public, anon, authenticated;
alter table public.contact_messages enable row level security;
create index contact_messages_created_idx on public.contact_messages (created_at);
create index contact_messages_open_idx on public.contact_messages (created_at) where not handled;

-- Written only by triggers. Holds column names, never values.
create table public.audit_log (
  id               uuid primary key default gen_random_uuid(),
  actor            uuid,   -- auth.uid() of the admin; null for doors and maintenance jobs
  table_name       text not null,
  row_id           text,
  action           text not null check (action in ('insert', 'update', 'delete')),
  changed_columns  text[] not null default '{}',
  at               timestamptz not null default now()
);
revoke all on table public.audit_log from public, anon, authenticated;
alter table public.audit_log enable row level security;
create index audit_log_row_idx on public.audit_log (table_name, row_id);
create index audit_log_at_idx on public.audit_log (at);
create index audit_log_actor_idx on public.audit_log (actor);

-- Not exposed: rate limits for the public forms and the gate secret hash.
create table private.form_rate_limits (
  id          bigint generated always as identity primary key,
  form        text not null check (form in ('guest_registration', 'rsvp', 'guestbook', 'contact')),
  ip_hash     text not null check (char_length(ip_hash) between 1 and 128),
  created_at  timestamptz not null default now()
);
revoke all on table private.form_rate_limits from public, anon, authenticated;
alter table private.form_rate_limits enable row level security;
create index form_rate_limits_lookup_idx on private.form_rate_limits (form, ip_hash, created_at);
create index form_rate_limits_created_idx on private.form_rate_limits (created_at);

create table private.app_secrets (
  name         text primary key,
  secret_hash  text not null check (secret_hash ~ '^[0-9a-f]{64}$'),  -- sha256 hex, never the secret
  updated_at   timestamptz not null default now()
);
revoke all on table private.app_secrets from public, anon, authenticated;
alter table private.app_secrets enable row level security;

-- updated_at triggers
do $$
declare t text;
begin
  foreach t in array array[
    'site_settings', 'people', 'officer_terms', 'meetings', 'meeting_guests', 'awards',
    'photos', 'milestones', 'testimonials', 'newsletters', 'faqs', 'guestbook_entries',
    'guest_registrations', 'rsvps', 'contact_messages'] loop
    execute format(
      'create trigger set_updated_at before update on public.%I
         for each row execute function private.set_updated_at()', t);
  end loop;
end;
$$;
create trigger set_updated_at before update on private.app_secrets
  for each row execute function private.set_updated_at();
