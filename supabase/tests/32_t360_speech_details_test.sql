-- DB32 Speech details on roles copied from T360 (20261226100000_t360_speech_details.sql).
-- Invented people only.
create function tests.sp(n int) returns uuid language sql immutable
  as $$ select ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into public.meetings (id, number, title, starts_at, ends_at, status, role_booking) values
  ('e3100000-0000-4000-8000-000000000931', 931, 'Meeting #931',
   (((now() at time zone 'Asia/Kolkata')::date - 40) + time '16:00') at time zone 'Asia/Kolkata',
   (((now() at time zone 'Asia/Kolkata')::date - 40) + time '18:00') at time zone 'Asia/Kolkata', 'published', 't360');
insert into public.t360_meetings (t360_meeting_id, meeting_date, t360_number) values
  ('e3160000-0000-4000-8000-000000000931', (now() at time zone 'Asia/Kolkata')::date - 40, 931);
insert into public.meeting_roles (t360_role_id, t360_meeting_id, role_name, status, t360_name, person_id,
                                  speech_title, pathways_path, pathways_level, project) values
  ('e3161000-0000-4000-8000-000000000001', 'e3160000-0000-4000-8000-000000000931', 'Prepared Speaker 1', 'booked',
   'Asha Testperson', tests.sp(1), 'The Old Bridge', 'Dynamic Leadership', 2, 'Vocal Variety'),
  ('e3161000-0000-4000-8000-000000000002', 'e3160000-0000-4000-8000-000000000931', 'Timer', 'booked',
   'Asha Testperson', tests.sp(1), null, null, null, null);

do $$
declare r jsonb; h jsonb;
begin
  perform tests.as_anon();
  r := public.public_meeting_recap(931);
  perform tests.ok(r -> 'roles' @> '[{"role_name": "Prepared Speaker 1", "speech_title": "The Old Bridge"}]', 'DB32 the public recap shows a T360 speech title', r::text);
  perform tests.ok(r::text not like '%Vocal Variety%' and r::text not like '%Dynamic Leadership%', 'DB32 and not the path or project');
  perform tests.as_owner();
  perform tests.as_user(tests.admin_id());
  r := public.member_meeting_recap(931);
  perform tests.ok(r -> 'roles' @> '[{"role_name": "Prepared Speaker 1", "pathways_path": "Dynamic Leadership", "pathways_level": 2, "project": "Vocal Variety"}]',
                   'DB32 the full recap has them', r::text);
  h := public.admin_member_history(tests.sp(1));
  perform tests.ok(h -> 'roles' @> '[{"meeting_number": 931, "role_name": "Prepared Speaker 1", "speech_title": "The Old Bridge", "pathways_path": "Dynamic Leadership", "pathways_level": 2, "project": "Vocal Variety"}]',
                   'DB32 history has the T360 speech details', h::text);
  perform tests.ok(h -> 'roles' @> '[{"meeting_number": 931, "role_name": "Timer", "speech_title": null}]', 'DB32 a role without a speech stays empty');
  perform tests.as_owner();
end $$;

select tests.throws($$update public.meeting_roles set pathways_level = 6 where t360_role_id = 'e3161000-0000-4000-8000-000000000001'$$, '23514', 'DB32 level 6 is refused');
select tests.throws($$update public.meeting_roles set speech_title = repeat('x', 151) where t360_role_id = 'e3161000-0000-4000-8000-000000000001'$$, '23514', 'DB32 a title over 150 characters is refused');
select tests.throws($$update public.meeting_roles set project = '' where t360_role_id = 'e3161000-0000-4000-8000-000000000001'$$, '23514', 'DB32 an empty project is refused');
do $$
begin
  update public.meeting_roles set status = 'open', t360_name = null, person_id = null where t360_role_id = 'e3161000-0000-4000-8000-000000000001';
  perform tests.ok(found, 'DB32 a role with a speech can open again, so a sync never fails on it');
end $$;
