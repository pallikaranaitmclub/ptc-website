-- PTC website: meeting-day tools.
-- Spec "Meeting-day tools" (21 Dec 2026). Replaces the paper attendance
-- sheet, the Timer's log and the Ah-Counter's tally. The room QR code and
-- /m/<code> from 20261221090000_feedback_voting.sql get a first tab, Check in.
--
--   public.meeting_attendance: one row per meeting and person: checked_in_at
--     and how (self: the member tapped "I'm here"; host: the TMOD or an admin
--     marked them present). Kept with the meeting (history needs it). Admins
--     read; only doors write; every change audited.
--   public.meeting_guest_checkins: one row per meeting and guest
--     registration, made by the guest check-in door. It keeps no phone,
--     email or IP of its own; it goes with the registration (12 months).
--     Admins read; only the door writes; audited.
--   guest_registrations (admin-only, as before): the guest check-in door
--     moves the guest on by mobile number (10 Indian digits, any format):
--     a registration for the meeting's India date that is Registered turns
--     Came (came_on = that date); otherwise an earlier registration that
--     came (Came or Came again) turns Came again (came_again_on = that date);
--     otherwise a new registration at Came, with the /visit consent and
--     email opt-in. Joined stays Joined. One check-in per mobile per meeting.
--   public.timer_entries: the Timer's rows: name, kind (ice_breaker, speech,
--     educational, evaluator, general_evaluator, table_topics), green, yellow
--     and red limits and the time taken (seconds), an optional person, and
--     added_by_timer (rows the Timer added by hand; only those can be
--     removed). Rows from the roles are keyed by source_key (slot:<id>,
--     t360:<id> or cand:<id>, the Table Topics speakers on the ballot).
--   public.ah_counter_entries: the Ah-Counter's rows: name, optional person,
--     counts for ah, um, er, so, and, like, you know, repeat and other,
--     added_by_counter, source_key as above.
--   Both: admins read; only doors write; audited; deleted 24 months after
--   the meeting (personal performance data).
--
-- Who: check-in on the meeting's India date only. The host doors (the
-- attendance list, mark present) for the meeting's TMOD or an admin; the
-- TMOD marks present on the India date, an admin any day; only an admin
-- unmarks. The timer doors for the meeting's Timer, its TMOD or an admin;
-- the ah-counter doors for its Ah-Counter, its TMOD or an admin. Role
-- holders and the TMOD write from the India date to 7 days after; admins
-- any time. Role kinds come from private.meeting_day_kind (new; the booking
-- rules' private.slot_kind is unchanged).
--
-- Result of a time: Under below green minus 30 seconds, Over above red plus
-- 30 seconds, else Within (club custom, as contests). member_vote_results
-- gains a last column not_in_time (pick A: a tag only, nobody is taken off
-- the ballot), for a candidate whose timed row in the matching kind is Under
-- or Over, matched by person or by name (case and spaces ignored).
--
-- Doors (SECURITY DEFINER, empty search_path):
--   the Next.js server only (form gate secret): room_guest_check_in
--     (30 per ip_hash per hour).
--   authenticated, as auth.uid(): member_check_in, member_my_check_in,
--     member_my_meeting_stats, member_my_meeting_tools; for the TMOD or an
--     admin: member_meeting_attendance, member_mark_present,
--     member_unmark_present (admins); for the Timer, TMOD or admin:
--     member_timer_sheet, member_timer_save, member_timer_add,
--     member_timer_remove; for the Ah-Counter, TMOD or admin: member_ah_sheet,
--     member_ah_bump, member_ah_add, member_ah_remove.
--   public_meeting_room gains check_in_open.
--
-- Retention (private.run_retention, replaced in place, every earlier rule
-- kept): timer and ah-counter rows 24 months after the meeting. Attendance
-- is kept.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: every step checks what is already there.

set local lock_timeout = '3s';

-- Role kinds -------------------------------------------------------------------

-- The meeting-day kind of a role, by its name (trimmed, spaces collapsed,
-- case ignored), or null.
create or replace function private.meeting_day_kind(p_role_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when n ~ '^ice ?breaker( speech)?( [0-9]{1,2})?$' then 'ice_breaker'
    when n ~ '^educational speaker( [0-9]{1,2})?$' then 'educational'
    when n ~ '^(prepared speaker|keynote speakers?)( [0-9]{1,2})?$' then 'speech'
    when n ~ '^(speech )?evaluator( [0-9]{1,2})?$' then 'evaluator'
    when n = 'general evaluator' then 'general_evaluator'
    when n ~ '^table topics? speaker( [0-9]{1,2})?$' then 'table_topics'
    when n ~ '^(toastmaster of the day|tmod)$' then 'tmod'
    when n = 'timer' then 'timer'
    when n ~ '^ah[ -]?counter$' then 'ah_counter'
    when n = 'grammarian' then 'grammarian'
  end
  from (select pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(p_role_name), '\s+', ' ', 'g')) as n) x;
$$;
revoke all on function private.meeting_day_kind(text) from public;

