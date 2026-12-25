-- DB30 Member role report (20261226090000_role_report.sql):
-- admin_role_report() is for admins only, counts what person_history shows,
-- cuts the periods at 3 and 6 months and lists unlinked T360 names.
-- Invented people only; p1 Asha, p2 Bala, p4 Dev (guest of honour) come from fixtures.sql.
create function tests.rr_day(p_back interval) returns date language sql stable
  as $$ select ((now() at time zone 'Asia/Kolkata')::date - p_back)::date $$;
create function tests.rr_member(p_report jsonb, p_id uuid) returns jsonb language sql immutable
  as $$ select m from jsonb_array_elements(p_report -> 'members') m where m ->> 'id' = p_id::text $$;
create function tests.rr_p(n int) returns uuid language sql immutable
  as $$ select ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into public.meetings (id, number, title, starts_at, status, role_booking) values
  ('ea000000-0000-4000-8000-000000000001', 950, 'Meeting #950', (tests.rr_day('6 months') + time '16:00') at time zone 'Asia/Kolkata', 'published', 'site'),
  ('ea000000-0000-4000-8000-000000000002', 951, 'Meeting #951', (tests.rr_day('5 days') + time '16:00') at time zone 'Asia/Kolkata', 'published', 't360'),
  ('ea000000-0000-4000-8000-000000000003', 952, 'Meeting #952', (tests.rr_day('12 days') + time '16:00') at time zone 'Asia/Kolkata', 'published', 't360'),
  ('ea000000-0000-4000-8000-000000000004', 953, 'Meeting #953', (tests.rr_day('-5 days') + time '16:00') at time zone 'Asia/Kolkata', 'published', 'site'),
  ('ea000000-0000-4000-8000-000000000005', 954, 'Meeting #954', (tests.rr_day('9 months') + time '16:00') at time zone 'Asia/Kolkata', 'published', 'site');
insert into public.meeting_role_slots (meeting_id, role_name, person_id) values
  ('ea000000-0000-4000-8000-000000000001', 'Prepared Speaker 1', tests.rr_p(1)),
  ('ea000000-0000-4000-8000-000000000001', 'Timer', tests.rr_p(4)),
  ('ea000000-0000-4000-8000-000000000004', 'Timer', tests.rr_p(2)),
  ('ea000000-0000-4000-8000-000000000005', 'Timer', tests.rr_p(2));
insert into public.t360_meetings (t360_meeting_id, meeting_date, t360_number) values
  ('ea360000-0000-4000-8000-000000000951', tests.rr_day('5 days'), 951);
insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status, t360_name, person_id) values
  ('ea361000-0000-4000-8000-000000000001', 'ea360000-0000-4000-8000-000000000951', 'Evaluator 1', 'booked', 'Asha Testperson', tests.rr_p(1)),
  ('ea361000-0000-4000-8000-000000000002', 'ea360000-0000-4000-8000-000000000951', 'Timer', 'booked', 'Kavya Unlinkedx', null),
  ('ea361000-0000-4000-8000-000000000003', 'ea360000-0000-4000-8000-000000000951', 'Grammarian', 'open', null, null);

do $$
declare
  r jsonb;
  a jsonb;
begin
  perform tests.as_user(tests.admin_id());
  r := public.admin_role_report();
  a := tests.rr_member(r, tests.rr_p(1));
  perform tests.ok((r ->> 'three_from')::date = tests.rr_day('3 months') and (r ->> 'six_from')::date = tests.rr_day('6 months'), 'DB30 the periods');
  perform tests.ok(a -> 'roles' = jsonb_build_array(
                     jsonb_build_object('meeting_date', tests.rr_day('5 days'), 'kind', 'evaluator'),
                     jsonb_build_object('meeting_date', tests.rr_day('6 months'), 'kind', 'speech'))
                   and (a ->> 'last_role_on')::date = tests.rr_day('5 days'),
                   'DB30 a member''s website and T360 roles, the first day of the period included', a::text);
  a := tests.rr_member(r, tests.rr_p(2));
  perform tests.ok(a -> 'roles' = '[]' and (a ->> 'last_role_on')::date = tests.rr_day('9 months'),
                   'DB30 an upcoming booking is no role, and an older role only gives the last date', a::text);
  perform tests.ok(tests.rr_member(r, tests.rr_p(4)) is null, 'DB30 a guest of honour is not in the report');
  perform tests.ok(r -> 'meetings' @> '[{"number": 950, "has_roles": true}, {"number": 951, "has_roles": true}, {"number": 952, "has_roles": false}]'
                   and not r -> 'meetings' @> '[{"number": 953}]' and not r -> 'meetings' @> '[{"number": 954}]',
                   'DB30 past meetings of the period, with or without roles', r ->> 'meetings');
  perform tests.ok(r -> 'unlinked' = jsonb_build_array(jsonb_build_object('t360_name', 'Kavya Unlinkedx', 'meeting_date', tests.rr_day('5 days'))),
                   'DB30 the booked T360 name linked to nobody', r ->> 'unlinked');
  perform tests.as_owner();
end $$;

begin;
select tests.as_user(tests.user_id());
select tests.throws($$select public.admin_role_report()$$, '42501', 'DB30 a login that is not an admin is refused', 'not_allowed');
rollback;
begin;
select tests.as_anon();
select tests.throws($$select public.admin_role_report()$$, '42501', 'DB30 anon cannot call the report');
rollback;
