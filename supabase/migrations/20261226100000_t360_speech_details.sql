-- PTC website: speech details on roles copied from T360.
--
-- meeting_roles gains speech_title, pathways_path, pathways_level and project
-- (all optional), filled once by the T360 history import. The sync never
-- writes them, and there is
-- no rule tying them to a booked role, so a role that opens again in T360 can
-- never make a sync fail. private.recap_roles and private.person_history now return them
-- for T360 meetings, as they do for website slots; nothing else in the two
-- functions changes, so the public recap shows a T360 speech title and only
-- the TMOD, admins and the member see the path, level and project.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: every step checks what is already there.

set local lock_timeout = '3s';

alter table public.meeting_roles
  add column if not exists speech_title   text,
  add column if not exists pathways_path  text,
  add column if not exists pathways_level integer,
  add column if not exists project        text;
alter table public.meeting_roles drop constraint if exists meeting_roles_speech_title_check;
alter table public.meeting_roles add constraint meeting_roles_speech_title_check
  check (char_length(speech_title) between 1 and 150 and speech_title !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]');
alter table public.meeting_roles drop constraint if exists meeting_roles_pathways_path_check;
alter table public.meeting_roles add constraint meeting_roles_pathways_path_check
  check (char_length(pathways_path) between 1 and 150 and pathways_path !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]');
alter table public.meeting_roles drop constraint if exists meeting_roles_project_check;
alter table public.meeting_roles add constraint meeting_roles_project_check
  check (char_length(project) between 1 and 150 and project !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]');
alter table public.meeting_roles drop constraint if exists meeting_roles_pathways_level_check;
alter table public.meeting_roles add constraint meeting_roles_pathways_level_check
  check (pathways_level between 1 and 5);

-- As in 20261224090000_recap_history.sql, plus the T360 speech details.
create or replace function private.recap_roles(p_meeting_id uuid)
returns table (role_name text, kind text, person_id uuid, holder_name text, is_guest boolean, consent_profile boolean,
               speech_title text, pathways_path text, pathways_level integer, project text, word text)
language sql
stable
set search_path = ''
as $$
  select x.role_name, x.kind, x.person_id, x.holder_name, x.is_guest, x.consent_profile,
         x.speech_title, x.pathways_path, x.pathways_level, x.project, x.word
    from (
      select s.role_name, private.meeting_day_kind(s.role_name) as kind, s.person_id,
             coalesce(p.full_name, s.guest_name) as holder_name, s.person_id is null as is_guest,
             coalesce(p.consent_profile, false) as consent_profile,
             s.speech_title, s.pathways_path, s.pathways_level, s.project, s.word
        from public.meetings m
        join public.meeting_role_slots s on s.meeting_id = m.id
        left join public.people p on p.id = s.person_id
       where m.id = p_meeting_id and m.role_booking = 'site'
         and (s.person_id is not null or s.guest_name is not null)
      union all
      select r.role_name, private.meeting_day_kind(r.role_name), r.person_id,
             coalesce(p.full_name, r.t360_name), false, coalesce(p.consent_profile, false),
             r.speech_title, r.pathways_path, r.pathways_level, r.project, null
        from public.meetings m
        join public.meeting_roles r on r.t360_meeting_id = private.meeting_t360_id(m.id)
        left join public.people p on p.id = r.person_id
       where m.id = p_meeting_id and m.role_booking is distinct from 'site' and r.status = 'booked') x
   order by private.recap_kind_order(x.kind), pg_catalog.lower(x.role_name), x.holder_name;
$$;
revoke all on function private.recap_roles(uuid) from public;

-- As in 20261224090000_recap_history.sql, plus the T360 speech details.
create or replace function private.person_history(p_person_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with today as (select (pg_catalog.now() at time zone 'Asia/Kolkata')::date as d),
  roles as (
    select m.number as meeting_number, (m.starts_at at time zone 'Asia/Kolkata')::date as meeting_date, m.title,
           s.role_name, private.meeting_day_kind(s.role_name) as kind,
           s.speech_title, s.pathways_path, s.pathways_level, s.project
      from public.meeting_role_slots s
      join public.meetings m on m.id = s.meeting_id
     where s.person_id = p_person_id and m.status = 'published' and m.role_booking = 'site'
       and (m.starts_at at time zone 'Asia/Kolkata')::date <= (select d from today)
    union all
    select coalesce(pm.number, t.t360_number), t.meeting_date, pm.title,
           r.role_name, private.meeting_day_kind(r.role_name),
           r.speech_title, r.pathways_path, r.pathways_level, r.project
      from public.meeting_roles r
      join public.t360_meetings t on t.t360_meeting_id = r.t360_meeting_id
      left join lateral (
        select m.number, m.title from public.meetings m
         where m.status = 'published' and (m.starts_at at time zone 'Asia/Kolkata')::date = t.meeting_date
         order by m.number limit 1) pm on true
     where r.person_id = p_person_id and r.status = 'booked'
       and t.meeting_date <= (select d from today)
       and not exists (select 1 from public.meetings m
                        where m.status = 'published' and m.role_booking = 'site'
                          and (m.starts_at at time zone 'Asia/Kolkata')::date = t.meeting_date))
  select pg_catalog.jsonb_build_object(
    'roles', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'meeting_number', r.meeting_number, 'meeting_date', r.meeting_date, 'title', r.title,
               'role_name', r.role_name, 'kind', r.kind, 'speech_title', r.speech_title,
               'pathways_path', r.pathways_path, 'pathways_level', r.pathways_level, 'project', r.project)
               order by r.meeting_date desc, r.meeting_number desc nulls last, private.recap_kind_order(r.kind), r.role_name)
        from roles r), '[]'::jsonb),
    'attendance', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'meeting_number', m.number, 'meeting_date', (m.starts_at at time zone 'Asia/Kolkata')::date,
               'checked_in_at', a.checked_in_at)
               order by m.starts_at desc)
        from public.meeting_attendance a
        join public.meetings m on m.id = a.meeting_id
       where a.person_id = p_person_id and m.status = 'published'), '[]'::jsonb),
    'wins', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'meeting_number', m.number, 'meeting_date', (m.starts_at at time zone 'Asia/Kolkata')::date,
               'category', w.category)
               order by m.starts_at desc, pg_catalog.array_position(array['best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player'], w.category))
        from public.vote_winners w
        join public.meetings m on m.id = w.meeting_id
       where w.person_id = p_person_id and m.status = 'published'), '[]'::jsonb),
    'awards', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'title', aw.title, 'category', aw.category, 'awarded_on', aw.awarded_on,
               'meeting_number', (select m.number from public.meetings m where m.id = aw.meeting_id and m.status = 'published'))
               order by aw.awarded_on desc, aw.title)
        from public.awards aw
       where aw.person_id = p_person_id and aw.published), '[]'::jsonb));
$$;
revoke all on function private.person_history(uuid) from public;