-- Under, Within or Over (null with no time): 30 seconds of grace each side.
create or replace function private.timer_result(p_duration integer, p_green integer, p_red integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_duration is null then null
    when p_duration < p_green - 30 then 'under'
    when p_duration > p_red + 30 then 'over'
    else 'within'
  end;
$$;
revoke all on function private.timer_result(integer, integer, integer) from public;

-- The 10 digits of an Indian mobile number in any format (+91, 91 or 0 in
-- front; spaces, hyphens, brackets), or null.
create or replace function private.mobile_key(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when d ~ '^(91|0)?[6-9][0-9]{9}$' then pg_catalog.right(d, 10) end
  from (select pg_catalog.regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') as d) x;
$$;
revoke all on function private.mobile_key(text) from public;

-- Attendance -------------------------------------------------------------------

create table if not exists public.meeting_attendance (
  id             uuid primary key default gen_random_uuid(),
  meeting_id     uuid not null references public.meetings (id) on delete cascade,
  person_id      uuid not null references public.people (id) on delete cascade,
  checked_in_at  timestamptz not null default now(),
  how            text not null constraint meeting_attendance_how_check check (how in ('self', 'host')),
  created_at     timestamptz not null default now(),
  constraint meeting_attendance_meeting_person_key unique (meeting_id, person_id)
);
revoke all on table public.meeting_attendance from public, anon, authenticated;
alter table public.meeting_attendance enable row level security;
create index if not exists meeting_attendance_person_idx on public.meeting_attendance (person_id);
grant select on table public.meeting_attendance to authenticated;
drop policy if exists admin_select on public.meeting_attendance;
create policy admin_select on public.meeting_attendance for select to authenticated
  using ((select public.is_admin()));
drop trigger if exists audit_row_change on public.meeting_attendance;
create trigger audit_row_change after insert or update or delete on public.meeting_attendance
  for each row execute function private.audit_row_change();

comment on table public.meeting_attendance is
  'Who was at a meeting: self check-in or marked by the TMOD or an admin. Admins read; only doors write (audited). Kept with the meeting.';

create table if not exists public.meeting_guest_checkins (
  id               uuid primary key default gen_random_uuid(),
  meeting_id       uuid not null references public.meetings (id) on delete cascade,
  registration_id  uuid not null references public.guest_registrations (id) on delete cascade,
  checked_in_at    timestamptz not null default now(),
  constraint meeting_guest_checkins_meeting_registration_key unique (meeting_id, registration_id)
);
revoke all on table public.meeting_guest_checkins from public, anon, authenticated;
alter table public.meeting_guest_checkins enable row level security;
create index if not exists meeting_guest_checkins_registration_idx on public.meeting_guest_checkins (registration_id);
grant select on table public.meeting_guest_checkins to authenticated;
drop policy if exists admin_select on public.meeting_guest_checkins;
create policy admin_select on public.meeting_guest_checkins for select to authenticated
  using ((select public.is_admin()));
drop trigger if exists audit_row_change on public.meeting_guest_checkins;
create trigger audit_row_change after insert or update or delete on public.meeting_guest_checkins
  for each row execute function private.audit_row_change();

comment on table public.meeting_guest_checkins is
  'Guests checked in at a meeting, by registration (no phone, email or IP of its own). Admins read; only the door writes (audited). Goes with the registration.';


-- Timer entries ---------------------------------------------------------------------

create table if not exists public.timer_entries (
  id                uuid primary key default gen_random_uuid(),
  meeting_id        uuid not null references public.meetings (id) on delete cascade,
  person_id         uuid references public.people (id) on delete set null,
  source_key        text constraint timer_entries_source_key_check
                    check (source_key ~ '^(slot|t360|cand):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  name              text not null constraint timer_entries_name_check
                    check (char_length(btrim(name)) between 1 and 100
                           and name !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  kind              text not null constraint timer_entries_kind_check
                    check (kind in ('ice_breaker', 'speech', 'educational', 'evaluator', 'general_evaluator', 'table_topics')),
  green_seconds     integer not null constraint timer_entries_green_check check (green_seconds between 1 and 3600),
  yellow_seconds    integer not null constraint timer_entries_yellow_check check (yellow_seconds between 1 and 3600),
  red_seconds       integer not null constraint timer_entries_red_check check (red_seconds between 1 and 3600),
  duration_seconds  integer constraint timer_entries_duration_check check (duration_seconds between 0 and 7200),
  added_by_timer    boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint timer_entries_limits_order check (green_seconds <= yellow_seconds and yellow_seconds <= red_seconds),
  constraint timer_entries_added_or_keyed check (added_by_timer or source_key is not null)
);
revoke all on table public.timer_entries from public, anon, authenticated;
alter table public.timer_entries enable row level security;
create unique index if not exists timer_entries_source_key on public.timer_entries (meeting_id, source_key) where source_key is not null;
create index if not exists timer_entries_person_idx on public.timer_entries (person_id);
grant select on table public.timer_entries to authenticated;
drop policy if exists admin_select on public.timer_entries;
create policy admin_select on public.timer_entries for select to authenticated
  using ((select public.is_admin()));
create or replace trigger set_updated_at before update on public.timer_entries
  for each row execute function private.set_updated_at();
drop trigger if exists audit_row_change on public.timer_entries;
create trigger audit_row_change after insert or update or delete on public.timer_entries
  for each row execute function private.audit_row_change();

comment on table public.timer_entries is
  'The Timer''s rows per meeting: limits and time taken. The Timer, TMOD and admins through doors (audited); a member reads their own. Deleted 24 months after the meeting.';

-- Ah-counter entries ------------------------------------------------------------------

create table if not exists public.ah_counter_entries (
  id                uuid primary key default gen_random_uuid(),
  meeting_id        uuid not null references public.meetings (id) on delete cascade,
  person_id         uuid references public.people (id) on delete set null,
  source_key        text constraint ah_counter_entries_source_key_check
                    check (source_key ~ '^(slot|t360|cand):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  name              text not null constraint ah_counter_entries_name_check
                    check (char_length(btrim(name)) between 1 and 100
                           and name !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  ah_count          integer not null default 0 constraint ah_counter_entries_ah_check check (ah_count between 0 and 999),
  um_count          integer not null default 0 constraint ah_counter_entries_um_check check (um_count between 0 and 999),
  er_count          integer not null default 0 constraint ah_counter_entries_er_check check (er_count between 0 and 999),
  so_count          integer not null default 0 constraint ah_counter_entries_so_check check (so_count between 0 and 999),
  and_count         integer not null default 0 constraint ah_counter_entries_and_check check (and_count between 0 and 999),
  like_count        integer not null default 0 constraint ah_counter_entries_like_check check (like_count between 0 and 999),
  you_know_count    integer not null default 0 constraint ah_counter_entries_you_know_check check (you_know_count between 0 and 999),
  repeat_count      integer not null default 0 constraint ah_counter_entries_repeat_check check (repeat_count between 0 and 999),
  other_count       integer not null default 0 constraint ah_counter_entries_other_check check (other_count between 0 and 999),
  added_by_counter  boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint ah_counter_entries_added_or_keyed check (added_by_counter or source_key is not null)
);
revoke all on table public.ah_counter_entries from public, anon, authenticated;
alter table public.ah_counter_entries enable row level security;
create unique index if not exists ah_counter_entries_source_key on public.ah_counter_entries (meeting_id, source_key) where source_key is not null;
create index if not exists ah_counter_entries_person_idx on public.ah_counter_entries (person_id);
grant select on table public.ah_counter_entries to authenticated;
drop policy if exists admin_select on public.ah_counter_entries;
create policy admin_select on public.ah_counter_entries for select to authenticated
  using ((select public.is_admin()));
create or replace trigger set_updated_at before update on public.ah_counter_entries
  for each row execute function private.set_updated_at();
drop trigger if exists audit_row_change on public.ah_counter_entries;
create trigger audit_row_change after insert or update or delete on public.ah_counter_entries
  for each row execute function private.audit_row_change();

comment on table public.ah_counter_entries is
  'The Ah-Counter''s filler counts per meeting and speaker. The Ah-Counter, TMOD and admins through doors (audited); a member reads their own. Deleted 24 months after the meeting.';

-- Rate limits: one more form name, counted per hour. --------------------------------

alter table private.form_rate_limits drop constraint if exists form_rate_limits_form_check;
alter table private.form_rate_limits add constraint form_rate_limits_form_check
  check (form in ('guest_registration', 'rsvp', 'guestbook', 'contact', 'site_visit', 'weekly_test',
                  'vote_ballot', 'feedback_slip', 'meeting_rating', 'guest_check_in'));

-- Helpers ---------------------------------------------------------------------------

-- The meeting of a room whose check-in is open now (its India date is
-- today): PT404 room_not_found, PT409 check_in_closed.
create or replace function private.room_for_check_in(p_code text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v record;
begin
  select * into v from private.room_lookup(p_code);
  if v.meeting_id is null then
    raise exception 'room_not_found' using errcode = 'PT404';
  end if;
  if v.india_date <> (pg_catalog.now() at time zone 'Asia/Kolkata')::date then
    raise exception 'check_in_closed' using errcode = 'PT409';
  end if;
  return v.meeting_id;
end;
$$;
revoke all on function private.room_for_check_in(text) from public;

-- Every role holder of a meeting, from its website slots (site) or the
-- booked T360 roles of its India date (t360), plus the Table Topics speakers
-- the TMOD put on the ballot who are not already a Table Topics role (by
-- person, or by name with case and spaces ignored). source_key names the
-- row: slot:<id>, t360:<id> or cand:<id>. Rows with no name are left out.
create or replace function private.meeting_roster(p_meeting_id uuid)
returns table (source_key text, person_id uuid, name text, kind text, ord integer)
language sql
stable
set search_path = ''
as $$
  with roles as (
    select 'slot:' || s.id as source_key, s.person_id,
           pg_catalog.left(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p.full_name, s.guest_name), '\s+', ' ', 'g')), 100) as name,
           private.meeting_day_kind(s.role_name) as kind, 1 as ord
      from public.meetings m
      join public.meeting_role_slots s on s.meeting_id = m.id
      left join public.people p on p.id = s.person_id
     where m.id = p_meeting_id and m.role_booking = 'site'
    union all
    select 't360:' || r.id, r.person_id,
           pg_catalog.left(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p.full_name, r.t360_name), '\s+', ' ', 'g')), 100),
           private.meeting_day_kind(r.role_name), 1
      from public.meetings m
      join public.meeting_roles r on r.t360_meeting_id = private.meeting_t360_id(m.id)
      left join public.people p on p.id = r.person_id
     where m.id = p_meeting_id and m.role_booking is distinct from 'site' and r.status = 'booked'),
  named as (
    select * from roles
     where coalesce(name, '') <> ''
       and name !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]')
  select n.source_key, n.person_id, n.name, n.kind, n.ord from named n
  union all
  select 'cand:' || c.id, c.person_id, c.name, 'table_topics', 2
    from public.vote_candidates c
   where c.meeting_id = p_meeting_id and c.category = 'best_table_topics'
     and not exists (select 1 from named n
                      where n.kind = 'table_topics'
                        and (n.person_id = c.person_id
                             or pg_catalog.lower(n.name) = pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(c.name), '\s+', ' ', 'g'))));
