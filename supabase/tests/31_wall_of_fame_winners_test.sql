-- DB31 Meeting winners on the Wall of Fame
-- (20261226130000_wall_of_fame_winners.sql): public_awards() also gives the
-- saved vote winners of ended published meetings, masked like the recap and
-- never twice. Invented people only.
-- People from fixtures.sql: p1 Asha and p2 Bala (consent on), p3 Chitra (off).
-- Meetings: #910 ended, #911 today but not over, #912 ended draft.

create function tests.wp(n int) returns uuid language sql immutable
  as $$ select ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.wm(n int) returns uuid language sql immutable
  as $$ select ('ea000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
-- "title|name|date" of a meeting's rows on the Wall of Fame, in title order.
create function tests.wall(n int) returns text[] language sql stable
  as $$ select coalesce(array_agg(a.title || '|' || a.full_name order by a.title, a.full_name), '{}')
          from public.public_awards() a where a.meeting_number = n $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into public.meetings (id, number, title, starts_at, ends_at, status) values
  -- 1:00 AM India time: the India date differs from the UTC date
  (tests.wm(910), 910, 'Meeting #910', '2026-03-07T19:30:00Z', '2026-03-07T21:30:00Z', 'published'),
  (tests.wm(911), 911, 'Meeting #911', now() - interval '1 hour', now() + interval '1 hour', 'published'),
  (tests.wm(912), 912, 'Meeting #912', '2026-03-15T10:30:00Z', '2026-03-15T12:30:00Z', 'draft');
insert into public.vote_winners (meeting_id, category, candidate_name, person_id) values
  (tests.wm(910), 'best_speaker', 'Asha Testperson', tests.wp(1)),
  (tests.wm(910), 'best_evaluator', 'Nila Visitorx', null),
  (tests.wm(910), 'best_table_topics', 'Chitra Hiddenname', tests.wp(3)),
  (tests.wm(910), 'best_role_player', 'Bala', tests.wp(2)),
  (tests.wm(911), 'best_speaker', 'Asha Testperson', tests.wp(1)),
  (tests.wm(912), 'best_speaker', 'Asha Testperson', tests.wp(1));

do $$
declare
  asha text := (select full_name from public.people where id = tests.wp(1));
  bala text := (select full_name from public.people where id = tests.wp(2));
  r record;
begin
  perform tests.as_anon();
  perform tests.ok(tests.wall(910) = array['Best Role Player|' || bala, 'Best Speaker|' || asha],
    'DB31 the consenting winners of an ended meeting are on the Wall of Fame', tests.wall(910)::text);
  perform tests.ok(not exists (select 1 from public.public_awards() a where a.full_name ~ 'Chitra|Nila'),
    'DB31 a winner without consent and a guest are never named');
  select * into r from public.public_awards() a where a.meeting_number = 910 and a.title = 'Best Speaker';
  perform tests.ok(r.category = 'meeting_award' and r.awarded_on = date '2026-03-08' and r.person_id = tests.wp(1),
    'DB31 a winner is a meeting award on the meeting''s India date', r::text);
  perform tests.ok(tests.wall(911) = '{}', 'DB31 no winner before the meeting has ended');
  perform tests.ok(tests.wall(912) = '{}' and not exists (select 1 from public.public_awards() a where a.awarded_on = date '2026-03-15'),
    'DB31 no winner of a draft meeting');

  -- Already added by hand: shown once, whatever the spelling
  perform tests.as_owner();
  insert into public.awards (person_id, meeting_id, category, title, awarded_on, published) values
    (tests.wp(1), tests.wm(910), 'meeting_award', ' best  prepared SPEAKER ', '2026-03-08', true);
  perform tests.as_anon();
  perform tests.ok((select count(*) from public.public_awards() a where a.meeting_number = 910 and a.person_id = tests.wp(1)) = 1,
    'DB31 a winner already added by hand shows once', tests.wall(910)::text);
  perform tests.as_owner();
  update public.awards set published = false where meeting_id = tests.wm(910);
  perform tests.as_anon();
  perform tests.ok(tests.wall(910) = array['Best Role Player|' || bala], 'DB31 a draft added by hand keeps that winner off', tests.wall(910)::text);

  -- Another award, or another person with the same award (a tie), is not a duplicate
  perform tests.as_owner();
  delete from public.awards where meeting_id = tests.wm(910);
  insert into public.awards (person_id, meeting_id, category, title, awarded_on, published) values
    (tests.wp(2), tests.wm(910), 'meeting_award', 'Best TAG Role Player', '2026-03-08', true),
    (tests.wp(2), tests.wm(910), 'meeting_award', 'Best Speaker', '2026-03-08', true);
  perform tests.as_anon();
  perform tests.ok(cardinality(tests.wall(910)) = 4, 'DB31 another award or a tie is kept', tests.wall(910)::text);

  -- Corrected, cleared, consent taken back
  perform tests.as_owner();
  delete from public.awards where meeting_id = tests.wm(910);
  update public.vote_winners set person_id = tests.wp(2) where meeting_id = tests.wm(910) and category = 'best_speaker';
  delete from public.vote_winners where meeting_id = tests.wm(910) and category = 'best_role_player';
  perform tests.as_anon();
  perform tests.ok(tests.wall(910) = array['Best Speaker|' || bala], 'DB31 a corrected or cleared winner follows at once', tests.wall(910)::text);
  perform tests.as_owner();
  update public.people set consent_profile = false where id = tests.wp(2);
  perform tests.as_anon();
  perform tests.ok(tests.wall(910) = '{}', 'DB31 a winner who takes consent back comes off');
  perform tests.as_owner();
end;
$$;

select tests.ok(not has_function_privilege('anon', 'private.vote_award_title(text)', 'execute')
            and not has_function_privilege('anon', 'private.award_vote_category(text)', 'execute')
            and has_function_privilege('anon', 'public.public_awards()', 'execute'),
                'DB31 anon may call only the door');
