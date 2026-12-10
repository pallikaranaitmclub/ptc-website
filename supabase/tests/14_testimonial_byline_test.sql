-- DB17 A line under the name on a testimonial (20261210090000_testimonial_byline.sql).
-- testimonials.byline (one line, up to 80 characters). public_testimonials()
-- returns it with the quote and only with the quote: the same consent rules
-- as before (quote consent, published, a public person). A blank byline is null.

-- (a) The column and its limit.
select tests.ok(
  (select pg_catalog.format_type(a.atttypid, a.atttypmod) = 'text' and not a.attnotnull
     from pg_catalog.pg_attribute a
    where a.attrelid = 'public.testimonials'::regclass and a.attname = 'byline' and not a.attisdropped),
  'DB17 testimonials.byline is text and may be empty');
select tests.ok((select count(*) from public.testimonials where byline is not null) = 0,
                'DB17 quotes saved before the migration have no byline');
begin;
select tests.lives($$update public.testimonials set byline = repeat('b', 80) where id = '17000000-0000-4000-8000-000000000001'$$,
                   'DB17 a byline of 80 characters is accepted');
select tests.lives($$update public.testimonials set byline = repeat('🎉', 80) where id = '17000000-0000-4000-8000-000000000001'$$,
                   'DB17 a byline of 80 emoji is accepted (characters, not bytes)');
select tests.throws($$update public.testimonials set byline = repeat('b', 81) where id = '17000000-0000-4000-8000-000000000001'$$,
                    '23514', 'DB17 a byline of 81 characters is refused', 'testimonials_byline_length');
rollback;

-- (b) The migration applies on a database that already has quotes, and again.
begin;
alter table public.testimonials drop column byline;
drop function public.public_testimonials();
-- the doors the earlier migrations reshape, so read_doors.sql can create them again
drop function public.public_photos(integer);
drop function public.public_meetings();
drop function public.public_meeting(integer);
drop function public.public_excom();
set local role ptc_migrator;
\ir ../migrations/20261202090200_read_doors.sql
\ir ../migrations/20261203090000_photo_kinds.sql
\ir ../migrations/20261207090000_leader_messages.sql
reset role;
select tests.ok(not exists (select 1 from pg_catalog.pg_attribute
                             where attrelid = 'public.testimonials'::regclass and attname = 'byline' and not attisdropped),
                'DB17 upgrade test starts from the earlier schema (no byline)');
set local role ptc_migrator;
\ir ../migrations/20261210090000_testimonial_byline.sql
\ir ../migrations/20261210090000_testimonial_byline.sql
reset role;
select tests.ok((select count(*) from public.testimonials) = 4, 'DB17 existing quotes are kept');
select tests.ok((select array_agg(quote) from public.public_testimonials() where byline is null) = array['Great club'],
                'DB17 after the upgrade public_testimonials lists the same quotes, each with an empty byline');
select tests.ok(has_function_privilege('anon', 'public.public_testimonials()', 'execute'),
                'DB17 after the upgrade anon may still call public_testimonials');
rollback;

-- (c) The door's shape and rights.
do $$
declare f text := 'public.public_testimonials()'; r record;
begin
  select p.prosecdef, p.provolatile, p.proconfig into r from pg_catalog.pg_proc p where p.oid = f::regprocedure;
  perform tests.ok(r.prosecdef and r.provolatile = 's' and r.proconfig = array['search_path=""'],
                   'DB17 public_testimonials is STABLE SECURITY DEFINER with an empty search_path', r::text);
  perform tests.ok(has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute')
                   and has_function_privilege('service_role', f, 'execute'),
                   'DB17 anon, authenticated and service_role may execute public_testimonials');
  perform tests.ok(not exists (select 1 from pg_catalog.pg_proc p, aclexplode(p.proacl) a
                                where p.oid = f::regprocedure and a.grantee = 0),
                   'DB17 PUBLIC has no rights on public_testimonials');
  perform tests.ok((select count(*) from pg_catalog.pg_proc p, aclexplode(p.proacl) a
                     where p.oid = f::regprocedure and a.privilege_type = 'EXECUTE'
                       and a.grantee not in (p.proowner, 'anon'::regrole::oid, 'authenticated'::regrole::oid, 'service_role'::regrole::oid)) = 0,
                   'DB17 nobody else may execute public_testimonials');
end $$;
select tests.ok(
  (select pg_catalog.pg_get_function_result('public.public_testimonials()'::regprocedure))
    = 'TABLE(id uuid, person_id uuid, full_name text, photo_path text, quote text, sort_order integer, byline text)',
  'DB17 public_testimonials returns the byline as its last column');

-- (d) Masking, called as anon. Fixtures: quote 1 (Asha, public, consented,
-- published), 2 (no consent), 3 (Chitra, NOT public), 4 (unpublished).
begin;
update public.testimonials set byline = '  Founding member ' where id = '17000000-0000-4000-8000-000000000001';
update public.testimonials set byline = 'Leak byline no consent' where id = '17000000-0000-4000-8000-000000000002';
update public.testimonials set byline = 'Leak byline hidden person' where id = '17000000-0000-4000-8000-000000000003';
update public.testimonials set byline = 'Leak byline unpublished' where id = '17000000-0000-4000-8000-000000000004';
select tests.as_anon();
select tests.ok((select array_agg(byline) from public.public_testimonials()) = array['Founding member'],
                'DB17 public_testimonials gives the byline, trimmed, only with a shown quote');
reset role;
update public.testimonials set byline = E' \n\t ' where id = '17000000-0000-4000-8000-000000000001';
select tests.as_anon();
select tests.ok((select byline is null from public.public_testimonials() where quote = 'Great club'),
                'DB17 a blank byline is null');
reset role;
rollback;