$$;
revoke all on function private.meeting_roster(uuid) from public;

-- Default limits (green, yellow, red seconds) of a timed kind.
create or replace function private.timer_defaults(p_kind text)
returns integer[]
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'ice_breaker' then array[240, 300, 360]
    when 'speech' then array[300, 360, 420]
    when 'educational' then array[900, 1050, 1200]
    when 'evaluator' then array[120, 150, 180]
    when 'table_topics' then array[60, 90, 120]
    when 'general_evaluator' then array[240, 300, 360]
  end;
$$;
revoke all on function private.timer_defaults(text) from public;

-- Order of the timed kinds on the timer sheet (the meeting's running order).
create or replace function private.timer_kind_order(p_kind text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.array_position(array['ice_breaker', 'speech', 'educational', 'table_topics', 'evaluator', 'general_evaluator'], p_kind);
$$;
revoke all on function private.timer_kind_order(text) from public;

-- Whether the person holds a role of this kind (timer or ah_counter) at the meeting.
create or replace function private.person_holds_kind(p_meeting_id uuid, p_person_id uuid, p_kind text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_person_id is not null
     and exists (select 1 from private.meeting_roster(p_meeting_id) r where r.person_id = p_person_id and r.kind = p_kind);
$$;
revoke all on function private.person_holds_kind(uuid, uuid, text) from public;

-- The meeting with this number when the caller may use this sheet (tool:
-- timer or ah_counter): an admin, the TMOD, or the holder of that role.
-- Signed out 42501; unknown PT404 meeting_not_found; otherwise PT403
-- not_meeting_role. With p_write, a TMOD or role holder may write only from
-- the meeting's India date to 7 days after (PT409 sheet_closed).
create or replace function private.tool_meeting(p_meeting_number integer, p_tool text, p_write boolean)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_meeting uuid;
  v_date date;
  v_person uuid;
  v_today date := (pg_catalog.now() at time zone 'Asia/Kolkata')::date;
begin
  if auth.uid() is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select m.id, (m.starts_at at time zone 'Asia/Kolkata')::date into v_meeting, v_date
    from public.meetings m where m.number = p_meeting_number;
  if v_meeting is null then
    raise exception 'meeting_not_found' using errcode = 'PT404';
  end if;
  if public.is_admin() then
    return v_meeting;
  end if;
  select p.id into v_person from public.people p where p.auth_user_id = auth.uid();
  if not (private.person_is_tmod(v_meeting, v_person) or private.person_holds_kind(v_meeting, v_person, p_tool)) then
    raise exception 'not_meeting_role' using errcode = 'PT403';
  end if;
  if p_write and (v_today < v_date or v_today > v_date + 7) then
    raise exception 'sheet_closed' using errcode = 'PT409';
  end if;
  return v_meeting;
end;
$$;
revoke all on function private.tool_meeting(integer, text, boolean) from public;

-- Limits and time as stored, or PT400 limits / duration.
create or replace function private.check_timer_values(p_green integer, p_yellow integer, p_red integer, p_duration integer)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_green is null or p_yellow is null or p_red is null
     or p_green not between 1 and 3600 or p_yellow not between 1 and 3600 or p_red not between 1 and 3600
     or p_green > p_yellow or p_yellow > p_red then
    perform private.invalid('limits', 'green, yellow and red from 1 second to 60 minutes, in that order');
  end if;
  if p_duration is not null and p_duration not between 0 and 7200 then
    perform private.invalid('duration', 'from 0 to 120 minutes');
  end if;
end;
$$;
revoke all on function private.check_timer_values(integer, integer, integer, integer) from public;

-- The room read door: as before, plus check_in_open ---------------------------------

create or replace function public.public_meeting_room(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
           'meeting_number', r.meeting_number,
           'title', r.title,
           'starts_at', r.starts_at,
           'india_date', r.india_date,
           'window_open', r.window_open,
           'window_ends_on', r.india_date + 7,
           'check_in_open', r.india_date = (pg_catalog.now() at time zone 'Asia/Kolkata')::date,
           'voting_status', r.voting_status,
           'members_only', private.vote_members_only(),
           'candidates', case when r.voting_status = 'open' then coalesce((
               select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('candidate_id', c.id, 'category', c.category, 'name', c.name)
                        order by pg_catalog.array_position(array['best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player'], c.category),
                                 pg_catalog.lower(c.name), c.id)
                 from public.vote_candidates c where c.meeting_id = r.meeting_id), '[]'::jsonb)
             else '[]'::jsonb end,
           'slip_targets', case when r.window_open then coalesce((
               select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('target_id', t.target_id, 'full_name', t.full_name)
                        order by pg_catalog.lower(t.full_name), t.target_id)
                 from private.slip_targets(r.meeting_id) t), '[]'::jsonb)
             else '[]'::jsonb end)
    from private.room_lookup(p_code) r;
$$;
revoke all on function public.public_meeting_room(text) from public, anon, authenticated;
grant execute on function public.public_meeting_room(text) to anon, authenticated, service_role;

-- Member check-in ---------------------------------------------------------------------

-- "I'm here": one row per meeting and person; tapping again keeps the first time.
create or replace function public.member_check_in(p_room_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_person uuid := private.member_person_id();
  v_meeting uuid;
  v_at timestamptz;
  v_new boolean := false;
begin
  v_meeting := private.room_for_check_in(p_room_code);
  insert into public.meeting_attendance (meeting_id, person_id, how) values (v_meeting, v_person, 'self')
  on conflict (meeting_id, person_id) do nothing
  returning checked_in_at into v_at;
  v_new := v_at is not null;
  if not v_new then
    select a.checked_in_at into v_at from public.meeting_attendance a where a.meeting_id = v_meeting and a.person_id = v_person;
  end if;
  return pg_catalog.jsonb_build_object('checked_in_at', v_at, 'already', not v_new);
end;
$$;
revoke all on function public.member_check_in(text) from public, anon, authenticated;
grant execute on function public.member_check_in(text) to authenticated;

-- The caller's own check-in time in this room, or null.
create or replace function public.member_my_check_in(p_room_code text)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select a.checked_in_at
    from private.room_lookup(p_room_code) r
    join public.meeting_attendance a on a.meeting_id = r.meeting_id
    join public.people p on p.id = a.person_id
   where (select auth.uid()) is not null and p.auth_user_id = (select auth.uid());
$$;
revoke all on function public.member_my_check_in(text) from public, anon, authenticated;
grant execute on function public.member_my_check_in(text) to authenticated;

-- Guest check-in ---------------------------------------------------------------------

-- A guest checks in from the room page through the server (gate secret,
-- Turnstile and honeypot on the server). Inputs as the /visit form: name,
-- an Indian mobile number, optional email and how they heard, the consent
-- tick (required) and the email opt-in. Returns what happened: came,
-- came_again, new or already (this mobile is already checked in here).
-- The rate limit (30 per ip_hash per hour) counts every attempt that
-- reaches it.
create or replace function public.room_guest_check_in(p_gate_secret text, p_ip_hash text, p_room_code text, p_full_name text,
                                                      p_phone text, p_email text, p_heard_from text, p_consent boolean,
                                                      p_email_opt_in boolean)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ip      text;
  v_name    text;
  v_key     text;
  v_email   text;
  v_heard   text;
  v_meeting uuid;
  v_date    date;
  v_reg     public.guest_registrations;
  v_stopped timestamptz;
  v_id      uuid;
  v_outcome text;
begin
  perform private.check_gate(p_gate_secret);
  v_ip := private.clean_text(p_ip_hash, 'ip_hash', 128, true);
  v_name := private.room_text(p_full_name, 'full_name', 100, false, true);
  v_key := private.mobile_key(p_phone);
  if v_key is null then
    perform private.invalid('phone', 'an Indian mobile number');
  end if;
  v_email := private.clean_email(p_email, 'email', false);
  v_heard := private.room_text(p_heard_from, 'heard_from', 100, false, false);
  if p_consent is not true then
    perform private.invalid('consent', 'consent is required');
  end if;
  v_meeting := private.room_for_check_in(p_room_code);
  select (m.starts_at at time zone 'Asia/Kolkata')::date into v_date from public.meetings m where m.id = v_meeting;
  perform private.take_hourly_limit('guest_check_in', v_ip, 30);

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('ptc.checkin.' || v_meeting || '.' || v_key));
  if exists (select 1 from public.meeting_guest_checkins c
               join public.guest_registrations g on g.id = c.registration_id
              where c.meeting_id = v_meeting and private.mobile_key(g.phone) = v_key) then
    return 'already';
  end if;

  -- 1. Registered for this meeting's date.
  select g.* into v_reg from public.guest_registrations g
   where private.mobile_key(g.phone) = v_key and g.visit_date = v_date
   order by g.created_at desc, g.id limit 1;
  if v_reg.id is not null then
    if v_reg.stage = 'registered' then
      update public.guest_registrations set stage = 'came', came_on = v_date where id = v_reg.id;
    end if;
    v_outcome := 'came';
  else
    -- 2. An earlier guest who came (or joined since).
    select g.* into v_reg from public.guest_registrations g
     where private.mobile_key(g.phone) = v_key and g.stage in ('came', 'came_again', 'joined')
     order by (g.stage = 'joined') desc, g.created_at desc, g.id limit 1;
    if v_reg.id is not null then
      if v_reg.stage in ('came', 'came_again') then
        update public.guest_registrations set stage = 'came_again', came_again_on = v_date where id = v_reg.id;
        v_outcome := 'came_again';
      else
        v_outcome := 'came';
      end if;
    end if;
  end if;

  if v_reg.id is not null then
    -- The guest asked for emails now: only when the registration has an email.
    if p_email_opt_in is true then
      update public.guest_registrations set email_opt_in_at = pg_catalog.now()
       where id = v_reg.id and email_opt_in_at is null and pg_catalog.btrim(coalesce(email, '')) <> '';
    end if;
    insert into public.meeting_guest_checkins (meeting_id, registration_id) values (v_meeting, v_reg.id);
    return v_outcome;
  end if;

  -- 3. New: a registration at Came, as the /visit form makes one.
  if v_email is not null then
    select pg_catalog.min(g.emails_stopped_at) into v_stopped
      from public.guest_registrations g
     where pg_catalog.lower(pg_catalog.btrim(g.email)) = pg_catalog.lower(v_email) and g.emails_stopped_at is not null;
  end if;
  insert into public.guest_registrations (full_name, phone, email, visit_date, heard_from, consent_at, email_opt_in_at,
                                          emails_stopped_at, stage, came_on)
  values (v_name, '+91 ' || pg_catalog.left(v_key, 5) || ' ' || pg_catalog.right(v_key, 5), v_email, v_date, v_heard, pg_catalog.now(),
          case when p_email_opt_in is true and v_email is not null then pg_catalog.now() end, v_stopped, 'came', v_date)
  returning id into v_id;
  insert into public.meeting_guest_checkins (meeting_id, registration_id) values (v_meeting, v_id);
  return 'new';
end;
$$;
revoke all on function public.room_guest_check_in(text, text, text, text, text, text, text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.room_guest_check_in(text, text, text, text, text, text, text, boolean, boolean) to anon, authenticated, service_role;

-- Host attendance ----------------------------------------------------------------------

-- The attendance of a meeting for its TMOD or an admin: counts, members in
-- (name, time, how), active members not in yet (people of kind member),
-- and guests: first name and time for the TMOD; admins also get the full
-- name and stage.
create or replace function public.member_meeting_attendance(p_meeting_number integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.room_host(p_meeting_number);
  v_admin boolean := public.is_admin();
begin
  return (
    select pg_catalog.jsonb_build_object(
             'meeting_number', m.number,
             'india_date', (m.starts_at at time zone 'Asia/Kolkata')::date,
             'check_in_open', (m.starts_at at time zone 'Asia/Kolkata')::date = (pg_catalog.now() at time zone 'Asia/Kolkata')::date,
             'counts', pg_catalog.jsonb_build_object(
               'members', (select pg_catalog.count(*) from public.meeting_attendance a where a.meeting_id = m.id),
               'guests', (select pg_catalog.count(*) from public.meeting_guest_checkins c where c.meeting_id = m.id)),
             'members_in', coalesce((
               select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                        'person_id', p.id, 'full_name', p.full_name, 'checked_in_at', a.checked_in_at, 'how', a.how)
                        order by a.checked_in_at, pg_catalog.lower(p.full_name), p.id)
                 from public.meeting_attendance a join public.people p on p.id = a.person_id
                where a.meeting_id = m.id), '[]'::jsonb),
             'members_not_in', coalesce((
               select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('person_id', p.id, 'full_name', p.full_name)
                        order by pg_catalog.lower(p.full_name), p.id)
                 from public.people p
                where p.kind = 'member'
                  and not exists (select 1 from public.meeting_attendance a where a.meeting_id = m.id and a.person_id = p.id)), '[]'::jsonb),
             'guests', coalesce((
               select pg_catalog.jsonb_agg(
                        case when v_admin then pg_catalog.jsonb_build_object(
                               'first_name', pg_catalog.split_part(pg_catalog.btrim(g.full_name), ' ', 1),
                               'checked_in_at', c.checked_in_at,
                               'registration_id', g.id, 'full_name', g.full_name, 'stage', g.stage)
                             else pg_catalog.jsonb_build_object(
                               'first_name', pg_catalog.split_part(pg_catalog.btrim(g.full_name), ' ', 1),
                               'checked_in_at', c.checked_in_at) end
                        order by c.checked_in_at, c.id)
                 from public.meeting_guest_checkins c join public.guest_registrations g on g.id = c.registration_id
                where c.meeting_id = m.id), '[]'::jsonb))
      from public.meetings m
     where m.id = v_meeting);
