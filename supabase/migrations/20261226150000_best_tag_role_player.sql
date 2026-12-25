-- PTC website: Best TAG Role Player in the meeting vote (Suresh, 25 Dec 2026).
-- TAG is Timer, Ah-Counter and Grammarian. The club gives this award beside
-- Best Role Player, so the vote gets a fifth category, best_tag_role_player.
--
-- Fill from roles puts the three TAG roles there; every other role stays
-- where it was. Candidates already listed for a meeting are not moved.
-- The recap, the history and the Wall of Fame read vote_winners, so they
-- show it too. Their fixed orders of categories do not name the new one,
-- which therefore sorts after Best Role Player, where it belongs.
--
-- Two checks widened and six functions replaced in place (same arguments
-- and grants; from 20261221090000 and 20261226130000). No row changes.
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again.

set local lock_timeout = '3s';

alter table public.vote_candidates drop constraint if exists vote_candidates_category_check;
alter table public.vote_candidates add constraint vote_candidates_category_check
  check (category in ('best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player', 'best_tag_role_player'));
alter table public.vote_winners drop constraint if exists vote_winners_category_check;
alter table public.vote_winners add constraint vote_winners_category_check
  check (category in ('best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player', 'best_tag_role_player'));

-- The vote category of a role: the TAG roles now have their own.
create or replace function private.vote_category(p_role_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when private.slot_kind(p_role_name) = 'speech' then 'best_speaker'
    when private.slot_kind(p_role_name) = 'table_topics' then 'best_table_topics'
    when pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(p_role_name), '\s+', ' ', 'g'))
         ~ '^(speech )?evaluator( [0-9]{1,2})?$' then 'best_evaluator'
    when private.meeting_day_kind(p_role_name) in ('timer', 'ah_counter', 'grammarian') then 'best_tag_role_player'
    else 'best_role_player'
  end;
$$;
revoke all on function private.vote_category(text) from public;

create or replace function private.check_vote_choice(p_meeting_id uuid, p_category text, p_candidate_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_category is null or p_category not in ('best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player', 'best_tag_role_player') then
    perform private.invalid('category', 'unknown category');
  end if;
  if not exists (select 1 from public.vote_candidates c
                  where c.id = p_candidate_id and c.meeting_id = p_meeting_id and c.category = p_category) then
    perform private.invalid('candidate_id', 'not a candidate of this category');
  end if;
end;
$$;
revoke all on function private.check_vote_choice(uuid, text, uuid) from public;

create or replace function public.member_add_candidate(p_meeting_number integer, p_category text, p_name text, p_person_id uuid default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.room_host(p_meeting_number);
  v_name text;
  v_id uuid;
begin
  if p_category is null or p_category not in ('best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player', 'best_tag_role_player') then
    perform private.invalid('category', 'unknown category');
  end if;
  v_name := private.room_text(p_name, 'name', 100, false, true);
  if p_person_id is not null and not exists (select 1 from public.people p where p.id = p_person_id) then
    perform private.invalid('person_id', 'unknown person');
  end if;
  perform private.lock_candidates(v_meeting);
  begin
    insert into public.vote_candidates (meeting_id, category, name, person_id)
    values (v_meeting, p_category, v_name, p_person_id)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'duplicate_candidate' using errcode = 'PT409';
  end;
  return v_id;
end;
$$;
revoke all on function public.member_add_candidate(integer, text, text, uuid) from public, anon, authenticated;
grant execute on function public.member_add_candidate(integer, text, text, uuid) to authenticated;

create or replace function public.member_save_winner(p_meeting_number integer, p_category text, p_candidate_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.room_host(p_meeting_number);
  v_starts timestamptz;
  v_stored text;
  v_close_at timestamptz;
  v_cand record;
begin
  if p_category is null or p_category not in ('best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player', 'best_tag_role_player') then
    perform private.invalid('category', 'unknown category');
  end if;
  select m.starts_at, r.voting_status, r.voting_close_at into v_starts, v_stored, v_close_at
    from public.meeting_rooms r join public.meetings m on m.id = r.meeting_id
   where r.meeting_id = v_meeting;
  if private.voting_state(v_stored, v_close_at) <> 'closed' then
    raise exception 'voting_not_closed' using errcode = 'PT409';
  end if;
  if not public.is_admin()
     and (pg_catalog.now() at time zone 'Asia/Kolkata')::date > (v_starts at time zone 'Asia/Kolkata')::date + 7 then
    raise exception 'room_closed' using errcode = 'PT409';
  end if;
  if p_candidate_id is null then
    delete from public.vote_winners w where w.meeting_id = v_meeting and w.category = p_category;
    return;
  end if;
  select c.name, c.person_id into v_cand from public.vote_candidates c
   where c.id = p_candidate_id and c.meeting_id = v_meeting and c.category = p_category;
  if not found then
    perform private.invalid('candidate_id', 'not a candidate of this category');
  end if;
  insert into public.vote_winners as w (meeting_id, category, candidate_name, person_id)
  values (v_meeting, p_category, v_cand.name, v_cand.person_id)
  on conflict (meeting_id, category) do update
     set candidate_name = excluded.candidate_name, person_id = excluded.person_id;
end;
$$;
revoke all on function public.member_save_winner(integer, text, uuid) from public, anon, authenticated;
grant execute on function public.member_save_winner(integer, text, uuid) to authenticated;

-- The Wall of Fame title, and the title typed by hand that means the same award.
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
    when 'best_tag_role_player' then 'Best TAG Role Player'
  end;
$$;
revoke all on function private.vote_award_title(text) from public;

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
    when 'best tag role player' then 'best_tag_role_player'
  end;
$$;
revoke all on function private.award_vote_category(text) from public;
