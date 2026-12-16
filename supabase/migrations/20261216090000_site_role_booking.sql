-- PTC website: role booking on the website, slice 1.
-- Spec "Role booking on the website" (confirmed by Suresh). Members keep
-- booking in T360 through December 2026; an admin switches each meeting to
-- website booking, one at a time.
--
--   meetings.role_booking: 't360' (default, every existing meeting) or
--     'site'. Going back to 't360' is refused while any slot of the meeting
--     is booked (PT409 site_bookings_exist): clear the bookings first.
--   meeting_role_slots: the role slots of a meeting, each open, held by a
--     person (person_id) or by a guest typed by an admin (guest_name), with
--     the holder's details (speech, Grammarian, Toastmaster of the Day).
--     Admin only, like the other admin tables; audited. A change of holder
--     clears the details (trigger), so a new holder never inherits them.
--
-- Members act only through these functions (SECURITY DEFINER, authenticated
-- only), always as the people row whose auth_user_id = auth.uid():
--   member_book_role(slot), member_withdraw_role(slot),
--   member_update_role_details(slot, ...), member_my_roles().
-- Rules for members (admins writing the table are not bound by them):
--   * only a published meeting with role_booking 'site' (else PT404
--     slot_not_found);
--   * no booking, withdraw or edit once the meeting has started (PT409
--     meeting_started); withdraw only until 24 hours before the start
--     (PT409 withdraw_closed);
--   * one role per member per meeting; Table Topics Speaker slots do not
--     count, but a member holds at most one of them (PT409
--     already_has_role);
--   * a slot someone else holds is PT409 just_taken. Bookings of one
--     meeting are serialised by a row lock on the meeting, and the update
--     is conditional on the slot being open, so of two members booking the
--     same slot at once exactly one wins;
--   * only your own slot can be withdrawn or edited (PT403 not_your_role).
--
-- Read door public_meeting_slots(p_number): the slots of a published
-- website-booked meeting. display_name is the person's name only with
-- consent_profile, 'Guest' for a guest typed by an admin, else null.
-- public_meeting_roles(p_number) now returns nothing for a website-booked
-- meeting, so the T360 copy (which the sync still writes) never shows for
-- it. The sync itself never touches meeting_role_slots.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again.

set local lock_timeout = '3s';

-- meetings.role_booking --------------------------------------------------

alter table public.meetings
  add column if not exists role_booking text not null default 't360'
    constraint meetings_role_booking_check check (role_booking in ('t360', 'site'));

comment on column public.meetings.role_booking is
  'Where members book roles: t360 (default) or site (meeting_role_slots). Back to t360 only with no site bookings.';

-- meeting_role_slots ------------------------------------------------------

create table if not exists public.meeting_role_slots (
  id              uuid primary key default gen_random_uuid(),
  meeting_id      uuid not null references public.meetings (id) on delete cascade,
  role_name       text not null
                  check (char_length(btrim(role_name)) between 1 and 80
                         and role_name !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]'),
  person_id       uuid references public.people (id) on delete set null,
  guest_name      text
                  check (char_length(btrim(guest_name)) between 1 and 100
                         and guest_name !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]'),
  speech_title    text check (char_length(speech_title) <= 150 and speech_title !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]'),
  pathways_path   text check (char_length(pathways_path) <= 150 and pathways_path !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]'),
  pathways_level  integer check (pathways_level between 1 and 5),
  project         text check (char_length(project) <= 150 and project !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]'),
  minutes_min     integer check (minutes_min between 1 and 60),
  minutes_max     integer check (minutes_max between 1 and 60),
  word            text check (char_length(word) <= 50 and word !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]'),
  idiom           text check (char_length(idiom) <= 150 and idiom !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]'),
  quote           text check (char_length(quote) <= 150 and quote !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]'),
  theme           text check (char_length(theme) <= 150 and theme !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]'),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint meeting_role_slots_one_holder check (person_id is null or guest_name is null),
  constraint meeting_role_slots_minutes_order check (minutes_min <= minutes_max),
  constraint meeting_role_slots_open_has_no_details check (
    person_id is not null or guest_name is not null
    or (speech_title is null and pathways_path is null and pathways_level is null and project is null
        and minutes_min is null and minutes_max is null and word is null and idiom is null
        and quote is null and theme is null))
);
revoke all on table public.meeting_role_slots from public, anon, authenticated;
alter table public.meeting_role_slots enable row level security;
create unique index if not exists meeting_role_slots_name_key
  on public.meeting_role_slots (meeting_id, lower(regexp_replace(btrim(role_name), '\s+', ' ', 'g')));