end;
$$;
revoke all on function public.member_meeting_attendance(integer) from public, anon, authenticated;
grant execute on function public.member_meeting_attendance(integer) to authenticated;

-- Marks a person present (how = host). The TMOD on the meeting's India
-- date; an admin any day. Marking again does nothing.
create or replace function public.member_mark_present(p_meeting_number integer, p_person_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.room_host(p_meeting_number);
begin
  if p_person_id is null or not exists (select 1 from public.people p where p.id = p_person_id) then
    perform private.invalid('person_id', 'unknown person');
  end if;
  if not public.is_admin()
     and (select (m.starts_at at time zone 'Asia/Kolkata')::date from public.meetings m where m.id = v_meeting)
         <> (pg_catalog.now() at time zone 'Asia/Kolkata')::date then
    raise exception 'check_in_closed' using errcode = 'PT409';
  end if;
  insert into public.meeting_attendance (meeting_id, person_id, how) values (v_meeting, p_person_id, 'host')
  on conflict (meeting_id, person_id) do nothing;
end;
$$;
revoke all on function public.member_mark_present(integer, uuid) from public, anon, authenticated;
grant execute on function public.member_mark_present(integer, uuid) to authenticated;

-- Admins only: takes a member off the attendance.
create or replace function public.member_unmark_present(p_meeting_number integer, p_person_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.room_host(p_meeting_number);
begin
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = 'PT403';
  end if;
  delete from public.meeting_attendance a where a.meeting_id = v_meeting and a.person_id = p_person_id;
end;
$$;
revoke all on function public.member_unmark_present(integer, uuid) from public, anon, authenticated;
grant execute on function public.member_unmark_present(integer, uuid) to authenticated;

-- Timer sheet ---------------------------------------------------------------------------

-- The rows of the timer sheet: every timed role (and Table Topics speaker on
-- the ballot) with its saved entry or the default limits, then every entry
-- with no such role (added by hand, or a role that changed since). row_key
-- is what the browser sends back: the source key, or entry:<id>. No person ids.
create or replace function private.timer_rows(p_meeting_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with roster as (
    select r.* from private.meeting_roster(p_meeting_id) r
     where r.kind in ('ice_breaker', 'speech', 'educational', 'evaluator', 'general_evaluator', 'table_topics')),
  merged as (
    select r.source_key as row_key, e.id as entry_id, coalesce(e.name, r.name) as name, r.kind,
           coalesce(e.green_seconds, (private.timer_defaults(r.kind))[1]) as green,
           coalesce(e.yellow_seconds, (private.timer_defaults(r.kind))[2]) as yellow,
           coalesce(e.red_seconds, (private.timer_defaults(r.kind))[3]) as red,
           e.duration_seconds as duration, false as added, r.ord, e.created_at
      from roster r
      left join public.timer_entries e on e.meeting_id = p_meeting_id and e.source_key = r.source_key
    union all
    select coalesce(e.source_key, 'entry:' || e.id), e.id, e.name, e.kind, e.green_seconds, e.yellow_seconds, e.red_seconds,
           e.duration_seconds, e.added_by_timer, 3, e.created_at
      from public.timer_entries e
     where e.meeting_id = p_meeting_id
       and (e.source_key is null or not exists (select 1 from roster r where r.source_key = e.source_key)))
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'row_key', x.row_key, 'entry_id', x.entry_id, 'name', x.name, 'kind', x.kind,
           'green_seconds', x.green, 'yellow_seconds', x.yellow, 'red_seconds', x.red,
           'duration_seconds', x.duration, 'result', private.timer_result(x.duration, x.green, x.red), 'added', x.added)
           order by private.timer_kind_order(x.kind), x.ord, x.created_at nulls first, pg_catalog.lower(x.name), x.row_key), '[]'::jsonb)
    from merged x;
