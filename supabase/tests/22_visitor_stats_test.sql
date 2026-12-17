-- DB22 Site visitor stats (20261218090000_visitor_stats.sql): one table of
-- page views and conversion events, written only through
-- record_site_visit (gate secret, anon may execute it, never read the
-- table), read only by admins, summed by admin_visitor_stats, kept 13
-- months. Visitor codes and the gate secret here are invented test values.

-- Shape: no IP address or user agent column anywhere -----------------------
select tests.ok(
  (select array_agg(attname::text order by attnum) from pg_attribute
    where attrelid = 'public.site_visits'::regclass and attnum > 0 and not attisdropped)
  = array['id', 'occurred_at', 'kind', 'visitor_code', 'path', 'referrer_host', 'source',
          'utm_source', 'utm_medium', 'utm_campaign', 'device', 'country'],
  'DB22 site_visits has exactly the agreed columns');
select tests.ok(
  not exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace s on s.oid = c.relnamespace
               where s.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm') and a.attnum > 0
                 and not a.attisdropped
                 and (a.attname ~* '(^|_)ip($|_)' and a.attname <> 'ip_hash' or a.attname ~* 'user_?agent|(^|_)ua($|_)')),
  'DB22 no table or view in public or private has an IP address or user agent column (only the forms'' ip_hash)');
select tests.throws($$insert into public.site_visits (kind, visitor_code, path) values ('view', '203.0.113.7', '/')$$,
  '23514', 'DB22 a raw IP address is not a valid visitor code');

-- Access rules -------------------------------------------------------------
select tests.ok((select relrowsecurity from pg_class where oid = 'public.site_visits'::regclass),
  'DB22 RLS is on for site_visits');
select tests.ok(
  (select array_agg(polname::text || ':' || polcmd::text) from pg_policy where polrelid = 'public.site_visits'::regclass)
    = array['admin_select:r'],
  'DB22 the only policy is admin_select (read)');
select tests.ok(
  not has_table_privilege('anon', 'public.site_visits', 'select,insert,update,delete,truncate')
  and has_table_privilege('authenticated', 'public.site_visits', 'select')
  and not has_table_privilege('authenticated', 'public.site_visits', 'insert,update,delete,truncate'),
  'DB22 anon holds no table rights; authenticated holds select only (RLS lets admins through)');
select tests.ok(
  has_function_privilege('anon', 'public.record_site_visit(text,text,text,text,text,text,text,text,text,text,text,text)', 'execute')
  and not has_function_privilege('anon', 'public.admin_visitor_stats(date,date)', 'execute')
  and has_function_privilege('authenticated', 'public.admin_visitor_stats(date,date)', 'execute'),
  'DB22 anon can execute record_site_visit but not admin_visitor_stats');
select tests.ok(
  (select prosecdef from pg_proc where oid = 'public.record_site_visit(text,text,text,text,text,text,text,text,text,text,text,text)'::regprocedure)
  and not (select prosecdef from pg_proc where oid = 'public.admin_visitor_stats(date,date)'::regprocedure),
  'DB22 record_site_visit runs as definer; admin_visitor_stats runs with the caller''s rights (RLS applies)');

begin;
select tests.as_anon();
select tests.throws('select count(*) from public.site_visits', '42501', 'DB22 anon cannot select from site_visits');
select tests.throws($$select public.admin_visitor_stats(current_date - 6, current_date)$$, '42501',
  'DB22 anon cannot run admin_visitor_stats');
select tests.as_user(tests.user_id());
select tests.ok(tests.cnt('select * from public.site_visits') = 0, 'DB22 a signed-in non-admin sees no visits');
select tests.throws($$select public.admin_visitor_stats(current_date - 6, current_date)$$, '42501',
  'DB22 a signed-in non-admin is refused by admin_visitor_stats', 'not_allowed');
select tests.as_user(tests.admin_id());
select tests.ok(tests.cnt('select * from public.site_visits') > 0, 'DB22 an admin can read site_visits');
select tests.throws($$delete from public.site_visits$$, '42501', 'DB22 an admin cannot delete visits');
select tests.throws($$update public.site_visits set path = '/x'$$, '42501', 'DB22 an admin cannot edit visits');
rollback;

-- record_site_visit --------------------------------------------------------
begin;
select tests.as_anon();
select tests.throws($$select public.record_site_visit('test-gate-secret-not-real', 'view', repeat('a', 32), '/', null, 'direct', null, null, null, 'phone', 'IN', repeat('a', 32))$$,
  'PT403', 'DB22 no configured gate hash: visit refused', 'gate_not_configured');
rollback;

