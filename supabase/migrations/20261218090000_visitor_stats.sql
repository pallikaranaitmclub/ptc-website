-- PTC website: site visitor stats.
-- Spec "Site visitor stats" (approved 17 Dec 2026). ExCom admins see how many
-- people visit the public site, which pages, where they came from, and how
-- many go on to register, write or RSVP. No outside service, no cookies.
--
--   public.site_visits: one row per public page view (kind 'view') or per
--     saved form (kind 'guest_registration', 'contact', 'rsvp').
--     visitor_code is a daily code the server makes from the visitor's IP,
--     user agent and a key that changes every India day (32 hex
--     characters): it counts unique visitors per day and cannot link a
--     visitor across days. No IP address and no user agent is stored.
--     path has no query string; referrer_host is a host only; source is the
--     group (utm_source wins over the referrer), null for a click inside
--     the site. Times are UTC; days are India dates.
--
--   public.record_site_visit(...): the only way in. Granted to anon and
--     guarded by the forms' gate secret, so only the Next.js server calls
--     it (src/app/api/visit/route.ts, and the form pipelines for
--     conversions). Checks every value (PT400 invalid_input, detail = the
--     field) and allows 120 page views an hour per visitor code and 600 an
--     hour per IP code (PT429 rate_limited); conversions are not limited
--     (the forms limit those). The IP code is a second daily code, from
--     the visitor's IP alone (src/lib/visits/visitor-code.ts), so one IP
--     cannot get round the first limit by changing its user agent. It is
--     kept only in private.form_rate_limits (form 'site_visit'), which the
--     retention job clears after a day, never with the visits.
--
--   public.admin_visitor_stats(p_from date, p_to date): the sums for
--     /admin/visitors, from one India date to another (both included, at
--     most 370 days). Runs with the caller's rights, so RLS applies, and
--     refuses anyone who is not an admin (42501 not_allowed). Unique
--     visitors are the sum of each day's distinct codes.
--
-- RLS: admins read (admin_select); nobody inserts, edits or deletes through
-- the API. Not audited: it is a log, not something admins change.
-- Retention (private.run_retention, replaced in place): rows older than 13
-- months are deleted by the existing daily job.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: every step checks what is already there.

set local lock_timeout = '3s';

-- Table -------------------------------------------------------------------