$$;
revoke all on function private.timer_rows(uuid) from public;

create or replace function public.member_timer_sheet(p_meeting_number integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.tool_meeting(p_meeting_number, 'timer', false);
begin
  return (select pg_catalog.jsonb_build_object(
                   'meeting_number', m.number, 'title', m.title, 'starts_at', m.starts_at,
                   'india_date', (m.starts_at at time zone 'Asia/Kolkata')::date,
                   'rows', private.timer_rows(m.id))
            from public.meetings m where m.id = v_meeting);
end;
$$;
revoke all on function public.member_timer_sheet(integer) from public, anon, authenticated;
grant execute on function public.member_timer_sheet(integer) to authenticated;

-- Saves the limits and time (null clears the time) of one row: a role row
-- by its source key (made on first save, name and person from the role),
-- or an entry by entry:<id>. Returns the entry id.
create or replace function public.member_timer_save(p_meeting_number integer, p_row_key text, p_green integer, p_yellow integer,
                                                    p_red integer, p_duration integer)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.tool_meeting(p_meeting_number, 'timer', true);
  v_role record;
  v_id uuid;
begin
  perform private.check_timer_values(p_green, p_yellow, p_red, p_duration);
  if p_row_key ~ '^entry:[0-9a-f-]{36}$' then
    update public.timer_entries
       set green_seconds = p_green, yellow_seconds = p_yellow, red_seconds = p_red, duration_seconds = p_duration
     where meeting_id = v_meeting and id::text = pg_catalog.substr(p_row_key, 7)
    returning id into v_id;
    if v_id is null then
      perform private.invalid('row_key', 'not a row of this sheet');
    end if;
    return v_id;
  end if;
  select r.* into v_role from private.meeting_roster(v_meeting) r
   where r.source_key = p_row_key
     and r.kind in ('ice_breaker', 'speech', 'educational', 'evaluator', 'general_evaluator', 'table_topics');
  if v_role.source_key is null then
    update public.timer_entries
       set green_seconds = p_green, yellow_seconds = p_yellow, red_seconds = p_red, duration_seconds = p_duration
     where meeting_id = v_meeting and source_key = p_row_key
    returning id into v_id;
    if v_id is null then
      perform private.invalid('row_key', 'not a row of this sheet');
    end if;
    return v_id;
  end if;
  insert into public.timer_entries as e (meeting_id, person_id, source_key, name, kind, green_seconds, yellow_seconds, red_seconds,
                                         duration_seconds, added_by_timer)
  values (v_meeting, v_role.person_id, v_role.source_key, v_role.name, v_role.kind, p_green, p_yellow, p_red, p_duration, false)
  on conflict (meeting_id, source_key) where source_key is not null do update
     set person_id = excluded.person_id, name = excluded.name, kind = excluded.kind, green_seconds = excluded.green_seconds,
         yellow_seconds = excluded.yellow_seconds, red_seconds = excluded.red_seconds, duration_seconds = excluded.duration_seconds
  returning e.id into v_id;
  return v_id;
end;
$$;
revoke all on function public.member_timer_save(integer, text, integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.member_timer_save(integer, text, integer, integer, integer, integer) to authenticated;

-- Adds a row by hand (name and kind) with the kind's default limits.
create or replace function public.member_timer_add(p_meeting_number integer, p_name text, p_kind text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.tool_meeting(p_meeting_number, 'timer', true);
  v_name text;
  v_limits integer[];
  v_id uuid;
begin
  v_name := private.room_text(p_name, 'name', 100, false, true);
  v_limits := private.timer_defaults(p_kind);
  if v_limits is null then
    perform private.invalid('kind', 'unknown type');
  end if;
  insert into public.timer_entries (meeting_id, name, kind, green_seconds, yellow_seconds, red_seconds, added_by_timer)
  values (v_meeting, v_name, p_kind, v_limits[1], v_limits[2], v_limits[3], true)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.member_timer_add(integer, text, text) from public, anon, authenticated;
grant execute on function public.member_timer_add(integer, text, text) to authenticated;

-- Removes a row added by hand (PT409 not_added_row for a role's row).
create or replace function public.member_timer_remove(p_entry_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_number integer;
  v_added boolean;
begin
  if auth.uid() is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select m.number, e.added_by_timer into v_number, v_added
    from public.timer_entries e join public.meetings m on m.id = e.meeting_id where e.id = p_entry_id;
  if v_number is null then
    raise exception 'entry_not_found' using errcode = 'PT404';
  end if;
  perform private.tool_meeting(v_number, 'timer', true);
  if not v_added then
    raise exception 'not_added_row' using errcode = 'PT409';
  end if;
  delete from public.timer_entries where id = p_entry_id;
end;
$$;
revoke all on function public.member_timer_remove(uuid) from public, anon, authenticated;
grant execute on function public.member_timer_remove(uuid) to authenticated;

-- Ah-counter sheet ---------------------------------------------------------------------

-- Everyone who speaks, once each (by person, else by name with case
-- ignored; their first role by source key).
create or replace function private.ah_roster(p_meeting_id uuid)
returns table (source_key text, person_id uuid, name text)
language sql
stable
set search_path = ''
as $$
  select distinct on (coalesce(r.person_id::text, pg_catalog.lower(r.name))) r.source_key, r.person_id, r.name
    from private.meeting_roster(p_meeting_id) r
   order by coalesce(r.person_id::text, pg_catalog.lower(r.name)), r.ord, r.source_key;
$$;
revoke all on function private.ah_roster(uuid) from public;

create or replace function private.ah_counts(e public.ah_counter_entries)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
           'ah', coalesce(e.ah_count, 0), 'um', coalesce(e.um_count, 0), 'er', coalesce(e.er_count, 0),
           'so', coalesce(e.so_count, 0), 'and', coalesce(e.and_count, 0), 'like', coalesce(e.like_count, 0),
           'you_know', coalesce(e.you_know_count, 0), 'repeat', coalesce(e.repeat_count, 0), 'other', coalesce(e.other_count, 0),
           'total', coalesce(e.ah_count, 0) + coalesce(e.um_count, 0) + coalesce(e.er_count, 0) + coalesce(e.so_count, 0)
                    + coalesce(e.and_count, 0) + coalesce(e.like_count, 0) + coalesce(e.you_know_count, 0)
                    + coalesce(e.repeat_count, 0) + coalesce(e.other_count, 0));
$$;
revoke all on function private.ah_counts(public.ah_counter_entries) from public;

create or replace function private.ah_rows(p_meeting_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with roster as (select * from private.ah_roster(p_meeting_id)),
  merged as (
    select r.source_key as row_key, e.id as entry_id, coalesce(e.name, r.name) as name, private.ah_counts(e) as counts,
           false as added, 1 as ord, e.created_at
      from roster r
      left join public.ah_counter_entries e on e.meeting_id = p_meeting_id and e.source_key = r.source_key
    union all
    select coalesce(e.source_key, 'entry:' || e.id), e.id, e.name, private.ah_counts(e), e.added_by_counter, 2, e.created_at
      from public.ah_counter_entries e
     where e.meeting_id = p_meeting_id
       and (e.source_key is null or not exists (select 1 from roster r where r.source_key = e.source_key)))
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'row_key', x.row_key, 'entry_id', x.entry_id, 'name', x.name, 'counts', x.counts, 'added', x.added)
           order by x.ord, pg_catalog.lower(x.name), x.created_at, x.row_key), '[]'::jsonb)
    from merged x;
$$;
revoke all on function private.ah_rows(uuid) from public;

create or replace function public.member_ah_sheet(p_meeting_number integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.tool_meeting(p_meeting_number, 'ah_counter', false);
begin
  return (select pg_catalog.jsonb_build_object(
                   'meeting_number', m.number, 'title', m.title, 'starts_at', m.starts_at,
                   'india_date', (m.starts_at at time zone 'Asia/Kolkata')::date,
                   'rows', private.ah_rows(m.id))
            from public.meetings m where m.id = v_meeting);
end;
$$;
revoke all on function public.member_ah_sheet(integer) from public, anon, authenticated;
grant execute on function public.member_ah_sheet(integer) to authenticated;

-- One tap: adds 1 (or with -1 takes 1 off, never below 0) to one word of
-- one row; the row is made on the first tap. Returns the row's counts.
create or replace function public.member_ah_bump(p_meeting_number integer, p_row_key text, p_word text, p_delta integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.tool_meeting(p_meeting_number, 'ah_counter', true);
  v_role record;
  v_row public.ah_counter_entries;
  d integer := p_delta;
begin
  if p_word is null or p_word not in ('ah', 'um', 'er', 'so', 'and', 'like', 'you_know', 'repeat', 'other') then
    perform private.invalid('word', 'unknown word');
  end if;
  if p_delta is null or p_delta not in (1, -1) then
    perform private.invalid('delta', '1 or -1');
  end if;
  if p_row_key ~ '^entry:[0-9a-f-]{36}$' then
    select e.* into v_row from public.ah_counter_entries e
     where e.meeting_id = v_meeting and e.id::text = pg_catalog.substr(p_row_key, 7);
  else
    select r.* into v_role from private.ah_roster(v_meeting) r where r.source_key = p_row_key;
    if v_role.source_key is not null then
      insert into public.ah_counter_entries (meeting_id, person_id, source_key, name)
      values (v_meeting, v_role.person_id, v_role.source_key, v_role.name)
      on conflict (meeting_id, source_key) where source_key is not null do nothing;
    end if;
    select e.* into v_row from public.ah_counter_entries e where e.meeting_id = v_meeting and e.source_key = p_row_key;
  end if;
  if v_row.id is null then
    perform private.invalid('row_key', 'not a row of this sheet');
  end if;
  update public.ah_counter_entries e
     set ah_count = least(999, greatest(0, e.ah_count + case when p_word = 'ah' then d else 0 end)),
         um_count = least(999, greatest(0, e.um_count + case when p_word = 'um' then d else 0 end)),
         er_count = least(999, greatest(0, e.er_count + case when p_word = 'er' then d else 0 end)),
         so_count = least(999, greatest(0, e.so_count + case when p_word = 'so' then d else 0 end)),
         and_count = least(999, greatest(0, e.and_count + case when p_word = 'and' then d else 0 end)),
         like_count = least(999, greatest(0, e.like_count + case when p_word = 'like' then d else 0 end)),
         you_know_count = least(999, greatest(0, e.you_know_count + case when p_word = 'you_know' then d else 0 end)),
         repeat_count = least(999, greatest(0, e.repeat_count + case when p_word = 'repeat' then d else 0 end)),
         other_count = least(999, greatest(0, e.other_count + case when p_word = 'other' then d else 0 end))
   where e.id = v_row.id
  returning e.* into v_row;
  return private.ah_counts(v_row);
end;
$$;
revoke all on function public.member_ah_bump(integer, text, text, integer) from public, anon, authenticated;
grant execute on function public.member_ah_bump(integer, text, text, integer) to authenticated;

create or replace function public.member_ah_add(p_meeting_number integer, p_name text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.tool_meeting(p_meeting_number, 'ah_counter', true);
  v_id uuid;
begin
  insert into public.ah_counter_entries (meeting_id, name, added_by_counter)
  values (v_meeting, private.room_text(p_name, 'name', 100, false, true), true)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.member_ah_add(integer, text) from public, anon, authenticated;
grant execute on function public.member_ah_add(integer, text) to authenticated;

create or replace function public.member_ah_remove(p_entry_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_number integer;
  v_added boolean;
begin
  if auth.uid() is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select m.number, e.added_by_counter into v_number, v_added
    from public.ah_counter_entries e join public.meetings m on m.id = e.meeting_id where e.id = p_entry_id;
  if v_number is null then
    raise exception 'entry_not_found' using errcode = 'PT404';
  end if;
  perform private.tool_meeting(v_number, 'ah_counter', true);
  if not v_added then
    raise exception 'not_added_row' using errcode = 'PT409';
  end if;
  delete from public.ah_counter_entries where id = p_entry_id;
end;
$$;
revoke all on function public.member_ah_remove(uuid) from public, anon, authenticated;
grant execute on function public.member_ah_remove(uuid) to authenticated;

-- A member's own stats and tools ----------------------------------------------------------

-- The caller's own timings and filler counts, by meeting, newest first. Only
-- rows that name the caller's person. [] when none or not linked.
create or replace function public.member_my_meeting_stats()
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
    return '[]'::jsonb;
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'meeting_number', m.number, 'title', m.title, 'starts_at', m.starts_at,
             'timings', coalesce((
               select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                        'kind', t.kind, 'duration_seconds', t.duration_seconds, 'green_seconds', t.green_seconds,
                        'yellow_seconds', t.yellow_seconds, 'red_seconds', t.red_seconds,
                        'result', private.timer_result(t.duration_seconds, t.green_seconds, t.red_seconds))
                        order by private.timer_kind_order(t.kind), t.created_at)
                 from public.timer_entries t
                where t.meeting_id = m.id and t.person_id = v_person and t.duration_seconds is not null), '[]'::jsonb),
             'fillers', (
               select pg_catalog.jsonb_build_object(
                        'ah', pg_catalog.sum(a.ah_count), 'um', pg_catalog.sum(a.um_count), 'er', pg_catalog.sum(a.er_count),
                        'so', pg_catalog.sum(a.so_count), 'and', pg_catalog.sum(a.and_count), 'like', pg_catalog.sum(a.like_count),
                        'you_know', pg_catalog.sum(a.you_know_count), 'repeat', pg_catalog.sum(a.repeat_count),
                        'other', pg_catalog.sum(a.other_count),
                        'total', pg_catalog.sum(a.ah_count + a.um_count + a.er_count + a.so_count + a.and_count + a.like_count
                                                + a.you_know_count + a.repeat_count + a.other_count))
                 from public.ah_counter_entries a
                where a.meeting_id = m.id and a.person_id = v_person
               having pg_catalog.count(*) > 0))
             order by m.starts_at desc, m.number desc)
      from public.meetings m
     where exists (select 1 from public.timer_entries t where t.meeting_id = m.id and t.person_id = v_person and t.duration_seconds is not null)
        or exists (select 1 from public.ah_counter_entries a where a.meeting_id = m.id and a.person_id = v_person)), '[]'::jsonb);