create index if not exists meeting_role_slots_person_idx on public.meeting_role_slots (person_id);

comment on table public.meeting_role_slots is
  'Role slots of a website-booked meeting: open, a person or an admin-typed guest, with the holder''s details. Admin only; members use the member_* functions.';

grant select, insert, update, delete on table public.meeting_role_slots to authenticated;
drop policy if exists admin_all on public.meeting_role_slots;
create policy admin_all on public.meeting_role_slots for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create or replace trigger set_updated_at before update on public.meeting_role_slots
  for each row execute function private.set_updated_at();
create or replace trigger audit_row_change after insert or update or delete on public.meeting_role_slots
  for each row execute function private.audit_row_change();

-- A new holder (or none) starts with no details.
create or replace function private.slot_holder_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.person_id, new.guest_name) is distinct from (old.person_id, old.guest_name) then
    new.speech_title := null; new.pathways_path := null; new.pathways_level := null; new.project := null;
    new.minutes_min := null; new.minutes_max := null; new.word := null; new.idiom := null;
    new.quote := null; new.theme := null;
  end if;
  return new;
end;
$$;
revoke all on function private.slot_holder_change() from public;
create or replace trigger slot_holder_change before update on public.meeting_role_slots
  for each row execute function private.slot_holder_change();

-- Back to T360 only with no website bookings.
create or replace function private.guard_role_booking_switch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.role_booking = 'site' and new.role_booking <> 'site'
     and exists (select 1 from public.meeting_role_slots s
                  where s.meeting_id = new.id and (s.person_id is not null or s.guest_name is not null)) then
    raise exception 'site_bookings_exist' using errcode = 'PT409';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_role_booking_switch() from public;
create or replace trigger guard_role_booking_switch before update of role_booking on public.meetings
  for each row execute function private.guard_role_booking_switch();

-- What a slot is, by its name (cleaned, lower case): 'speech', 'grammarian',
-- 'tmod', 'table_topics', or null for any other role.
create or replace function private.slot_kind(p_role_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when n ~ '^(prepared speaker|ice ?breaker( speech)?|educational speaker|keynote speakers?)( [0-9]{1,2})?$' then 'speech'
    when n = 'grammarian' then 'grammarian'
    when n ~ '^(toastmaster of the day|tmod)$' then 'tmod'
    when n ~ '^table topics? speaker( [0-9]{1,2})?$' then 'table_topics'
  end
  from (select pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(p_role_name), '\s+', ' ', 'g')) as n) x;
$$;
revoke all on function private.slot_kind(text) from public;

-- The caller's people row, or an error.
create or replace function private.member_person_id()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_person uuid;
begin
  if v_uid is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select p.id into v_person from public.people p where p.auth_user_id = v_uid;
  if v_person is null then
    raise exception 'no_linked_person' using errcode = 'PT404';
  end if;
  return v_person;
end;
$$;
revoke all on function private.member_person_id() from public;

-- Member functions ----------------------------------------------------------