create table if not exists public.site_visits (
  id             bigint generated always as identity primary key,
  occurred_at    timestamptz not null default now(),
  kind           text not null
                 constraint site_visits_kind_check check (kind in ('view', 'guest_registration', 'contact', 'rsvp')),
  visitor_code   text not null
                 constraint site_visits_visitor_code_check check (visitor_code ~ '^[0-9a-f]{32}$'),
  path           text
                 constraint site_visits_path_check
                 check (char_length(path) <= 300 and path ~ '^/[^?#[:space:][:cntrl:]]*$'),
  referrer_host  text
                 constraint site_visits_referrer_host_check
                 check (char_length(referrer_host) <= 253 and referrer_host ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$'),
  source         text
                 constraint site_visits_source_check
                 check (source in ('whatsapp', 'google', 'linkedin', 'instagram', 'facebook', 'direct', 'other')),
  utm_source     text
                 constraint site_visits_utm_source_check
                 check (char_length(utm_source) between 1 and 100 and utm_source !~ '[[:cntrl:]\u200b-\u200f\u202a-\u202e\u2066-\u2069]'),
  utm_medium     text
                 constraint site_visits_utm_medium_check
                 check (char_length(utm_medium) between 1 and 100 and utm_medium !~ '[[:cntrl:]\u200b-\u200f\u202a-\u202e\u2066-\u2069]'),
  utm_campaign   text
                 constraint site_visits_utm_campaign_check
                 check (char_length(utm_campaign) between 1 and 100 and utm_campaign !~ '[[:cntrl:]\u200b-\u200f\u202a-\u202e\u2066-\u2069]'),
  device         text
                 constraint site_visits_device_check check (device in ('phone', 'tablet', 'desktop')),
  country        text
                 constraint site_visits_country_check check (country ~ '^[A-Z]{2}$'),
  constraint site_visits_view_has_path check (kind <> 'view' or path is not null)
);

revoke all on table public.site_visits from public, anon, authenticated;
alter table public.site_visits enable row level security;
grant select on table public.site_visits to authenticated;
drop policy if exists admin_select on public.site_visits;
create policy admin_select on public.site_visits for select to authenticated
  using ((select public.is_admin()));

-- Time-range reads (admin_visitor_stats) and the per-code rate limit.
create index if not exists site_visits_occurred_at_idx on public.site_visits (occurred_at);
create index if not exists site_visits_code_time_idx on public.site_visits (visitor_code, occurred_at);

comment on table public.site_visits is
  'Public page views and form conversions. A daily visitor code, never an IP address or user agent. Admins read only. Kept 13 months.';
comment on column public.site_visits.visitor_code is
  'Daily code from IP, user agent and a key that changes every India day. Counts unique visitors per day; cannot link days.';
comment on column public.site_visits.source is
  'whatsapp, google, linkedin, instagram, facebook, direct or other; null for a click inside the site.';

-- Per-IP limit: the forms' rate-limit table, with one more form name. -------

alter table private.form_rate_limits drop constraint if exists form_rate_limits_form_check;
alter table private.form_rate_limits add constraint form_rate_limits_form_check
  check (form in ('guest_registration', 'rsvp', 'guestbook', 'contact', 'site_visit'));

-- Write door ----------------------------------------------------------------

create or replace function public.record_site_visit(
  p_gate_secret text, p_kind text, p_visitor_code text, p_path text, p_referrer_host text,
  p_source text, p_utm_source text, p_utm_medium text, p_utm_campaign text, p_device text, p_country text,
  p_ip_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_utm text;
begin
  perform private.check_gate(p_gate_secret);
  if p_kind is null or p_kind not in ('view', 'guest_registration', 'contact', 'rsvp') then
    perform private.invalid('kind', 'unknown kind');
  end if;
  if p_visitor_code is null or p_visitor_code !~ '^[0-9a-f]{32}$' then
    perform private.invalid('visitor_code', 'must be 32 hex characters');
  end if;
  if (p_kind = 'view' and p_path is null)
     or (p_path is not null and (pg_catalog.char_length(p_path) > 300 or p_path !~ '^/[^?#[:space:][:cntrl:]]*$')) then
    perform private.invalid('path', 'a path from / with no query string, up to 300 characters');
  end if;
  if p_referrer_host is not null
     and (pg_catalog.char_length(p_referrer_host) > 253 or p_referrer_host !~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$') then
    perform private.invalid('referrer_host', 'a host name only');
  end if;
  if p_source is not null and p_source not in ('whatsapp', 'google', 'linkedin', 'instagram', 'facebook', 'direct', 'other') then
    perform private.invalid('source', 'unknown source group');
  end if;
  foreach v_utm in array array[p_utm_source, p_utm_medium, p_utm_campaign] loop
    if v_utm is not null
       and (pg_catalog.char_length(v_utm) not between 1 and 100
            or v_utm ~ '[[:cntrl:]\u200b-\u200f\u202a-\u202e\u2066-\u2069]') then
      perform private.invalid('utm', 'up to 100 characters, no control characters');
    end if;
  end loop;
  if p_device is not null and p_device not in ('phone', 'tablet', 'desktop') then
    perform private.invalid('device', 'phone, tablet or desktop');
  end if;
  if p_country is not null and p_country !~ '^[A-Z]{2}$' then
    perform private.invalid('country', 'two capital letters');
  end if;
  if (p_kind = 'view' and p_ip_code is null) or (p_ip_code is not null and p_ip_code !~ '^[0-9a-f]{32}$') then
    perform private.invalid('ip_code', 'must be 32 hex characters; required for a page view');
  end if;

  if p_kind = 'view' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('ptc.visit.' || p_visitor_code));
    if (select pg_catalog.count(*) from public.site_visits v
         where v.visitor_code = p_visitor_code and v.kind = 'view'
           and v.occurred_at > pg_catalog.now() - interval '1 hour') >= 120 then
      raise exception 'rate_limited' using errcode = 'PT429';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('ptc.rate.site_visit.' || p_ip_code));
    if (select pg_catalog.count(*) from private.form_rate_limits r
         where r.form = 'site_visit' and r.ip_hash = p_ip_code
           and r.created_at > pg_catalog.now() - interval '1 hour') >= 600 then
      raise exception 'rate_limited' using errcode = 'PT429';
    end if;
    insert into private.form_rate_limits (form, ip_hash) values ('site_visit', p_ip_code);
  end if;

  insert into public.site_visits (kind, visitor_code, path, referrer_host, source, utm_source, utm_medium, utm_campaign, device, country)
  values (p_kind, p_visitor_code, p_path, p_referrer_host, p_source, p_utm_source, p_utm_medium, p_utm_campaign, p_device, p_country);
  return true;
end;
$$;
revoke all on function public.record_site_visit(text, text, text, text, text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_site_visit(text, text, text, text, text, text, text, text, text, text, text, text) to anon, authenticated, service_role;

-- Admin reader --------------------------------------------------------------

create or replace function public.admin_visitor_stats(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not coalesce((select public.is_admin()), false) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 369 then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'range';
  end if;

  with v as (
    select (s.occurred_at at time zone 'Asia/Kolkata')::date as day, s.kind, s.visitor_code,
           s.path, s.source, s.utm_campaign, s.device, s.country
      from public.site_visits s
     where s.occurred_at >= (p_from::timestamp at time zone 'Asia/Kolkata')
       and s.occurred_at < ((p_to + 1)::timestamp at time zone 'Asia/Kolkata')
  ),
  views as (select * from v where v.kind = 'view'),
  per_day as (
    select views.day, pg_catalog.count(*) as views, pg_catalog.count(distinct views.visitor_code) as uniques
      from views group by views.day
  ),
  dims as (
    select d.dim, d.key, pg_catalog.count(*) as views,
           pg_catalog.count(distinct (views.day, views.visitor_code)) as uniques
      from views
     cross join lateral (values ('pages', views.path), ('sources', views.source), ('campaigns', views.utm_campaign),
                                ('devices', views.device), ('countries', views.country)) as d(dim, key)
     where d.key is not null
     group by d.dim, d.key
  ),
  ranked as (
    select dims.*, pg_catalog.row_number() over (partition by dims.dim order by dims.views desc, dims.key) as rn
      from dims
  ),
  tables as (
    select r.dim, pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('key', r.key, 'views', r.views, 'uniques', r.uniques)
                                       order by r.views desc, r.key) as rows
      from ranked r where r.rn <= 10 group by r.dim
  )
  select pg_catalog.jsonb_build_object(
           'views', (select pg_catalog.count(*) from views),
           'uniques', (select coalesce(pg_catalog.sum(per_day.uniques), 0) from per_day),
           'conversions', pg_catalog.jsonb_build_object(
             'guest_registration', (select pg_catalog.count(*) from v where v.kind = 'guest_registration'),
             'contact', (select pg_catalog.count(*) from v where v.kind = 'contact'),
             'rsvp', (select pg_catalog.count(*) from v where v.kind = 'rsvp')),
           'daily', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                              'day', g.day::date, 'views', coalesce(per_day.views, 0), 'uniques', coalesce(per_day.uniques, 0))
                            order by g.day)
                       from pg_catalog.generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') as g(day)
                       left join per_day on per_day.day = g.day::date),
           'pages', coalesce((select t.rows from tables t where t.dim = 'pages'), '[]'::jsonb),
           'sources', coalesce((select t.rows from tables t where t.dim = 'sources'), '[]'::jsonb),
           'campaigns', coalesce((select t.rows from tables t where t.dim = 'campaigns'), '[]'::jsonb),
           'devices', coalesce((select t.rows from tables t where t.dim = 'devices'), '[]'::jsonb),
           'countries', coalesce((select t.rows from tables t where t.dim = 'countries'), '[]'::jsonb))
    into v_result;
  return v_result;