end;
$$;
revoke all on function public.member_my_meeting_stats() from public, anon, authenticated;
grant execute on function public.member_my_meeting_stats() to authenticated;

-- Published meetings from 7 days ago to 7 days ahead (India dates) where
-- the caller holds the Timer or Ah-Counter role, for links on My profile.
create or replace function public.member_my_meeting_tools()
returns table (meeting_number integer, starts_at timestamptz, tool text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.number, m.starts_at, r.kind
    from public.meetings m
    cross join lateral private.meeting_roster(m.id) r
    join public.people p on p.id = r.person_id
   where (select auth.uid()) is not null and p.auth_user_id = (select auth.uid())
     and m.status = 'published'
     and r.kind in ('timer', 'ah_counter')
     and (m.starts_at at time zone 'Asia/Kolkata')::date
         between (pg_catalog.now() at time zone 'Asia/Kolkata')::date - 7 and (pg_catalog.now() at time zone 'Asia/Kolkata')::date + 7
   group by m.number, m.starts_at, r.kind
   order by m.starts_at, r.kind;
$$;
revoke all on function public.member_my_meeting_tools() from public, anon, authenticated;
grant execute on function public.member_my_meeting_tools() to authenticated;

-- Vote results: as before, plus not_in_time (pick A: a tag only) ---------------------------

-- Whether a timed row of the candidate's kind (Best Speaker: speeches; Best
-- Evaluator: evaluators; Best Table Topics: Table Topics; Best Role Player:
-- the General Evaluator) is Under or Over, matched by person or by name.
create or replace function private.not_in_time(p_meeting_id uuid, p_category text, p_name text, p_person_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.timer_entries t
     where t.meeting_id = p_meeting_id
       and private.timer_result(t.duration_seconds, t.green_seconds, t.red_seconds) in ('under', 'over')
       and t.kind = any (case p_category
                           when 'best_speaker' then array['ice_breaker', 'speech', 'educational']
                           when 'best_evaluator' then array['evaluator']
                           when 'best_table_topics' then array['table_topics']
                           else array['general_evaluator'] end)
       and ((p_person_id is not null and t.person_id = p_person_id)
            or pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(t.name), '\s+', ' ', 'g'))
               = pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(p_name), '\s+', ' ', 'g'))));