create or replace function public.member_book_role(p_slot_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_person uuid := private.member_person_id();
  v_meeting record;
  v_slot record;
  v_kind text;
begin
  -- Lock the meeting: bookings of one meeting happen one at a time.
  select m.id, m.starts_at into v_meeting
    from public.meeting_role_slots s
    join public.meetings m on m.id = s.meeting_id
   where s.id = p_slot_id and m.status = 'published' and m.role_booking = 'site'
     for no key update of m;
  if v_meeting.id is null then
    raise exception 'slot_not_found' using errcode = 'PT404';
  end if;
  if pg_catalog.now() >= v_meeting.starts_at then
    raise exception 'meeting_started' using errcode = 'PT409';
  end if;

  select s.person_id, s.guest_name, s.role_name into v_slot from public.meeting_role_slots s where s.id = p_slot_id;
  if v_slot.person_id = v_person then
    return;  -- already yours
  end if;
  if v_slot.person_id is not null or v_slot.guest_name is not null then
    raise exception 'just_taken' using errcode = 'PT409';
  end if;

  -- One role per meeting; Table Topics Speaker slots count only among themselves.
  v_kind := coalesce(private.slot_kind(v_slot.role_name), '');
  if exists (select 1 from public.meeting_role_slots s
              where s.meeting_id = v_meeting.id and s.person_id = v_person
                and (coalesce(private.slot_kind(s.role_name), '') = 'table_topics') = (v_kind = 'table_topics')) then
    raise exception 'already_has_role' using errcode = 'PT409';
  end if;

  update public.meeting_role_slots
     set person_id = v_person
   where id = p_slot_id and person_id is null and guest_name is null;
  if not found then
    raise exception 'just_taken' using errcode = 'PT409';
  end if;
end;
$$;
revoke all on function public.member_book_role(uuid) from public, anon, authenticated;
grant execute on function public.member_book_role(uuid) to authenticated;

create or replace function public.member_withdraw_role(p_slot_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_person uuid := private.member_person_id();
  v_row record;
begin
  select m.id, m.starts_at, s.person_id into v_row
    from public.meeting_role_slots s
    join public.meetings m on m.id = s.meeting_id
   where s.id = p_slot_id and m.status = 'published' and m.role_booking = 'site'
     for no key update of m;
  if v_row.id is null then
    raise exception 'slot_not_found' using errcode = 'PT404';
  end if;
  if v_row.person_id is distinct from v_person then
    raise exception 'not_your_role' using errcode = 'PT403';
  end if;
  if pg_catalog.now() >= v_row.starts_at then
    raise exception 'meeting_started' using errcode = 'PT409';
  end if;
  if pg_catalog.now() >= v_row.starts_at - interval '24 hours' then
    raise exception 'withdraw_closed' using errcode = 'PT409';
  end if;
  update public.meeting_role_slots set person_id = null where id = p_slot_id and person_id = v_person;
end;
$$;
revoke all on function public.member_withdraw_role(uuid) from public, anon, authenticated;
grant execute on function public.member_withdraw_role(uuid) to authenticated;

-- A detail as stored: spaces collapsed and trimmed, blank is none; a control
-- or format character, or more than p_max characters, is PT400 invalid_input
-- with the field name in detail.
create or replace function private.slot_detail_text(p_value text, p_field text, p_max integer)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := nullif(pg_catalog.btrim(pg_catalog.regexp_replace(p_value, '[ \t\r\n]+', ' ', 'g')), '');
begin
  if v ~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]' or pg_catalog.char_length(v) > p_max then
    raise exception 'invalid_input' using errcode = 'PT400', detail = p_field;
  end if;
  return v;
end;
$$;
revoke all on function private.slot_detail_text(text, text, integer) from public;

create or replace function public.member_update_role_details(
  p_slot_id uuid,
  p_speech_title text,
  p_pathways_path text,
  p_pathways_level integer,
  p_project text,
  p_minutes_min integer,
  p_minutes_max integer,
  p_word text,
  p_idiom text,
  p_quote text,
  p_theme text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_person uuid := private.member_person_id();
  v_row record;
  v_kind text;
  v_title text := private.slot_detail_text(p_speech_title, 'speech_title', 150);
  v_path text := private.slot_detail_text(p_pathways_path, 'pathways_path', 150);
  v_project text := private.slot_detail_text(p_project, 'project', 150);
  v_word text := private.slot_detail_text(p_word, 'word', 50);
  v_idiom text := private.slot_detail_text(p_idiom, 'idiom', 150);
  v_quote text := private.slot_detail_text(p_quote, 'quote', 150);
  v_theme text := private.slot_detail_text(p_theme, 'theme', 150);
begin
  select m.id, m.starts_at, s.person_id, s.role_name into v_row
    from public.meeting_role_slots s
    join public.meetings m on m.id = s.meeting_id
   where s.id = p_slot_id and m.status = 'published' and m.role_booking = 'site';
  if v_row.id is null then
    raise exception 'slot_not_found' using errcode = 'PT404';
  end if;
  if v_row.person_id is distinct from v_person then
    raise exception 'not_your_role' using errcode = 'PT403';
  end if;
  if pg_catalog.now() >= v_row.starts_at then
    raise exception 'meeting_started' using errcode = 'PT409';
  end if;

  if p_pathways_level not between 1 and 5 then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'pathways_level';
  end if;
  if p_minutes_min not between 1 and 60 then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'minutes_min';
  end if;
  if p_minutes_max not between 1 and 60 or p_minutes_min > p_minutes_max then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'minutes_max';
  end if;

  -- Only the details of this kind of role.
  v_kind := private.slot_kind(v_row.role_name);
  if v_kind is distinct from 'speech' and coalesce(v_title, v_path, v_project, p_pathways_level::text, p_minutes_min::text, p_minutes_max::text) is not null then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'speech';
  end if;
  if v_kind is distinct from 'grammarian' and coalesce(v_word, v_idiom, v_quote) is not null then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'grammarian';
  end if;
  if v_kind is distinct from 'tmod' and v_theme is not null then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'theme';
  end if;

  update public.meeting_role_slots
     set speech_title = v_title, pathways_path = v_path, pathways_level = p_pathways_level, project = v_project,
         minutes_min = p_minutes_min, minutes_max = p_minutes_max,
         word = v_word, idiom = v_idiom, quote = v_quote, theme = v_theme
   where id = p_slot_id and person_id = v_person;
end;
$$;
revoke all on function public.member_update_role_details(uuid, text, text, integer, text, integer, integer, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.member_update_role_details(uuid, text, text, integer, text, integer, integer, text, text, text, text)
  to authenticated;

-- The caller's own slots in website-booked, published meetings that have
-- not ended, soonest first, with their details. No rows when not linked.
create or replace function public.member_my_roles()
returns table (
  slot_id uuid,
  meeting_number integer,
  starts_at timestamptz,
  role_name text,
  speech_title text,
  pathways_path text,
  pathways_level integer,
  project text,
  minutes_min integer,
  minutes_max integer,
  word text,
  idiom text,
  quote text,
  theme text
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, m.number, m.starts_at, s.role_name, s.speech_title, s.pathways_path, s.pathways_level, s.project,
         s.minutes_min, s.minutes_max, s.word, s.idiom, s.quote, s.theme
    from public.meeting_role_slots s
    join public.meetings m on m.id = s.meeting_id
    join public.people p on p.id = s.person_id
   where p.auth_user_id = (select auth.uid())
     and (select auth.uid()) is not null
     and m.status = 'published'
     and m.role_booking = 'site'
     and coalesce(m.ends_at, m.starts_at) > pg_catalog.now()
   order by m.starts_at, s.role_name;
$$;
revoke all on function public.member_my_roles() from public, anon, authenticated;
grant execute on function public.member_my_roles() to authenticated;

-- Read doors ------------------------------------------------------------------

create or replace function public.public_meeting_slots(p_number integer)
returns table (slot_id uuid, role_name text, status text, display_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id,
         s.role_name,
         case when s.person_id is not null or s.guest_name is not null then 'booked' else 'open' end,
         case when s.guest_name is not null then 'Guest'
              when p.consent_profile then p.full_name end
    from public.meetings m
    join public.meeting_role_slots s on s.meeting_id = m.id
    left join public.people p on p.id = s.person_id
   where m.number = p_number and m.status = 'published' and m.role_booking = 'site'
   order by s.role_name, s.id;
$$;
revoke all on function public.public_meeting_slots(integer) from public, anon, authenticated;
grant execute on function public.public_meeting_slots(integer) to anon, authenticated, service_role;

-- As before (20261211090000_role_board.sql), but never for a meeting booked
-- on the website.
create or replace function public.public_meeting_roles(p_number integer)
returns table (role_name text, classification text, status text, display_name text,
               agenda_url text, last_synced_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  with site as (
    select (m.starts_at at time zone 'Asia/Kolkata')::date as india_date
      from public.meetings m
     where m.status = 'published' and m.number = p_number and m.role_booking = 't360'),
  matched as (
    select t.t360_meeting_id, t.agenda_url
      from site s
      join public.t360_meetings t on t.meeting_date = s.india_date
     where (select pg_catalog.count(*) from public.meetings m2
             where m2.status = 'published'
               and (m2.starts_at at time zone 'Asia/Kolkata')::date = s.india_date) = 1
       and (select pg_catalog.count(*) from public.t360_meetings t2
             where t2.meeting_date = s.india_date) = 1)
  select r.role_name,
         r.classification,
         r.status,
         case when r.status = 'booked' and p.consent_profile then p.full_name end,
         mt.agenda_url,
         (select pg_catalog.max(sr.ran_at) from public.t360_sync_runs sr where sr.outcome = 'ok')
    from matched mt
    join public.meeting_roles r on r.t360_meeting_id = mt.t360_meeting_id
    left join public.people p on p.id = r.person_id
   order by r.role_name, r.t360_role_id;
$$;
revoke all on function public.public_meeting_roles(integer) from public, anon, authenticated;
grant execute on function public.public_meeting_roles(integer) to anon, authenticated, service_role;