end;
$$;
revoke all on function public.admin_visitor_stats(date, date) from public, anon, authenticated;
grant execute on function public.admin_visitor_stats(date, date) to authenticated, service_role;

-- Retention: as 20261211090000_role_board.sql, plus site_visits after 13 months.

create or replace function private.run_retention()
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_guests    integer;
  v_contacts  integer;
  v_rsvps     integer;
  v_guestbook integer;
  v_audit     integer;
  v_limits    integer;
  v_t360      integer;
  v_runs      integer;
  v_visits    integer;
begin
  delete from public.guest_registrations
   where created_at < pg_catalog.now() - interval '12 months';
  get diagnostics v_guests = row_count;

  delete from public.contact_messages
   where created_at < pg_catalog.now() - interval '12 months';
  get diagnostics v_contacts = row_count;

  delete from public.rsvps r
   using public.meetings m
   where m.id = r.meeting_id
     and coalesce(m.ends_at, m.starts_at) < pg_catalog.now() - interval '3 months';
  get diagnostics v_rsvps = row_count;

  delete from public.guestbook_entries
   where status = 'rejected'
     and coalesce(reviewed_at, created_at) < pg_catalog.now() - interval '3 months';
  get diagnostics v_guestbook = row_count;

  delete from public.audit_log
   where at < pg_catalog.now() - interval '24 months';
  get diagnostics v_audit = row_count;

  delete from private.form_rate_limits
   where created_at < pg_catalog.now() - interval '1 day';
  get diagnostics v_limits = row_count;

  update public.meeting_roles r
     set t360_name = null
    from public.t360_meetings t
   where t.t360_meeting_id = r.t360_meeting_id
     and r.t360_name is not null
     and t.meeting_date < (pg_catalog.now() at time zone 'Asia/Kolkata')::date - interval '3 months';
  get diagnostics v_t360 = row_count;

  delete from public.t360_sync_runs
   where ran_at < pg_catalog.now() - interval '90 days';
  get diagnostics v_runs = row_count;

  delete from public.site_visits
   where occurred_at < pg_catalog.now() - interval '13 months';
  get diagnostics v_visits = row_count;

  return pg_catalog.jsonb_build_object(
    'guest_registrations', v_guests, 'contact_messages', v_contacts,
    'rsvps', v_rsvps, 'guestbook_entries', v_guestbook, 'audit_log', v_audit,
    'form_rate_limits', v_limits, 't360_names_cleared', v_t360, 't360_sync_runs', v_runs,
    'site_visits', v_visits);
