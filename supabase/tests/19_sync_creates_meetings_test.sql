-- DB22 The T360 sync adds upcoming meetings the site is missing
-- (20261215090000_sync_creates_meetings.sql). All names are invented and
-- the sync secret is a test value. Fixture site meetings: 1, 2 (draft),
-- 3, 150 (2099-03-01).

insert into private.app_secrets (name, secret_hash)
values ('t360_sync', encode(sha256(convert_to('test-t360-secret-not-real', 'UTF8')), 'hex'));

-- One T360 meeting with one open role (the door refuses a meeting with no roles).
create function tests.cm_meeting(p_id text, p_date text, p_number int, p_start text, p_end text)
returns jsonb language sql immutable as $$
  select jsonb_build_object('t360_meeting_id', p_id, 'date', p_date, 'number', p_number,
                            'start_time', p_start, 'end_time', p_end, 'agenda_url', null,
                            'roles', jsonb_build_array(jsonb_build_object(
                              't360_role_id', 'e3610000' || substr(p_id, 9), 'role', 'Timer',
                              'classification', null, 'status', 'open', 'assigned_to', null)))
$$;

create function tests.cm_call(p_meetings jsonb) returns jsonb language plpgsql as $$
declare res jsonb;
begin
  perform tests.as_anon();
  res := public.t360_apply_snapshot('test-t360-secret-not-real', jsonb_build_object('meetings', p_meetings));
  perform tests.as_owner();
  return res;
end $$;

-- India date of today, as text, plus n days.
create function tests.cm_day(n int) returns text language sql stable as $$
  select (((now() at time zone 'Asia/Kolkata')::date) + n)::text
$$;

-- (a) A new upcoming meeting is added, published, with India times.
do $$
declare res jsonb; m record; audit_before bigint := (select count(*) from public.audit_log);
begin
  res := tests.cm_call(jsonb_build_array(
    tests.cm_meeting('e3600000-0000-4000-8000-000000000201', '2099-04-05', 205, '16:00', '18:00')));
  perform tests.ok((res ->> 'ok')::boolean and (res ->> 'created')::int = 1,
                   'DB22 a new upcoming T360 meeting adds one site meeting', res::text);
  select * into m from public.meetings where number = 205;
  perform tests.ok(m.title = 'Meeting #205' and m.status = 'published' and m.kind = 'regular' and m.theme is null,
                   'DB22 the added meeting is published, regular, titled "Meeting #205", no theme', to_jsonb(m)::text);
  perform tests.ok(m.starts_at = '2099-04-05 10:30+00' and m.ends_at = '2099-04-05 12:30+00',
                   'DB22 start and end are the T360 times in India time', to_jsonb(m)::text);
  perform tests.ok((select count(*) from public.audit_log
                     where table_name = 'meetings' and action = 'insert' and actor is null and row_id = m.id::text) = 1,
                   'DB22 the added meeting writes one audit row with no actor');

  perform tests.as_anon();
  perform tests.ok(tests.cnt('select * from public.public_meeting_roles(205)') = 1,
                   'DB22 the added meeting shows its T360 roles on the site');
  perform tests.as_owner();
end $$;

-- (b) Running again adds nothing and changes nothing.
do $$
declare res jsonb; before text := (select to_jsonb(m)::text from public.meetings m where number = 205);
begin
  update public.meetings set theme = 'Admin theme', title = 'Admin title' where number = 205;
  res := tests.cm_call(jsonb_build_array(
    tests.cm_meeting('e3600000-0000-4000-8000-000000000201', '2099-04-05', 205, '17:00', '19:00')));
  perform tests.ok((res ->> 'ok')::boolean and (res ->> 'created')::int = 0,
                   'DB22 the same meeting again adds nothing', res::text);
  perform tests.ok((select count(*) from public.meetings where number = 205) = 1
               and (select theme = 'Admin theme' and title = 'Admin title' and starts_at = '2099-04-05 10:30+00'
                      from public.meetings where number = 205),
                   'DB22 the sync never changes a site meeting, even when T360 times change');
end $$;

