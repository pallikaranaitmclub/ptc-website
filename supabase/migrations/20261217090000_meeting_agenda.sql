-- PTC website: meeting agenda from booked roles.
-- Spec "Meeting agenda from booked roles" (16 Dec 2026). A meeting booked on
-- the website (role_booking 'site') gets an agenda built from its role slots
-- and a fixed segment template (src/lib/roles/agenda.ts). Only an admin's
-- changes for one meeting are stored:
--
--   meetings.agenda_plan jsonb, null = the template. Shape:
--     { "segments": [ { "key": <template key> | "custom", "minutes": 1..120,
--                       "hidden": true|false,
--                       "title": text (custom only, 1..80),
--                       "who": text (custom only, up to 80, optional) } ],
--       "pairings": [ { "speaker": <slot id>, "evaluator": <slot id> } ] }
--     segments, when not empty, is the whole agenda in order; [] is the
--     template order and minutes. pairings override the by-order pairing of
--     speakers with evaluators. At most 40 segments and 30 pairings.
--
-- Why a column, not a table: one admin save is one atomic update of one
-- row (PostgREST cannot wrap several row writes in one transaction), it is
-- audited by the meetings trigger already in place (changed column
-- agenda_plan), and it is admin-only by the meetings policies already in
-- place. A BEFORE trigger checks every save: PT400 invalid_input with the
-- part in detail (plan, segments or pairings). A pairing must name a
-- Prepared Speaker or Ice Breaker slot and an Evaluator slot of the same
-- meeting, each once. A pairing whose slot is removed later is ignored by
-- the agenda and never blocks other changes to the meeting (the check runs
-- only when agenda_plan itself changes).
--
-- Read door public_meeting_agenda(p_number) returns jsonb, or null unless
-- the meeting is published and booked on the website: number, title, theme,
-- starts_at, ends_at, plan and every slot with its details. Names are
-- masked like public_meeting_slots: the person's name only with
-- consent_profile, 'Guest' for a guest typed by an admin, else null.
-- Speech, Grammarian and theme details are not personal data and show.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again.

set local lock_timeout = '3s';

alter table public.meetings add column if not exists agenda_plan jsonb;

comment on column public.meetings.agenda_plan is
  'Agenda changes for a website-booked meeting: segments (order, minutes, hidden, custom) and speaker-evaluator pairings. Null = the template. Checked by private.check_agenda_plan.';