end;
$$;
revoke all on function private.run_retention() from public;

-- Assertions: fail loudly if anything above did not land as intended. ---------

do $$
begin
  if not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = 'public.site_visits'::regclass) then
    raise exception 'visitor_stats_assert: RLS is off on public.site_visits';
  end if;
  if pg_catalog.has_table_privilege('anon', 'public.site_visits', 'select,insert,update,delete,truncate') then
    raise exception 'visitor_stats_assert: anon holds a right on public.site_visits';
  end if;
  if pg_catalog.has_table_privilege('authenticated', 'public.site_visits', 'insert,update,delete,truncate') then
    raise exception 'visitor_stats_assert: authenticated can write public.site_visits';
  end if;
  if (select pg_catalog.count(*) from pg_catalog.pg_policy p where p.polrelid = 'public.site_visits'::regclass) <> 1
     or not exists (select 1 from pg_catalog.pg_policy p
                     where p.polrelid = 'public.site_visits'::regclass and p.polname = 'admin_select' and p.polcmd = 'r') then
    raise exception 'visitor_stats_assert: public.site_visits must have exactly the admin_select policy';
  end if;
  if exists (select 1 from pg_catalog.pg_attribute a
              where a.attrelid = 'public.site_visits'::regclass and a.attnum > 0 and not a.attisdropped
                and (a.attname ~* '(^|_)ip($|_)' or a.attname ~* 'user_?agent')) then
    raise exception 'visitor_stats_assert: public.site_visits must not have an IP address or user agent column';
  end if;
  if not pg_catalog.has_function_privilege('anon',
           'public.record_site_visit(text, text, text, text, text, text, text, text, text, text, text, text)', 'execute')
     or pg_catalog.has_function_privilege('anon', 'public.admin_visitor_stats(date, date)', 'execute') then
    raise exception 'visitor_stats_assert: anon must execute record_site_visit and not admin_visitor_stats';
  end if;
  if pg_catalog.has_function_privilege('anon', 'private.run_retention()', 'execute') then
    raise exception 'visitor_stats_assert: anon can run the retention job';
  end if;
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef('private.run_retention()'::regprocedure), 'site_visits') = 0 then
    raise exception 'visitor_stats_assert: the retention job does not clean public.site_visits';
  end if;
end;
$$;
