-- PTC website: meeting recaps and history.
-- Spec "Recap and history" (21 Dec 2026, roadmap step 6). Nothing new is
-- typed in: the recap and the history are read from what the club already
-- keeps (role slots or the T360 copy, vote winners, attendance, awards).
--
-- New functions only: no table, no column, and no existing function is
-- replaced, so this file can be applied before or after any other
-- migration of the same week.
--
-- Doors (SECURITY DEFINER, empty search_path):
--   anon and authenticated: public_meeting_recap(p_number): the recap of a
--     published meeting that has ended (ends_at, or starts_at + 2 hours):
--     roles, winners, attendance counts and the word of the day. Names as
--     the role board: a person's full name only with consent_profile,
--     'Guest' for a guest holding a website slot, else null. A winner who
--     is not a consenting person: null. Never timer or filler data, never a
--     guest's name.
--   the meeting's TMOD or an admin (private.room_host): member_meeting_recap
--     (p_number): the same with full names (guests and T360 names too), for
--     the WhatsApp recap text, and the masked name beside it for LinkedIn.
--   authenticated: member_my_history(): the caller's own record: roles
--     (with speech details), meetings attended, vote wins, published awards.
--     null when the login is not linked to a person.
--   admins: admin_member_history(p_person_id): the same for any person.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: every function is create or replace.

set local lock_timeout = '3s';

-- Whether a meeting has ended: ends_at, or starts_at + 2 hours without one.
create or replace function private.meeting_ended(p_starts_at timestamptz, p_ends_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(p_ends_at, p_starts_at + interval '2 hours') <= pg_catalog.now();
$$;
revoke all on function private.meeting_ended(timestamptz, timestamptz) from public;

-- Running order of a role in the recap, by its meeting-day kind.
create or replace function private.recap_kind_order(p_kind text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select coalesce(pg_catalog.array_position(
    array['tmod', 'ice_breaker', 'speech', 'educational', 'evaluator', 'general_evaluator', 'table_topics',
          'grammarian', 'timer', 'ah_counter'], p_kind), 99);
$$;
revoke all on function private.recap_kind_order(text) from public;

-- The held roles of a meeting: its website slots ('site') or the booked
-- T360 roles of the only T360 meeting on its India date ('t360'), with the
-- holder's full name (or guest or T360 name), whether the holder is a
-- website guest, the person's profile consent and the speech details
-- (website slots only).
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
             null, null, null, null, null
        from public.meetings m
        join public.meeting_roles r on r.t360_meeting_id = private.meeting_t360_id(m.id)
        left join public.people p on p.id = r.person_id
       where m.id = p_meeting_id and m.role_booking is distinct from 'site' and r.status = 'booked') x
   order by private.recap_kind_order(x.kind), pg_catalog.lower(x.role_name), x.holder_name;
$$;
revoke all on function private.recap_roles(uuid) from public;

-- The name the public may see: a person's full name with consent_profile,
-- 'Guest' for a website guest, else null.
create or replace function private.recap_public_name(p_person_id uuid, p_is_guest boolean)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_person_id is not null then (select p.full_name from public.people p where p.id = p_person_id and p.consent_profile)
    when p_is_guest then 'Guest'
  end;
$$;
revoke all on function private.recap_public_name(uuid, boolean) from public;

-- The recap of one meeting. p_full adds the holders' and winners' own
-- names (name) beside the masked ones (display_name) and the speech path
-- details.
create or replace function private.meeting_recap(p_meeting_id uuid, p_full boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'number', m.number, 'title', m.title, 'theme', m.theme, 'starts_at', m.starts_at, 'ends_at', m.ends_at,
    'ended', private.meeting_ended(m.starts_at, m.ends_at),
    'roles', coalesce((
      select pg_catalog.jsonb_agg(
               pg_catalog.jsonb_build_object(
                 'role_name', r.role_name, 'kind', r.kind,
                 'display_name', private.recap_public_name(r.person_id, r.is_guest),
                 'speech_title', r.speech_title)
               || case when p_full then pg_catalog.jsonb_build_object(
                    'name', r.holder_name, 'pathways_path', r.pathways_path,
                    'pathways_level', r.pathways_level, 'project', r.project)
                  else '{}'::jsonb end)
        from private.recap_roles(m.id) r), '[]'::jsonb),
    'winners', coalesce((
      select pg_catalog.jsonb_agg(
               pg_catalog.jsonb_build_object(
                 'category', w.category,
                 'display_name', private.recap_public_name(w.person_id, false))
               || case when p_full then pg_catalog.jsonb_build_object('name', w.candidate_name) else '{}'::jsonb end
               order by pg_catalog.array_position(array['best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player'], w.category))
        from public.vote_winners w
       where w.meeting_id = m.id), '[]'::jsonb),
    'attendance', pg_catalog.jsonb_build_object(
      'members', (select pg_catalog.count(*) from public.meeting_attendance a where a.meeting_id = m.id),
      'guests', (select pg_catalog.count(*) from public.meeting_guest_checkins g where g.meeting_id = m.id)),
    'word', coalesce(
              (select w.word from public.grammarian_words w where w.meeting_id = m.id),
              (select r.word from private.recap_roles(m.id) r
                where r.kind = 'grammarian' and r.word is not null and pg_catalog.btrim(r.word) <> '' limit 1)))
    from public.meetings m
   where m.id = p_meeting_id;
$$;
revoke all on function private.meeting_recap(uuid, boolean) from public;

-- Public door: the recap of a published meeting that has ended, else null.
create or replace function public.public_meeting_recap(p_number integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.meeting_recap(m.id, false)
    from public.meetings m
   where m.number = p_number and m.status = 'published'
     and private.meeting_ended(m.starts_at, m.ends_at);
$$;
revoke all on function public.public_meeting_recap(integer) from public, anon, authenticated;
grant execute on function public.public_meeting_recap(integer) to anon, authenticated;

-- The TMOD's or an admin's recap, with full names, at any time.
create or replace function public.member_meeting_recap(p_number integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.room_host(p_number);
begin
  return private.meeting_recap(v_meeting, true);
end;
$$;
revoke all on function public.member_meeting_recap(integer) from public, anon, authenticated;
grant execute on function public.member_meeting_recap(integer) to authenticated;

-- One person's record, newest first. Only published meetings whose India
-- date has come. Roles: website slots of 'site' meetings, and the booked
-- T360 roles linked to the person on dates without a published 'site'
-- meeting (meeting number: the published meeting of that date, else the
-- T360 number).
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
           r.role_name, private.meeting_day_kind(r.role_name), null, null, null, null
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

-- The caller's own history; null when the login is not linked.
create or replace function public.member_my_history()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_person uuid;
begin
  if auth.uid() is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select p.id into v_person from public.people p where p.auth_user_id = auth.uid();
  if v_person is null then
    return null;
  end if;
  return private.person_history(v_person);
end;
$$;
revoke all on function public.member_my_history() from public, anon, authenticated;
grant execute on function public.member_my_history() to authenticated;

-- Any person's history, for admins.
create or replace function public.admin_member_history(p_person_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.people p where p.id = p_person_id) then
    raise exception 'person_not_found' using errcode = 'PT404';
  end if;
  return private.person_history(p_person_id);
end;
$$;
revoke all on function public.admin_member_history(uuid) from public, anon, authenticated;
grant execute on function public.admin_member_history(uuid) to authenticated;
