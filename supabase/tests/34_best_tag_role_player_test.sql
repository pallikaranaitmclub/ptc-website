-- DB34 Best TAG Role Player (20261226150000_best_tag_role_player.sql): the
-- Timer, Ah-Counter and Grammarian are filled into their own vote category,
-- which can be voted on, won, and shown in the recap, the history and the
-- Wall of Fame. Invented people only (fixtures.sql: p1 Asha, p2 Bala, p4 Dev,
-- consent on).
create function tests.gp(n int) returns uuid language sql immutable
  as $$ select ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.gm() returns uuid language sql immutable as $$ select 'eb000000-0000-4000-8000-000000000930'::uuid $$;
create function tests.g_tmod() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000e301'::uuid $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into auth.users (id, email) values (tests.g_tmod(), 'bala.tag@example.test');
update public.people set auth_user_id = tests.g_tmod() where id = tests.gp(2);
-- Started a minute ago, so it is on today's India date and voting can open.
insert into public.meetings (id, number, title, starts_at, ends_at, status, role_booking) values
  (tests.gm(), 930, 'Meeting #930', now() - interval '1 minute', now() + interval '2 hours', 'published', 'site');
insert into public.meeting_role_slots (meeting_id, role_name, person_id, guest_name) values
  (tests.gm(), 'Toastmaster of the Day', tests.gp(2), null),
  (tests.gm(), 'Timer', tests.gp(1), null),
  (tests.gm(), 'Ah-Counter', null, 'Nila Visitorx'),
  (tests.gm(), 'Grammarian', tests.gp(4), null),
  (tests.gm(), 'General Evaluator', tests.gp(4), null);

do $$
declare
  v_timer uuid;
  v_code text;
  v_asha text := (select full_name from public.people where id = tests.gp(1));
begin
  perform tests.as_user(tests.g_tmod());
  perform public.member_fill_candidates(930);
  perform tests.as_owner();
  perform tests.ok((select array_agg(category || ':' || n order by category, n) from (
      select category, count(*) as n from public.vote_candidates where meeting_id = tests.gm() group by category) x)
    = array['best_role_player:2', 'best_tag_role_player:3'], 'DB34 the Timer, Ah-Counter and Grammarian fill the TAG award, other roles do not');
  select id into v_timer from public.vote_candidates where meeting_id = tests.gm() and category = 'best_tag_role_player' and person_id = tests.gp(1);
  select code into v_code from public.meeting_rooms where meeting_id = tests.gm();

  perform tests.as_user(tests.g_tmod());
  perform tests.ok(public.member_add_candidate(930, 'best_tag_role_player', 'Extra Timerx') is not null, 'DB34 a name can be added to the TAG award');
  perform public.member_set_voting(930, 'open');
  perform public.member_cast_vote(v_code, 'best_tag_role_player', v_timer);
  perform tests.ok((select votes from public.member_vote_results(930) where candidate_id = v_timer) = 1, 'DB34 a vote for the TAG award counts');
  perform public.member_set_voting(930, 'closed');
  perform public.member_save_winner(930, 'best_tag_role_player', v_timer);

  perform tests.as_owner();
  update public.meetings set starts_at = now() - interval '3 days', ends_at = now() - interval '3 days' + interval '2 hours' where id = tests.gm();
  insert into public.vote_winners (meeting_id, category, candidate_name, person_id) values (tests.gm(), 'best_role_player', 'Bala', tests.gp(2));
  perform tests.as_anon();
  perform tests.ok(public.public_meeting_recap(930) #>> '{winners,1,category}' = 'best_tag_role_player'
               and public.public_meeting_recap(930) #>> '{winners,1,display_name}' = v_asha,
                   'DB34 the recap shows the TAG winner after Best Role Player', public.public_meeting_recap(930) ->> 'winners');
  perform tests.ok((select count(*) from public.public_awards() where meeting_number = 930 and title = 'Best TAG Role Player' and full_name = v_asha) = 1,
                   'DB34 the TAG winner is on the Wall of Fame');
  perform tests.as_owner();
  insert into public.awards (person_id, meeting_id, category, title, awarded_on, published) values
    (tests.gp(1), tests.gm(), 'meeting_award', 'Best TAG Role Player', current_date - 3, true);
  perform tests.as_anon();
  perform tests.ok((select count(*) from public.public_awards() where meeting_number = 930 and title = 'Best TAG Role Player') = 1,
                   'DB34 a TAG winner also added by hand shows once');
  perform tests.as_owner();
  perform tests.throws($q$insert into public.vote_candidates (meeting_id, category, name) values (tests.gm(), 'best_smile', 'X')$q$, '23514', 'DB34 an unknown award is still refused');
end $$;