insert into private.app_secrets (name, secret_hash)
values ('form_gate', encode(sha256(convert_to('test-gate-secret-not-real', 'UTF8')), 'hex'));

create or replace function tests.visit(p_kind text, p_code text, p_path text default '/',
  p_ref text default null, p_source text default 'direct', p_utm_source text default null,
  p_utm_medium text default null, p_utm_campaign text default null, p_device text default 'phone',
  p_country text default 'IN', p_secret text default 'test-gate-secret-not-real',
  p_ip_code text default repeat('1', 32))
returns boolean language sql as $$
  select public.record_site_visit(p_secret, p_kind, p_code, p_path, p_ref, p_source, p_utm_source, p_utm_medium, p_utm_campaign, p_device, p_country, p_ip_code)
$$;
grant execute on function tests.visit to anon;

begin;
select tests.as_anon();
select tests.throws($$select tests.visit('view', repeat('a', 32), p_secret => 'wrong')$$, 'PT403', 'DB22 wrong gate secret refused', 'gate_rejected');
select tests.ok(tests.visit('view', repeat('a', 32), '/visit', 'google.com', 'google', 'google', 'cpc', 'poster-dec', 'desktop', 'GB'),
  'DB22 a valid page view is recorded');
select tests.ok(tests.visit('guest_registration', repeat('a', 32), null, null, null, null, null, null, null, null),
  'DB22 a conversion event needs only kind and visitor code');
select tests.throws($$select tests.visit('click', repeat('a', 32))$$, 'PT400', 'DB22 an unknown kind is refused', 'invalid_input');
select tests.throws($$select tests.visit('view', 'ABC')$$, 'PT400', 'DB22 a malformed visitor code is refused', 'invalid_input');
select tests.throws($$select tests.visit('view', repeat('a', 32), null)$$, 'PT400', 'DB22 a page view needs a path', 'invalid_input');
select tests.throws($$select tests.visit('view', repeat('a', 32), '/x?email=a@b.test')$$, 'PT400', 'DB22 a path with a query string is refused', 'invalid_input');
select tests.throws($$select tests.visit('view', repeat('a', 32), 'https://evil.test/')$$, 'PT400', 'DB22 a full URL is not a path', 'invalid_input');
select tests.throws($$select tests.visit('view', repeat('a', 32), '/' || repeat('p', 300))$$, 'PT400', 'DB22 a path over 300 characters is refused', 'invalid_input');
select tests.throws($$select tests.visit('view', repeat('a', 32), '/', 'https://google.com/search?q=x')$$, 'PT400', 'DB22 a referrer must be a host only', 'invalid_input');
select tests.throws($$select tests.visit('view', repeat('a', 32), p_source => 'twitter')$$, 'PT400', 'DB22 an unknown source group is refused', 'invalid_input');
select tests.throws($$select tests.visit('view', repeat('a', 32), p_utm_campaign => repeat('c', 101))$$, 'PT400', 'DB22 a utm value over 100 characters is refused', 'invalid_input');
select tests.throws($$select tests.visit('view', repeat('a', 32), p_utm_source => E'wa\nme')$$, 'PT400', 'DB22 a utm value with a control character is refused', 'invalid_input');
select tests.throws($$select tests.visit('view', repeat('a', 32), p_device => 'watch')$$, 'PT400', 'DB22 an unknown device is refused', 'invalid_input');
select tests.throws($$select tests.visit('view', repeat('a', 32), p_country => 'India')$$, 'PT400', 'DB22 a country must be two capital letters', 'invalid_input');
select tests.throws($$select tests.visit('view', repeat('a', 32), p_ip_code => null)$$, 'PT400', 'DB22 a page view needs an IP code', 'invalid_input');
select tests.throws($$select tests.visit('view', repeat('a', 32), p_ip_code => '203.0.113.7')$$, 'PT400', 'DB22 a raw IP address is not an IP code', 'invalid_input');
select tests.as_owner();
select tests.ok((select count(*) from public.site_visits where visitor_code = repeat('a', 32)) = 2
  and (select occurred_at from public.site_visits where visitor_code = repeat('a', 32) and kind = 'view') = now(),
  'DB22 exactly the two valid calls saved rows, stamped by the database clock');
rollback;

-- Rate limit: 120 page views an hour per visitor code; conversions are not limited.
begin;
select tests.as_anon();
select count(*) from (select tests.visit('view', repeat('b', 32)) from generate_series(1, 120)) x;
select tests.throws($$select tests.visit('view', repeat('b', 32))$$, 'PT429', 'DB22 the 121st page view in an hour is refused', 'rate_limited');
select tests.ok(tests.visit('view', repeat('c', 32)), 'DB22 the limit is per visitor code');
select tests.ok(tests.visit('rsvp', repeat('b', 32), null, null, null, null, null, null, null, null),
  'DB22 a conversion is still logged for a visitor over the page view limit');
