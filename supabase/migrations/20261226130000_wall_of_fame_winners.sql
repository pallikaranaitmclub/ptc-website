-- PTC website: meeting winners on the Wall of Fame by themselves.
-- public_awards() is replaced in place: besides the awards added by hand it
-- also gives the winners saved after a meeting's vote (vote_winners). They
-- are read, not copied, so a corrected or cleared winner is right on the
-- Wall of Fame at once and there is nothing to keep in step.
--
-- A winner shows only when, as in the meeting recap (public_meeting_recap):
--   the meeting is published and has ended (private.meeting_ended), and
--   the winner is a person with consent_profile. A guest or a name typed on
--   the ballot (no person) never shows.
-- A winner already added by hand (the same meeting, person and award) shows
-- once: the row added by hand decides, also when it is still a draft.
--
-- Same columns, same grants. No table, column or other function changes.
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again.

set local lock_timeout = '3s';

-- The Wall of Fame title of a vote category, as the club writes it by hand.
create or replace function private.vote_award_title(p_category text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_category
    when 'best_speaker' then 'Best Speaker'
    when 'best_evaluator' then 'Best Evaluator'
    when 'best_table_topics' then 'Best Table Topics Speaker'
    when 'best_role_player' then 'Best Role Player'
  end;
$$;
revoke all on function private.vote_award_title(text) from public;

-- The vote category an award title stands for (case and extra spaces
-- ignored), or null. "Best TAG Role Player" is an award of its own.
create or replace function private.award_vote_category(p_title text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case pg_catalog.lower(pg_catalog.btrim(pg_catalog.regexp_replace(p_title, '\s+', ' ', 'g')))
    when 'best speaker' then 'best_speaker'
    when 'best prepared speaker' then 'best_speaker'
    when 'best evaluator' then 'best_evaluator'
    when 'best table topics' then 'best_table_topics'
    when 'best table topics speaker' then 'best_table_topics'
    when 'best role player' then 'best_role_player'
  end;
$$;
revoke all on function private.award_vote_category(text) from public;

create or replace function public.public_awards()
returns table (id uuid, person_id uuid, full_name text, category text, title text,
               awarded_on date, meeting_number integer)
language sql stable security definer set search_path = ''
as $$
  select x.id, x.person_id, x.full_name, x.category, x.title, x.awarded_on, x.meeting_number
    from (
      select a.id, p.id as person_id, p.full_name, a.category, a.title, a.awarded_on, m.number as meeting_number
        from public.awards a
        join public.people p on p.id = a.person_id and p.consent_profile
        left join public.meetings m on m.id = a.meeting_id and m.status = 'published'
       where a.published
      union all
      select w.id, p.id, p.full_name, 'meeting_award', private.vote_award_title(w.category),
             (m.starts_at at time zone 'Asia/Kolkata')::date, m.number
        from public.vote_winners w
        join public.people p on p.id = w.person_id and p.consent_profile
        join public.meetings m on m.id = w.meeting_id and m.status = 'published'
       where private.meeting_ended(m.starts_at, m.ends_at)
         and not exists (
           select 1 from public.awards a
            where a.meeting_id = w.meeting_id and a.person_id = w.person_id
              and private.award_vote_category(a.title) = w.category)) x
   order by x.awarded_on desc, x.title;
$$;
revoke all on function public.public_awards() from public, anon, authenticated;
grant execute on function public.public_awards() to anon, authenticated, service_role;