-- A text of an agenda plan: present, a string, trimmed length 1..p_max (or
-- 0..p_max when optional), no control or format characters.
create or replace function private.agenda_text_ok(p_value jsonb, p_max integer, p_optional boolean)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p_value is null or p_value = 'null'::jsonb then p_optional
    when pg_catalog.jsonb_typeof(p_value) <> 'string' then false
    else pg_catalog.char_length(pg_catalog.btrim(p_value #>> '{}')) between (case when p_optional then 0 else 1 end) and p_max
         and (p_value #>> '{}') !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]'
  end;
$$;
revoke all on function private.agenda_text_ok(jsonb, integer, boolean) from public;

create or replace function private.check_agenda_plan()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p jsonb := new.agenda_plan;
  seg jsonb;
  pair jsonb;
  keys text[] := array[]::text[];
  speakers text[] := array[]::text[];
  evaluators text[] := array[]::text[];
  template constant text[] := array[
    'meet_greet', 'call_to_order', 'presiding_address', 'tmod_opening', 'ge_opening', 'tag_team',
    'educational', 'prepared_speeches', 'table_topics', 'evaluations', 'timer_report',
    'ah_counter_report', 'grammarian_report', 'ge_feedback', 'tmod_closing', 'voting', 'awards'];
  uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  k text;
begin
  if p is null then
    return new;
  end if;
  if pg_catalog.jsonb_typeof(p) <> 'object'
     or pg_catalog.jsonb_typeof(p -> 'segments') is distinct from 'array'
     or pg_catalog.jsonb_typeof(p -> 'pairings') is distinct from 'array'
     or exists (select 1 from pg_catalog.jsonb_object_keys(p) x where x not in ('segments', 'pairings')) then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'plan';
  end if;

  if pg_catalog.jsonb_array_length(p -> 'segments') > 40 then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'segments';
  end if;
  for seg in select x from pg_catalog.jsonb_array_elements(p -> 'segments') x loop
    -- One check at a time: each needs the ones before it to hold.
    if pg_catalog.jsonb_typeof(seg) <> 'object' then
      raise exception 'invalid_input' using errcode = 'PT400', detail = 'segments';
    end if;
    k := seg ->> 'key';
    if exists (select 1 from pg_catalog.jsonb_object_keys(seg) x where x not in ('key', 'minutes', 'hidden', 'title', 'who'))
       or pg_catalog.jsonb_typeof(seg -> 'key') is distinct from 'string'
       or not (k = 'custom' or k = any (template))
       or pg_catalog.jsonb_typeof(seg -> 'minutes') is distinct from 'number'
       or (seg ->> 'minutes') !~ '^[0-9]{1,3}$'
       or pg_catalog.jsonb_typeof(seg -> 'hidden') is distinct from 'boolean' then
      raise exception 'invalid_input' using errcode = 'PT400', detail = 'segments';
    end if;
    if (seg ->> 'minutes')::integer not between 1 and 120 then
      raise exception 'invalid_input' using errcode = 'PT400', detail = 'segments';
    end if;
    if k = 'custom' then
      if not private.agenda_text_ok(seg -> 'title', 80, false) or not private.agenda_text_ok(seg -> 'who', 80, true) then
        raise exception 'invalid_input' using errcode = 'PT400', detail = 'segments';
      end if;
    else
      if seg ? 'title' or seg ? 'who' or k = any (keys) then
        raise exception 'invalid_input' using errcode = 'PT400', detail = 'segments';
      end if;
      keys := keys || k;
    end if;
  end loop;

  if pg_catalog.jsonb_array_length(p -> 'pairings') > 30 then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'pairings';
  end if;
  for pair in select x from pg_catalog.jsonb_array_elements(p -> 'pairings') x loop
    if pg_catalog.jsonb_typeof(pair) <> 'object' then
      raise exception 'invalid_input' using errcode = 'PT400', detail = 'pairings';
    end if;
    if exists (select 1 from pg_catalog.jsonb_object_keys(pair) x where x not in ('speaker', 'evaluator'))
       or pg_catalog.jsonb_typeof(pair -> 'speaker') is distinct from 'string'
       or pg_catalog.jsonb_typeof(pair -> 'evaluator') is distinct from 'string'
       or (pair ->> 'speaker') !~ uuid_re
       or (pair ->> 'evaluator') !~ uuid_re
       or (pair ->> 'speaker') = any (speakers)
       or (pair ->> 'evaluator') = any (evaluators) then
      raise exception 'invalid_input' using errcode = 'PT400', detail = 'pairings';
    end if;
    if not exists (select 1 from public.meeting_role_slots s
                    where s.id = (pair ->> 'speaker')::uuid and s.meeting_id = new.id
                      and pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(s.role_name), '\s+', ' ', 'g'))
                          ~ '^(prepared speaker|ice ?breaker( speech)?)( [0-9]{1,2})?$')
       or not exists (select 1 from public.meeting_role_slots s
                       where s.id = (pair ->> 'evaluator')::uuid and s.meeting_id = new.id
                         and pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(s.role_name), '\s+', ' ', 'g'))
                             ~ '^evaluator( [0-9]{1,2})?$') then
      raise exception 'invalid_input' using errcode = 'PT400', detail = 'pairings';
    end if;
    speakers := speakers || (pair ->> 'speaker');
    evaluators := evaluators || (pair ->> 'evaluator');
  end loop;
  return new;
end;
$$;
revoke all on function private.check_agenda_plan() from public;

drop trigger if exists check_agenda_plan on public.meetings;
create trigger check_agenda_plan before insert or update of agenda_plan on public.meetings
  for each row execute function private.check_agenda_plan();

-- Read door ---------------------------------------------------------------------

create or replace function public.public_meeting_agenda(p_number integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
           'number', m.number,
           'title', m.title,
           'theme', m.theme,
           'starts_at', m.starts_at,
           'ends_at', m.ends_at,
           'plan', m.agenda_plan,
           'slots', coalesce((
             select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                      'slot_id', s.id,
                      'role_name', s.role_name,
                      'status', case when s.person_id is not null or s.guest_name is not null then 'booked' else 'open' end,
                      'display_name', case when s.guest_name is not null then 'Guest'
                                           when p.consent_profile then p.full_name end,
                      'speech_title', s.speech_title,
                      'pathways_path', s.pathways_path,
                      'pathways_level', s.pathways_level,
                      'project', s.project,
                      'minutes_min', s.minutes_min,
                      'minutes_max', s.minutes_max,
                      'word', s.word,
                      'idiom', s.idiom,
                      'quote', s.quote,
                      'theme', s.theme)
                    order by s.role_name, s.id)
               from public.meeting_role_slots s
               left join public.people p on p.id = s.person_id
              where s.meeting_id = m.id), '[]'::jsonb))
    from public.meetings m
   where m.number = p_number and m.status = 'published' and m.role_booking = 'site';
$$;
revoke all on function public.public_meeting_agenda(integer) from public, anon, authenticated;
grant execute on function public.public_meeting_agenda(integer) to anon, authenticated, service_role;