select tests.as_owner();
update public.site_visits set occurred_at = now() - interval '61 minutes' where visitor_code = repeat('b', 32);
select tests.as_anon();
select tests.ok(tests.visit('view', repeat('b', 32)), 'DB22 views older than an hour no longer count toward the limit');
rollback;

-- Rate limit per IP: 600 page views an hour per daily IP code, whatever the
-- visitor code (one IP rotating user agents gets a new visitor code each time).
begin;
select tests.as_anon();
select count(*) from (select tests.visit('view', lpad(to_hex(g), 32, '0'), p_ip_code => repeat('7', 32))
                        from generate_series(1, 600) g) x;
select tests.throws($$select tests.visit('view', repeat('c', 32), p_ip_code => repeat('7', 32))$$, 'PT429',
  'DB22 the 601st page view in an hour from one IP code is refused, even with a fresh visitor code', 'rate_limited');
select tests.ok(tests.visit('view', repeat('c', 32), p_ip_code => repeat('8', 32)), 'DB22 the per-IP limit is per IP code');
select tests.ok(tests.visit('contact', repeat('c', 32), null, null, null, null, null, null, null, null, p_ip_code => null),
  'DB22 a conversion needs no IP code and is not limited');
select tests.as_owner();
select tests.ok((select count(*) from private.form_rate_limits where form = 'site_visit' and ip_hash = repeat('7', 32)) = 600
  and not exists (select 1 from public.site_visits where visitor_code = repeat('7', 32)),
  'DB22 the IP code is kept only in the forms'' rate-limit table (cleared after a day), never with the visits');
update private.form_rate_limits set created_at = now() - interval '61 minutes' where ip_hash = repeat('7', 32);
select tests.as_anon();
select tests.ok(tests.visit('view', repeat('c', 32), p_ip_code => repeat('7', 32)),
  'DB22 IP views older than an hour no longer count toward the limit');
rollback;