$$;
revoke all on function private.not_in_time(uuid, text, text, uuid) from public;

drop function if exists public.member_vote_results(integer);
create function public.member_vote_results(p_meeting_number integer)
returns table (category text, candidate_id uuid, name text, person_id uuid, votes bigint, not_in_time boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.room_host(p_meeting_number);
begin
  return query
  select c.category, c.id, c.name, c.person_id,
         (select pg_catalog.count(*) from private.votes v where v.candidate_id = c.id),
         private.not_in_time(v_meeting, c.category, c.name, c.person_id)
    from public.vote_candidates c
   where c.meeting_id = v_meeting
   order by pg_catalog.array_position(array['best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player'], c.category),
            5 desc, pg_catalog.lower(c.name), c.id;
end;
$$;
revoke all on function public.member_vote_results(integer) from public, anon, authenticated;
grant execute on function public.member_vote_results(integer) to authenticated;

-- Retention: as 20261221090000_feedback_voting.sql, plus timer and
-- ah-counter rows 24 months after the meeting. Attendance is kept.

create or replace function private.run_retention()
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_guests    integer;
  v_contacts  integer;
  v_rsvps     integer;
  v_guestbook integer;
  v_audit     integer;
  v_limits    integer;
  v_t360      integer;
  v_runs      integer;
  v_visits    integer;
  v_wlog      integer;
  v_wruns     integer;
  v_gruns     integer;
  v_slips     integer;
  v_ratings   integer;
  v_ballots   integer;
  v_cands     integer;
  v_timer     integer;
  v_ah        integer;
begin
  delete from public.guest_registrations
   where created_at < pg_catalog.now() - interval '12 months';
  get diagnostics v_guests = row_count;

  delete from public.contact_messages
   where created_at < pg_catalog.now() - interval '12 months';
  get diagnostics v_contacts = row_count;

  delete from public.rsvps r
   using public.meetings m
   where m.id = r.meeting_id
     and coalesce(m.ends_at, m.starts_at) < pg_catalog.now() - interval '3 months';
  get diagnostics v_rsvps = row_count;

  delete from public.guestbook_entries
   where status = 'rejected'
     and coalesce(reviewed_at, created_at) < pg_catalog.now() - interval '3 months';
  get diagnostics v_guestbook = row_count;

  delete from public.audit_log
   where at < pg_catalog.now() - interval '24 months';
  get diagnostics v_audit = row_count;

  delete from private.form_rate_limits
   where created_at < pg_catalog.now() - interval '1 day';
  get diagnostics v_limits = row_count;

  update public.meeting_roles r
     set t360_name = null
    from public.t360_meetings t
   where t.t360_meeting_id = r.t360_meeting_id
     and r.t360_name is not null
     and t.meeting_date < (pg_catalog.now() at time zone 'Asia/Kolkata')::date - interval '3 months';
  get diagnostics v_t360 = row_count;

  delete from public.t360_sync_runs
   where ran_at < pg_catalog.now() - interval '90 days';
  get diagnostics v_runs = row_count;

  delete from public.site_visits
   where occurred_at < pg_catalog.now() - interval '13 months';
  get diagnostics v_visits = row_count;

  delete from public.weekly_email_log l
   using public.meetings m
   where m.id = l.meeting_id
     and coalesce(m.ends_at, m.starts_at) < pg_catalog.now() - interval '3 months';
  get diagnostics v_wlog = row_count;

  delete from public.weekly_email_runs
   where ran_at < pg_catalog.now() - interval '90 days';
  get diagnostics v_wruns = row_count;

  delete from public.guest_email_runs
   where ran_at < pg_catalog.now() - interval '90 days';
  get diagnostics v_gruns = row_count;

  delete from public.feedback_slips
   where created_at < pg_catalog.now() - interval '12 months';
  get diagnostics v_slips = row_count;

  delete from public.meeting_ratings
   where created_at < pg_catalog.now() - interval '12 months';
  get diagnostics v_ratings = row_count;

  -- Ballots take their votes with them; candidates too (votes cascade).
  delete from private.vote_ballots b
   using public.meetings m
   where m.id = b.meeting_id
     and coalesce(m.ends_at, m.starts_at) < pg_catalog.now() - interval '3 months';
  get diagnostics v_ballots = row_count;

  delete from public.vote_candidates c
   using public.meetings m
   where m.id = c.meeting_id
     and coalesce(m.ends_at, m.starts_at) < pg_catalog.now() - interval '3 months';
  get diagnostics v_cands = row_count;

  delete from public.timer_entries t
   using public.meetings m
   where m.id = t.meeting_id
     and coalesce(m.ends_at, m.starts_at) < pg_catalog.now() - interval '24 months';
  get diagnostics v_timer = row_count;

  delete from public.ah_counter_entries a
   using public.meetings m
   where m.id = a.meeting_id
     and coalesce(m.ends_at, m.starts_at) < pg_catalog.now() - interval '24 months';
  get diagnostics v_ah = row_count;

  return pg_catalog.jsonb_build_object(
    'guest_registrations', v_guests, 'contact_messages', v_contacts,
    'rsvps', v_rsvps, 'guestbook_entries', v_guestbook, 'audit_log', v_audit,
    'form_rate_limits', v_limits, 't360_names_cleared', v_t360, 't360_sync_runs', v_runs,
    'site_visits', v_visits, 'weekly_email_log', v_wlog, 'weekly_email_runs', v_wruns,
    'guest_email_runs', v_gruns, 'feedback_slips', v_slips, 'meeting_ratings', v_ratings,
    'vote_ballots', v_ballots, 'vote_candidates', v_cands,
    'timer_entries', v_timer, 'ah_counter_entries', v_ah);
end;
$$;
revoke all on function private.run_retention() from public;

-- Assertions: fail loudly if anything above did not land as intended. ---------

do $$
declare
  t text;
  f text;
begin
  foreach t in array array['public.meeting_attendance', 'public.meeting_guest_checkins', 'public.timer_entries', 'public.ah_counter_entries'] loop
    if not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = t::regclass) then
      raise exception 'meeting_day_assert: RLS is off on %', t;
    end if;
    if pg_catalog.has_table_privilege('anon', t, 'select,insert,update,delete,truncate') then
      raise exception 'meeting_day_assert: anon can reach %', t;
    end if;
    if pg_catalog.has_table_privilege('authenticated', t, 'insert,update,delete,truncate') then
      raise exception 'meeting_day_assert: authenticated can write %', t;
    end if;
  end loop;
  foreach f in array array['public.member_check_in(text)', 'public.member_my_check_in(text)',
                           'public.member_meeting_attendance(integer)', 'public.member_mark_present(integer, uuid)',
                           'public.member_unmark_present(integer, uuid)', 'public.member_timer_sheet(integer)',
                           'public.member_timer_save(integer, text, integer, integer, integer, integer)',
                           'public.member_timer_add(integer, text, text)', 'public.member_timer_remove(uuid)',
                           'public.member_ah_sheet(integer)', 'public.member_ah_bump(integer, text, text, integer)',
                           'public.member_ah_add(integer, text)', 'public.member_ah_remove(uuid)',
                           'public.member_my_meeting_stats()', 'public.member_my_meeting_tools()',
                           'public.member_vote_results(integer)'] loop
    if pg_catalog.has_function_privilege('anon', f, 'execute') or not pg_catalog.has_function_privilege('authenticated', f, 'execute') then
      raise exception 'meeting_day_assert: % must be for authenticated only', f;
    end if;
  end loop;
  if not pg_catalog.has_function_privilege('anon', 'public.room_guest_check_in(text, text, text, text, text, text, text, boolean, boolean)', 'execute') then
    raise exception 'meeting_day_assert: anon cannot execute room_guest_check_in';
  end if;
  foreach t in array array['timer_entries', 'ah_counter_entries', 'vote_candidates', 'feedback_slips', 'guest_email_runs'] loop
    if pg_catalog.strpos(pg_catalog.pg_get_functiondef('private.run_retention()'::regprocedure), t) = 0 then
      raise exception 'meeting_day_assert: the retention job does not clean %', t;
    end if;
  end loop;
end;
$$;