-- (c) Cases where nothing is added.
do $$
declare res jsonb; n_before bigint := (select count(*) from public.meetings);
begin
  -- the number is already on the site (fixture #150, other date)
  res := tests.cm_call(jsonb_build_array(
    tests.cm_meeting('e3600000-0000-4000-8000-000000000202', '2099-04-12', 150, '16:00', '18:00')));
  perform tests.ok((res ->> 'created')::int = 0, 'DB22 a number the site already has: nothing added', res::text);

  -- a draft site meeting on that India date
  insert into public.meetings (number, title, starts_at, status) values (300, 'Draft day', '2099-04-19 04:30+00', 'draft');
  res := tests.cm_call(jsonb_build_array(
    tests.cm_meeting('e3600000-0000-4000-8000-000000000203', '2099-04-19', 206, '16:00', '18:00')));
  perform tests.ok((res ->> 'created')::int = 0, 'DB22 any site meeting on that India date (even a draft): nothing added', res::text);

  -- a site meeting at 01:00 India time is on the India date, not the UTC one
  insert into public.meetings (number, title, starts_at, status) values (301, 'Late night', '2099-04-25 19:30+00', 'published');
  res := tests.cm_call(jsonb_build_array(
    tests.cm_meeting('e3600000-0000-4000-8000-000000000204', '2099-04-26', 207, '16:00', '18:00')));
  perform tests.ok((res ->> 'created')::int = 0, 'DB22 the date check uses the India date', res::text);

  -- no number, no start time
  res := tests.cm_call(jsonb_build_array(
    tests.cm_meeting('e3600000-0000-4000-8000-000000000205', '2099-05-03', null, '16:00', '18:00'),
    tests.cm_meeting('e3600000-0000-4000-8000-000000000206', '2099-05-10', 208, null, null)));
  perform tests.ok((res ->> 'ok')::boolean and (res ->> 'created')::int = 0,
                   'DB22 no number or no start time: nothing added', res::text);

  -- a past date
  res := tests.cm_call(jsonb_build_array(
    tests.cm_meeting('e3600000-0000-4000-8000-000000000207', tests.cm_day(-1), 209, '16:00', '18:00')));
  perform tests.ok((res ->> 'created')::int = 0, 'DB22 a meeting before today (India): nothing added', res::text);

  -- two T360 meetings with one number (two on one date are refused
  -- earlier as duplicate_date)
  res := tests.cm_call(jsonb_build_array(
    tests.cm_meeting('e3600000-0000-4000-8000-000000000208', '2099-05-17', 210, '16:00', '18:00'),
    tests.cm_meeting('e3600000-0000-4000-8000-000000000209', '2099-05-24', 210, '16:00', '18:00')));
  perform tests.ok((res ->> 'ok')::boolean and (res ->> 'created')::int = 0,
                   'DB22 a number twice in T360: neither is added', res::text);

  perform tests.ok((select count(*) from public.meetings) = n_before + 2,
                   'DB22 only the two meetings this test inserted itself are new');
end $$;

-- (d) Today counts; an end time not after the start is left empty.
do $$
declare res jsonb; m record;
begin
  res := tests.cm_call(jsonb_build_array(
    tests.cm_meeting('e3600000-0000-4000-8000-000000000212', tests.cm_day(0), 213, '23:00', '22:00')));
  perform tests.ok((res ->> 'created')::int = 1, 'DB22 a meeting today (India) is added', res::text);
  select * into m from public.meetings where number = 213;
  perform tests.ok(m.ends_at is null, 'DB22 an end time not after the start gives no end', to_jsonb(m)::text);
end $$;

-- (e) A refused snapshot adds nothing.
do $$
declare res jsonb; n_before bigint := (select count(*) from public.meetings);
begin
  perform tests.as_anon();
  res := public.t360_apply_snapshot('wrong-secret', jsonb_build_object('meetings', jsonb_build_array(
    tests.cm_meeting('e3600000-0000-4000-8000-000000000213', '2099-06-07', 214, '16:00', '18:00'))));
  perform tests.as_owner();
  perform tests.ok(res = '{"ok": false, "error": "bad_secret"}'::jsonb
               and (select count(*) from public.meetings) = n_before,
                   'DB22 a wrong secret adds no meeting', res::text);
end $$;