-- admin_visitor_stats ------------------------------------------------------
-- Days are India dates. Visitor d: 5 pages today (one unique); visitor e:
-- one page today and one yesterday (a new code each day in real use: here
-- e2 stands for the next day's code), plus conversions.
begin;
delete from public.site_visits;
insert into public.site_visits (occurred_at, kind, visitor_code, path, referrer_host, source, utm_source, utm_medium, utm_campaign, device, country)
select t, k, c, p, r, s, us, um, uc, d, co from (values
  (now(), 'view', repeat('d', 32), '/',        'google.com', 'google',   null, null, null, 'phone', 'IN'),
  (now(), 'view', repeat('d', 32), '/visit',   null,          null,      null, null, null, 'phone', 'IN'),
  (now(), 'view', repeat('d', 32), '/meetings', null,         null,      null, null, null, 'phone', 'IN'),
  (now(), 'view', repeat('d', 32), '/visit',   null,          null,      null, null, null, 'phone', 'IN'),
  (now(), 'view', repeat('d', 32), '/faq',     null,          null,      null, null, null, 'phone', 'IN'),
  (now(), 'view', repeat('e', 32), '/visit',   null,          'whatsapp', 'whatsapp', 'social', 'dec-poster', 'desktop', 'AE'),
  (now() - interval '1 day', 'view', repeat('f', 32), '/', null, 'direct', null, null, null, 'tablet', null),
  (now(), 'guest_registration', repeat('d', 32), null, null, null, null, null, null, null, null),
  (now(), 'contact', repeat('e', 32), null, null, null, null, null, null, null, null),
  (now(), 'rsvp', repeat('e', 32), null, null, null, null, null, null, null, null),
  (now() - interval '40 days', 'view', repeat('9', 32), '/old', null, 'direct', null, null, null, 'phone', 'IN')
) v(t, k, c, p, r, s, us, um, uc, d, co);
select tests.as_user(tests.admin_id());
create temp table st on commit drop as
  select public.admin_visitor_stats(((now() at time zone 'Asia/Kolkata')::date - 6), (now() at time zone 'Asia/Kolkata')::date) as j;
select tests.ok((select j ->> 'views' from st) = '7', 'DB22 views count only page views in the range', (select j ->> 'views' from st));
select tests.ok((select j ->> 'uniques' from st) = '3', 'DB22 same visitor, same day, 5 pages = 1 unique (uniques are summed per day)',
  (select j ->> 'uniques' from st));
select tests.ok((select j -> 'conversions' from st) = '{"guest_registration": 1, "contact": 1, "rsvp": 1}'::jsonb,
  'DB22 conversions are counted by kind', (select (j -> 'conversions')::text from st));
select tests.ok(jsonb_array_length((select j -> 'daily' from st)) = 7
  and (select j -> 'daily' -> 6 from st) = jsonb_build_object('day', (now() at time zone 'Asia/Kolkata')::date, 'views', 6, 'uniques', 2)
  and (select j -> 'daily' -> 0 ->> 'views' from st) = '0',
  'DB22 daily has one entry per India date, zero days included, oldest first', (select (j -> 'daily')::text from st));
select tests.ok((select j -> 'pages' -> 0 from st) = '{"key": "/visit", "views": 3, "uniques": 2}'::jsonb,
  'DB22 top pages are ordered by views with uniques', (select (j -> 'pages')::text from st));
select tests.ok((select j -> 'sources' from st) =
  '[{"key": "direct", "views": 1, "uniques": 1}, {"key": "google", "views": 1, "uniques": 1}, {"key": "whatsapp", "views": 1, "uniques": 1}]'::jsonb,
  'DB22 sources count only views that have a source (landings), not internal clicks', (select (j -> 'sources')::text from st));
select tests.ok((select j -> 'campaigns' from st) = '[{"key": "dec-poster", "views": 1, "uniques": 1}]'::jsonb,
  'DB22 campaigns come from utm_campaign');
select tests.ok((select j -> 'devices' -> 0 from st) = '{"key": "phone", "views": 5, "uniques": 1}'::jsonb
  and jsonb_array_length((select j -> 'devices' from st)) = 3,
  'DB22 devices are counted');
select tests.ok((select j -> 'countries' from st) = '[{"key": "IN", "views": 5, "uniques": 1}, {"key": "AE", "views": 1, "uniques": 1}]'::jsonb,
  'DB22 countries leave out unknown ones', (select (j -> 'countries')::text from st));
select tests.ok(jsonb_array_length((select public.admin_visitor_stats('2000-01-01', '2000-01-01') -> 'pages')) = 0
  and (select public.admin_visitor_stats('2000-01-01', '2000-01-01') ->> 'views') = '0',
  'DB22 an empty range gives zeros and empty lists');
select tests.throws($$select public.admin_visitor_stats(current_date, current_date - 1)$$, 'PT400', 'DB22 a range that ends before it starts is refused');
select tests.throws($$select public.admin_visitor_stats(current_date - 400, current_date)$$, 'PT400', 'DB22 a range over 370 days is refused');
select tests.throws($$select public.admin_visitor_stats(null, current_date)$$, 'PT400', 'DB22 a missing date is refused');
rollback;

-- Top 10 only.
begin;
insert into public.site_visits (kind, visitor_code, path, device)
select 'view', repeat('a', 32), '/p' || g, 'phone' from generate_series(1, 12) g;
select tests.as_user(tests.admin_id());
select tests.ok(jsonb_array_length(public.admin_visitor_stats(current_date - 1, current_date + 1) -> 'pages') = 10,
  'DB22 each table lists at most 10 rows');
rollback;

-- India day boundary: 23:59 IST and 00:01 IST the next day are two days.
begin;
delete from public.site_visits;
insert into public.site_visits (occurred_at, kind, visitor_code, path) values
  ('2026-12-01 18:29:00+00', 'view', repeat('a', 32), '/'),
  ('2026-12-01 18:31:00+00', 'view', repeat('a', 32), '/');
select tests.as_user(tests.admin_id());
select tests.ok((select public.admin_visitor_stats('2026-12-01', '2026-12-02') -> 'daily')
  = '[{"day": "2026-12-01", "views": 1, "uniques": 1}, {"day": "2026-12-02", "views": 1, "uniques": 1}]'::jsonb,
  'DB22 days are India dates');
rollback;

-- Retention: 13 months --------------------------------------------------------
begin;
insert into public.site_visits (occurred_at, kind, visitor_code, path) values
  (now() - interval '13 months 1 day', 'view', repeat('1', 32), '/old'),
  (now() - interval '12 months 29 days', 'view', repeat('2', 32), '/recent');
select (private.run_retention() ->> 'site_visits') as removed \gset
select tests.ok(not exists (select 1 from public.site_visits where visitor_code = repeat('1', 32))
  and exists (select 1 from public.site_visits where visitor_code = repeat('2', 32))
  and :'removed'::int >= 1,
  'DB22 the retention job deletes visits older than 13 months and keeps newer ones');
rollback;
