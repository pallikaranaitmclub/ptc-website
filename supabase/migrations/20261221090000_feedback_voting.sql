-- PTC website: meeting feedback and voting.
-- Spec "Meeting feedback and voting" (approved). One room code per meeting.
-- The Toastmaster of the Day (TMOD) or an admin shows a QR code that opens
-- /m/<code>: Vote, Feedback slips and Rate the meeting. The code works from
-- the meeting's India date to 7 days after (slips and ratings); voting only
-- while the TMOD has it open, and never 4 hours after the start.
--
--   public.meeting_rooms: one row per meeting (made by a trigger for each
--     new meeting, and for every meeting now): the room code (16 hex
--     characters, 64 random bits, like invite codes) and the voting status
--     (not_open -> open -> closed, never back; opening stores the automatic
--     close time, the start plus 4 hours). Admins read; only doors write; changes
--     audited (not the insert, made by the system like invite codes).
--   public.vote_candidates: candidates per meeting and category
--     (best_speaker, best_evaluator, best_table_topics, best_role_player):
--     name (1 to 100 characters, no control or hiding format characters)
--     and an optional person. Unique per category ignoring case and extra
--     spaces, and per person. Admins write the table (admin_all, audited);
--     the TMOD uses the member_* doors, only while voting is not open.
--   private.vote_ballots, private.votes: one ballot per meeting per member
--     (person_id) or per guest ballot token (sha256 hash only), one vote per
--     ballot and category. Schema private: no API role, admins included,
--     can read them, so nobody can see who voted for whom. Results come only
--     as counts from member_vote_results.
--   public.vote_winners: one saved winner per meeting and category (name
--     and optional person), chosen by hand after the close so ties can be
--     broken. Admins write the table (admin_all, audited).
--   public.feedback_slips: written to a speaker of the meeting's roles who
--     is a member with a login (private.slip_targets; the browser sends an
--     opaque slot or T360 role id, the row keeps the person): went_well and try_next (up to
--     500 characters each, at least one), an optional writer name. The
--     speaker reads their own (member_my_feedback_slips); admins read and
--     delete (moderation). No column says who wrote a slip, and inserts are
--     not audited (the audit actor would name the member); deletes are.
--   public.meeting_ratings: stars 1 to 5, enjoyed and improve (up to 1000),
--     come_again (yes, maybe, no), optional name, is_member. One per member
--     or per ballot token (private.meeting_rating_authors keeps that key,
--     out of the admins' sight). Admins read and delete; deletes audited.
--   guest_job_state (20261220090000_guest_invites.sql) replaced in place:
--     each registration also gives room_code, the room of the one published
--     meeting on the India date the guest came, for the thank-you email.
--   site_settings 'vote.members_only': JSON true restricts voting to
--     signed-in members (missing means everyone in the room votes).
--
-- Doors (SECURITY DEFINER, empty search_path):
--   anon and authenticated: public_meeting_room(code).
--   the Next.js server only (form gate secret): room_cast_vote,
--     room_my_votes, room_submit_slip, room_rate_meeting (guests, by ballot
--     token and ip_hash; rate limits per ip_hash per hour: 60 new ballots,
--     30 slips, 30 ratings).
--   authenticated, as auth.uid(): member_cast_vote, member_my_votes,
--     member_submit_slip, member_rate_meeting, member_my_feedback_slips;
--     for the TMOD of the meeting or an admin: member_meeting_room,
--     member_my_rooms, member_fill_candidates, member_add_candidate,
--     member_rename_candidate, member_remove_candidate, member_set_voting,
--     member_vote_results, member_save_winner.
--   admins (caller's rights): admin_meeting_rating_summary().
--
-- Retention (private.run_retention, replaced in place): slips and ratings
-- 12 months after written; ballots, votes and candidates 3 months after
-- the meeting. Winners are kept, like awards.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: every step checks what is already there.

set local lock_timeout = '3s';

-- Rooms ---------------------------------------------------------------------

create table if not exists public.meeting_rooms (
  id                uuid primary key default gen_random_uuid(),
  meeting_id        uuid not null unique references public.meetings (id) on delete cascade,
  code              text not null unique constraint meeting_rooms_code_check check (code ~ '^[0-9a-f]{16}$'),
  voting_status     text not null default 'not_open'
                    constraint meeting_rooms_voting_status_check check (voting_status in ('not_open', 'open', 'closed')),
  voting_opened_at  timestamptz,
  voting_closed_at  timestamptz,
  -- Set when the vote opens: the start plus 4 hours as it was then, so a
  -- later change to the start time cannot open the vote again.
  voting_close_at   timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint meeting_rooms_close_at_check check (voting_status <> 'open' or voting_close_at is not null)
);
revoke all on table public.meeting_rooms from public, anon, authenticated;
alter table public.meeting_rooms enable row level security;
grant select on table public.meeting_rooms to authenticated;
drop policy if exists admin_select on public.meeting_rooms;
create policy admin_select on public.meeting_rooms for select to authenticated
  using ((select public.is_admin()));
create or replace trigger set_updated_at before update on public.meeting_rooms
  for each row execute function private.set_updated_at();
-- Updates and deletes only: a room is made by the system with each meeting
-- (like invite codes); the TMOD's or admin's voting changes are audited.
drop trigger if exists audit_row_change on public.meeting_rooms;
create trigger audit_row_change after update or delete on public.meeting_rooms
  for each row execute function private.audit_row_change();

comment on table public.meeting_rooms is
  'One room per meeting: the code for /m/<code> and the voting status. Admins read; only doors write (audited).';

create or replace function private.meeting_room_create()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.meeting_rooms (meeting_id, code) values (new.id, private.new_invite_code())
  on conflict (meeting_id) do nothing;
  return null;
end;
$$;
revoke all on function private.meeting_room_create() from public;

drop trigger if exists meeting_room_create on public.meetings;
create trigger meeting_room_create after insert on public.meetings
  for each row execute function private.meeting_room_create();

insert into public.meeting_rooms (meeting_id, code)
select m.id, private.new_invite_code() from public.meetings m
on conflict (meeting_id) do nothing;

-- Candidates ----------------------------------------------------------------

create table if not exists public.vote_candidates (
  id          uuid primary key default gen_random_uuid(),
  meeting_id  uuid not null references public.meetings (id) on delete cascade,
  category    text not null
              constraint vote_candidates_category_check
              check (category in ('best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player')),
  name        text not null
              constraint vote_candidates_name_check
              check (char_length(btrim(name)) between 1 and 100
                     and name !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  person_id   uuid references public.people (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint vote_candidates_id_meeting_category_key unique (id, meeting_id, category)
);
revoke all on table public.vote_candidates from public, anon, authenticated;
alter table public.vote_candidates enable row level security;
create unique index if not exists vote_candidates_name_key
  on public.vote_candidates (meeting_id, category, lower(regexp_replace(btrim(name), '\s+', ' ', 'g')));
create unique index if not exists vote_candidates_person_key
  on public.vote_candidates (meeting_id, category, person_id) where person_id is not null;
create index if not exists vote_candidates_person_idx on public.vote_candidates (person_id);
grant select, insert, update, delete on table public.vote_candidates to authenticated;
drop policy if exists admin_all on public.vote_candidates;
create policy admin_all on public.vote_candidates for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create or replace trigger set_updated_at before update on public.vote_candidates
  for each row execute function private.set_updated_at();
create or replace trigger audit_row_change after insert or update or delete on public.vote_candidates
  for each row execute function private.audit_row_change();

comment on table public.vote_candidates is
  'Vote candidates per meeting and category. Admins write; the TMOD uses the member_* doors while voting is not open.';

-- Ballots and votes: schema private, so no API role (admins included) can read
-- who voted for whom.

create table if not exists private.vote_ballots (
  id          uuid primary key default gen_random_uuid(),
  meeting_id  uuid not null references public.meetings (id) on delete cascade,
  person_id   uuid references public.people (id) on delete cascade,
  token_hash  text constraint vote_ballots_token_hash_check check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at  timestamptz not null default now(),
  constraint vote_ballots_one_owner check ((person_id is null) <> (token_hash is null)),
  constraint vote_ballots_id_meeting_key unique (id, meeting_id)
);
revoke all on table private.vote_ballots from public, anon, authenticated;
alter table private.vote_ballots enable row level security;
create unique index if not exists vote_ballots_person_key on private.vote_ballots (meeting_id, person_id) where person_id is not null;
create unique index if not exists vote_ballots_token_key on private.vote_ballots (meeting_id, token_hash) where token_hash is not null;

create table if not exists private.votes (
  ballot_id     uuid not null,
  meeting_id    uuid not null,
  category      text not null,
  candidate_id  uuid not null,
  updated_at    timestamptz not null default now(),
  primary key (ballot_id, category),
  constraint votes_ballot_fkey foreign key (ballot_id, meeting_id)
    references private.vote_ballots (id, meeting_id) on delete cascade,
  constraint votes_candidate_fkey foreign key (candidate_id, meeting_id, category)
    references public.vote_candidates (id, meeting_id, category) on delete cascade
);
revoke all on table private.votes from public, anon, authenticated;
alter table private.votes enable row level security;
create index if not exists votes_candidate_idx on private.votes (candidate_id);

comment on table private.vote_ballots is
  'One ballot per meeting per member (person) or guest (sha256 of the ballot token). Never readable through the API.';
comment on table private.votes is
  'One vote per ballot and category. Never readable through the API; results only as counts (member_vote_results).';

-- Winners --------------------------------------------------------------------

create table if not exists public.vote_winners (
  id              uuid primary key default gen_random_uuid(),
  meeting_id      uuid not null references public.meetings (id) on delete cascade,
  category        text not null
                  constraint vote_winners_category_check
                  check (category in ('best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player')),
  candidate_name  text not null
                  constraint vote_winners_candidate_name_check
                  check (char_length(btrim(candidate_name)) between 1 and 100
                         and candidate_name !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  person_id       uuid references public.people (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint vote_winners_meeting_category_key unique (meeting_id, category)
);
revoke all on table public.vote_winners from public, anon, authenticated;
alter table public.vote_winners enable row level security;
create index if not exists vote_winners_person_idx on public.vote_winners (person_id);
grant select, insert, update, delete on table public.vote_winners to authenticated;
drop policy if exists admin_all on public.vote_winners;
create policy admin_all on public.vote_winners for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create or replace trigger set_updated_at before update on public.vote_winners
  for each row execute function private.set_updated_at();
create or replace trigger audit_row_change after insert or update or delete on public.vote_winners
  for each row execute function private.audit_row_change();

comment on table public.vote_winners is
  'Saved winner per meeting and category (after the vote closes). Admins write; the TMOD uses member_save_winner. Kept like awards.';

-- Feedback slips -----------------------------------------------------------------

create table if not exists public.feedback_slips (
  id                 uuid primary key default gen_random_uuid(),
  meeting_id         uuid not null references public.meetings (id) on delete cascade,
  speaker_person_id  uuid not null references public.people (id) on delete cascade,
  went_well          text constraint feedback_slips_went_well_check
                     check (char_length(went_well) between 1 and 500
                            and went_well !~ '[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  try_next           text constraint feedback_slips_try_next_check
                     check (char_length(try_next) between 1 and 500
                            and try_next !~ '[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  writer_name        text constraint feedback_slips_writer_name_check
                     check (char_length(btrim(writer_name)) between 1 and 100
                            and writer_name !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  created_at         timestamptz not null default now(),
  constraint feedback_slips_has_text check (went_well is not null or try_next is not null)
);
revoke all on table public.feedback_slips from public, anon, authenticated;
alter table public.feedback_slips enable row level security;
create index if not exists feedback_slips_speaker_idx on public.feedback_slips (speaker_person_id);
create index if not exists feedback_slips_meeting_idx on public.feedback_slips (meeting_id);
create index if not exists feedback_slips_created_idx on public.feedback_slips (created_at);
grant select, delete on table public.feedback_slips to authenticated;
drop policy if exists admin_select on public.feedback_slips;
create policy admin_select on public.feedback_slips for select to authenticated
  using ((select public.is_admin()));
drop policy if exists admin_delete on public.feedback_slips;
create policy admin_delete on public.feedback_slips for delete to authenticated
  using ((select public.is_admin()));
-- Deletes only: an insert's audit actor would name the member who wrote it.
drop trigger if exists audit_row_change on public.feedback_slips;
create trigger audit_row_change after delete on public.feedback_slips
  for each row execute function private.audit_row_change();

comment on table public.feedback_slips is
  'Feedback slips to a speaker who is a person. The speaker reads their own (member_my_feedback_slips); admins read and delete (audited). No writer identity is stored.';

-- Ratings ----------------------------------------------------------------------

create table if not exists public.meeting_ratings (
  id          uuid primary key default gen_random_uuid(),
  meeting_id  uuid not null references public.meetings (id) on delete cascade,
  stars       smallint not null constraint meeting_ratings_stars_check check (stars between 1 and 5),
  enjoyed     text constraint meeting_ratings_enjoyed_check
              check (char_length(enjoyed) between 1 and 1000
                     and enjoyed !~ '[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  improve     text constraint meeting_ratings_improve_check
              check (char_length(improve) between 1 and 1000
                     and improve !~ '[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  come_again  text constraint meeting_ratings_come_again_check check (come_again in ('yes', 'maybe', 'no')),
  name        text constraint meeting_ratings_name_check
              check (char_length(btrim(name)) between 1 and 100
                     and name !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  is_member   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
revoke all on table public.meeting_ratings from public, anon, authenticated;
alter table public.meeting_ratings enable row level security;
create index if not exists meeting_ratings_meeting_idx on public.meeting_ratings (meeting_id);
create index if not exists meeting_ratings_created_idx on public.meeting_ratings (created_at);
grant select, delete on table public.meeting_ratings to authenticated;
drop policy if exists admin_select on public.meeting_ratings;
create policy admin_select on public.meeting_ratings for select to authenticated
  using ((select public.is_admin()));
drop policy if exists admin_delete on public.meeting_ratings;
create policy admin_delete on public.meeting_ratings for delete to authenticated
  using ((select public.is_admin()));
create or replace trigger set_updated_at before update on public.meeting_ratings
  for each row execute function private.set_updated_at();
drop trigger if exists audit_row_change on public.meeting_ratings;
create trigger audit_row_change after delete on public.meeting_ratings
  for each row execute function private.audit_row_change();

comment on table public.meeting_ratings is
  'Meeting ratings, one per member or guest ballot token. Admins read and delete (audited). Who wrote one is not stored here.';

-- Who wrote which rating, only to keep one per writer. 'p:<person id>' or
-- 't:<sha256 of the ballot token>'. Never readable through the API.
create table if not exists private.meeting_rating_authors (
  rating_id   uuid primary key references public.meeting_ratings (id) on delete cascade,
  meeting_id  uuid not null references public.meetings (id) on delete cascade,
  author_key  text not null constraint meeting_rating_authors_key_check
              check (author_key ~ '^(p:[0-9a-f-]{36}|t:[0-9a-f]{64})$'),
  constraint meeting_rating_authors_once_key unique (meeting_id, author_key)
);
revoke all on table private.meeting_rating_authors from public, anon, authenticated;
alter table private.meeting_rating_authors enable row level security;

-- Rate limits: three more form names, counted per hour. --------------------------

alter table private.form_rate_limits drop constraint if exists form_rate_limits_form_check;
alter table private.form_rate_limits add constraint form_rate_limits_form_check
  check (form in ('guest_registration', 'rsvp', 'guestbook', 'contact', 'site_visit', 'weekly_test',
                  'vote_ballot', 'feedback_slip', 'meeting_rating'));

-- Count this key's uses of this form in the last hour; refuse at p_max,
-- otherwise record this one. As private.take_rate_limit, with an hour.
create or replace function private.take_hourly_limit(p_form text, p_key text, p_max integer)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('ptc.rate.' || p_form || '.' || p_key));
  if (select pg_catalog.count(*) from private.form_rate_limits r
       where r.form = p_form and r.ip_hash = p_key
         and r.created_at > pg_catalog.now() - interval '1 hour') >= p_max then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Please try again in a few minutes.';
  end if;
  insert into private.form_rate_limits (form, ip_hash) values (p_form, p_key);
end;
$$;
revoke all on function private.take_hourly_limit(text, text, integer) from public;

-- Helpers ---------------------------------------------------------------------------

-- Text as stored. One line: whitespace runs become one space. Multi-line:
-- line breaks kept (CR LF and CR become LF), tabs become spaces. Trimmed;
-- blank is null. Over p_max characters, a control character or a format
-- character that hides or reorders text: PT400 invalid_input, detail =
-- p_field.
create or replace function private.room_text(p_value text, p_field text, p_max integer, p_multiline boolean, p_required boolean)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text;
begin
  if p_multiline then
    v := pg_catalog.replace(pg_catalog.regexp_replace(p_value, '\r\n?', E'\n', 'g'), E'\t', ' ');
    v := nullif(pg_catalog.btrim(v, E' \n'), '');
  else
    v := nullif(pg_catalog.btrim(pg_catalog.regexp_replace(p_value, '\s+', ' ', 'g')), '');
  end if;
  if v is null and p_required then
    perform private.invalid(p_field, 'required');
  end if;
  if v ~ '[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]' then
    perform private.invalid(p_field, 'control or hidden characters');
  end if;
  if pg_catalog.char_length(v) > p_max then
    perform private.invalid(p_field, 'longer than ' || p_max || ' characters');
  end if;
  return v;
end;
$$;
revoke all on function private.room_text(text, text, integer, boolean, boolean) from public;

-- sha256 hex of a guest's ballot token (32 to 128 of A-Z a-z 0-9 _ -).
create or replace function private.ballot_hash(p_token text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then
    perform private.invalid('ballot_token', '32 to 128 letters, digits, _ or -');
  end if;
  return pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')), 'hex');
end;
$$;
revoke all on function private.ballot_hash(text) from public;

-- The vote category of a role, by its name (as private.slot_kind).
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
    else 'best_role_player'
  end;
$$;
revoke all on function private.vote_category(text) from public;

-- The voting status as it counts now: open turns closed at the close time
-- stored when it opened (the start plus 4 hours, as it was then).
create or replace function private.voting_state(p_status text, p_close_at timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select case when p_status = 'open' and pg_catalog.now() >= p_close_at then 'closed' else p_status end;
$$;
revoke all on function private.voting_state(text, timestamptz) from public;

-- The T360 meeting of a site meeting: the only T360 meeting on its India
-- date, when no other published meeting has that date (as
-- public_meeting_roles).
create or replace function private.meeting_t360_id(p_meeting_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select t.t360_meeting_id
    from public.meetings m
    join public.t360_meetings t on t.meeting_date = (m.starts_at at time zone 'Asia/Kolkata')::date
   where m.id = p_meeting_id
     and (select pg_catalog.count(*) from public.t360_meetings t2 where t2.meeting_date = t.meeting_date) = 1
     and not exists (select 1 from public.meetings m2
                      where m2.id <> m.id and m2.status = 'published'
                        and (m2.starts_at at time zone 'Asia/Kolkata')::date = t.meeting_date);
$$;
revoke all on function private.meeting_t360_id(uuid) from public;

-- Whether the person holds the Toastmaster of the Day role of the meeting:
-- its website slot (role_booking 'site'), or the booked T360 role of the
-- same India date linked to the person (role_booking 't360').
create or replace function private.person_is_tmod(p_meeting_id uuid, p_person_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select case m.role_booking
             when 'site' then exists (
               select 1 from public.meeting_role_slots s
                where s.meeting_id = m.id and s.person_id = p_person_id and private.slot_kind(s.role_name) = 'tmod')
             else exists (
               select 1 from public.meeting_roles r
                where r.t360_meeting_id = private.meeting_t360_id(m.id) and r.status = 'booked'
                  and r.person_id = p_person_id and private.slot_kind(r.role_name) = 'tmod')
           end
      from public.meetings m
     where m.id = p_meeting_id and p_person_id is not null), false);
$$;
revoke all on function private.person_is_tmod(uuid, uuid) from public;

-- The caller runs this meeting's room: an admin, or its TMOD. Signed out:
-- 42501; otherwise PT403 not_room_host.
create or replace function private.check_room_host(p_meeting_id uuid)
returns void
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
  if public.is_admin() then
    return;
  end if;
  select p.id into v_person from public.people p where p.auth_user_id = auth.uid();
  if not private.person_is_tmod(p_meeting_id, v_person) then
    raise exception 'not_room_host' using errcode = 'PT403';
  end if;
end;
$$;
revoke all on function private.check_room_host(uuid) from public;

-- The meeting with this number, when the caller runs its room.
create or replace function private.room_host(p_meeting_number integer)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_meeting uuid;
begin
  if auth.uid() is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select m.id into v_meeting from public.meetings m where m.number = p_meeting_number;
  if v_meeting is null then
    raise exception 'meeting_not_found' using errcode = 'PT404';
  end if;
  perform private.check_room_host(v_meeting);
  return v_meeting;
end;
$$;
revoke all on function private.room_host(integer) from public;

-- A room by its code: only a published meeting, up to 7 days after its
-- India date. window_open: the India date has come.
create or replace function private.room_lookup(p_code text)
returns table (meeting_id uuid, meeting_number integer, title text, starts_at timestamptz, india_date date,
               stored_status text, voting_status text, window_open boolean)
language sql
stable
set search_path = ''
as $$
  select m.id, m.number, m.title, m.starts_at, d.india_date, r.voting_status,
         private.voting_state(r.voting_status, r.voting_close_at),
         (pg_catalog.now() at time zone 'Asia/Kolkata')::date >= d.india_date
    from public.meeting_rooms r
    join public.meetings m on m.id = r.meeting_id
    cross join lateral (select (m.starts_at at time zone 'Asia/Kolkata')::date as india_date) d
   where p_code ~ '^[0-9a-f]{16}$'
     and r.code = p_code
     and m.status = 'published'
     and (pg_catalog.now() at time zone 'Asia/Kolkata')::date <= d.india_date + 7;
$$;
revoke all on function private.room_lookup(text) from public;

-- The meeting of a room that takes slips and ratings now: PT404
-- room_not_found (unknown, draft or expired), PT409 room_not_open (before
-- the India date).
create or replace function private.room_for_writing(p_code text)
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
  if not v.window_open then
    raise exception 'room_not_open' using errcode = 'PT409';
  end if;
  return v.meeting_id;
end;
$$;
revoke all on function private.room_for_writing(text) from public;

-- The meeting of a room whose vote is open now: PT404 room_not_found, PT409
-- voting_not_open.
create or replace function private.room_for_voting(p_code text)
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
  if v.voting_status <> 'open' then
    raise exception 'voting_not_open' using errcode = 'PT409';
  end if;
  return v.meeting_id;
end;
$$;
revoke all on function private.room_for_voting(text) from public;

-- A category and a candidate of that category in this meeting, or PT400.
create or replace function private.check_vote_choice(p_meeting_id uuid, p_category text, p_candidate_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_category is null or p_category not in ('best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player') then
    perform private.invalid('category', 'unknown category');
  end if;
  if not exists (select 1 from public.vote_candidates c
                  where c.id = p_candidate_id and c.meeting_id = p_meeting_id and c.category = p_category) then
    perform private.invalid('candidate_id', 'not a candidate of this category');
  end if;
end;
$$;
revoke all on function private.check_vote_choice(uuid, text, uuid) from public;

-- Records the ballot's choice in the category (replacing an earlier one).
create or replace function private.save_vote(p_ballot_id uuid, p_meeting_id uuid, p_category text, p_candidate_id uuid)
returns void
language sql
volatile
set search_path = ''
as $$
  insert into private.votes as v (ballot_id, meeting_id, category, candidate_id)
  values (p_ballot_id, p_meeting_id, p_category, p_candidate_id)
  on conflict (ballot_id, category) do update
     set candidate_id = excluded.candidate_id, updated_at = pg_catalog.now();
$$;
revoke all on function private.save_vote(uuid, uuid, text, uuid) from public;

-- Candidates may change only while voting has never opened. Locks the room.
create or replace function private.lock_candidates(p_meeting_id uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_status text;
begin
  select r.voting_status into v_status from public.meeting_rooms r where r.meeting_id = p_meeting_id for update;
  if v_status is distinct from 'not_open' then
    raise exception 'voting_started' using errcode = 'PT409';
  end if;
end;
$$;
revoke all on function private.lock_candidates(uuid) from public;

-- Who may get a feedback slip at a meeting: the speakers (Prepared Speaker,
-- Ice Breaker, Educational, Keynote) who are members with a login, taken
-- from the meeting's roles, not from the ballot: its website slots (site),
-- or the booked T360 roles of the same India date (t360). target_id is what
-- the browser sends back (the slot id, or the T360 role row id), so no
-- person id leaves the server. One row per person (their first such role).
create or replace function private.slip_targets(p_meeting_id uuid)
returns table (target_id uuid, person_id uuid, full_name text)
language sql
stable
set search_path = ''
as $$
  select distinct on (x.person_id) x.target_id, x.person_id, x.full_name
    from (select s.id as target_id, p.id as person_id, p.full_name, s.role_name
            from public.meetings m
            join public.meeting_role_slots s on s.meeting_id = m.id
            join public.people p on p.id = s.person_id
           where m.id = p_meeting_id and m.role_booking = 'site'
             and private.slot_kind(s.role_name) = 'speech' and p.auth_user_id is not null
          union all
          select r.id, p.id, p.full_name, r.role_name
            from public.meetings m
            join public.meeting_roles r on r.t360_meeting_id = private.meeting_t360_id(m.id)
            join public.people p on p.id = r.person_id
           where m.id = p_meeting_id and m.role_booking is distinct from 'site' and r.status = 'booked'
             and private.slot_kind(r.role_name) = 'speech' and p.auth_user_id is not null) x
   order by x.person_id, x.role_name, x.target_id;
$$;
revoke all on function private.slip_targets(uuid) from public;

-- The speaker a slip goes to: the person of one of the meeting's slip targets, or PT400 target_id.
create or replace function private.slip_speaker(p_meeting_id uuid, p_target_id uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_person uuid;
begin
  select t.person_id into v_person from private.slip_targets(p_meeting_id) t where t.target_id = p_target_id;
  if v_person is null then
    perform private.invalid('target_id', 'not a speaker of this meeting');
  end if;
  return v_person;
end;
$$;
revoke all on function private.slip_speaker(uuid, uuid) from public;

-- Saves the one rating of this writer (author key) for the meeting.
create or replace function private.save_rating(p_meeting_id uuid, p_author_key text, p_stars integer, p_enjoyed text,
                                               p_improve text, p_come_again text, p_name text, p_is_member boolean)
returns uuid
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('ptc.rating.' || p_meeting_id || '.' || p_author_key));
  select a.rating_id into v_id from private.meeting_rating_authors a
   where a.meeting_id = p_meeting_id and a.author_key = p_author_key;
  if v_id is not null then
    update public.meeting_ratings
       set stars = p_stars, enjoyed = p_enjoyed, improve = p_improve, come_again = p_come_again, name = p_name,
           is_member = p_is_member
     where id = v_id;
    return v_id;
  end if;
  insert into public.meeting_ratings (meeting_id, stars, enjoyed, improve, come_again, name, is_member)
  values (p_meeting_id, p_stars, p_enjoyed, p_improve, p_come_again, p_name, p_is_member)
  returning id into v_id;
  insert into private.meeting_rating_authors (rating_id, meeting_id, author_key) values (v_id, p_meeting_id, p_author_key);
  return v_id;
end;
$$;
revoke all on function private.save_rating(uuid, text, integer, text, text, text, text, boolean) from public;

-- Checks the rating's inputs; returns them cleaned as a jsonb object.
create or replace function private.rating_inputs(p_stars integer, p_enjoyed text, p_improve text, p_come_again text, p_name text)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_come text := nullif(pg_catalog.btrim(p_come_again), '');
begin
  if p_stars is null or p_stars not between 1 and 5 then
    perform private.invalid('stars', 'a whole number from 1 to 5');
  end if;
  if v_come is not null and v_come not in ('yes', 'maybe', 'no') then
    perform private.invalid('come_again', 'yes, maybe or no');
  end if;
  return pg_catalog.jsonb_build_object(
    'enjoyed', private.room_text(p_enjoyed, 'enjoyed', 1000, true, false),
    'improve', private.room_text(p_improve, 'improve', 1000, true, false),
    'come_again', v_come,
    'name', private.room_text(p_name, 'name', 100, false, false));
end;
$$;
revoke all on function private.rating_inputs(integer, text, text, text, text) from public;

-- Whether site setting vote.members_only is JSON true (missing: false).
create or replace function private.vote_members_only()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select s.value = 'true'::jsonb from public.site_settings s where s.key = 'vote.members_only'), false);
$$;
revoke all on function private.vote_members_only() from public;

-- The room read door ---------------------------------------------------------------

-- Anyone with the code. Null for an unknown, malformed, draft or expired
-- code (no difference). Candidates only while the vote is open; slip
-- targets (private.slip_targets: target id and full name) once the India
-- date has come. Never a person id.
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

-- Doors for the TMOD and admins ---------------------------------------------------------

create or replace function public.member_meeting_room(p_meeting_number integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.room_host(p_meeting_number);
begin
  return (
    select pg_catalog.jsonb_build_object(
             'meeting_id', m.id,
             'meeting_number', m.number,
             'title', m.title,
             'status', m.status,
             'starts_at', m.starts_at,
             'india_date', (m.starts_at at time zone 'Asia/Kolkata')::date,
             'window_ends_on', (m.starts_at at time zone 'Asia/Kolkata')::date + 7,
             'room_code', r.code,
             'voting_status', private.voting_state(r.voting_status, r.voting_close_at),
             'voting_opened_at', r.voting_opened_at,
             'voting_closed_at', r.voting_closed_at,
             'auto_close_at', coalesce(r.voting_close_at, m.starts_at + interval '4 hours'),
             'candidates', coalesce((
               select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                        'candidate_id', c.id, 'category', c.category, 'name', c.name, 'person_id', c.person_id)
                        order by pg_catalog.array_position(array['best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player'], c.category),
                                 pg_catalog.lower(c.name), c.id)
                 from public.vote_candidates c where c.meeting_id = m.id), '[]'::jsonb),
             'winners', coalesce((
               select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                        'category', w.category, 'candidate_name', w.candidate_name, 'person_id', w.person_id)
                        order by pg_catalog.array_position(array['best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player'], w.category))
                 from public.vote_winners w where w.meeting_id = m.id), '[]'::jsonb))
      from public.meetings m
      join public.meeting_rooms r on r.meeting_id = m.id
     where m.id = v_meeting);
end;
$$;
revoke all on function public.member_meeting_room(integer) from public, anon, authenticated;
grant execute on function public.member_meeting_room(integer) to authenticated;

-- Published meetings from 7 days ago to 7 days ahead (India dates) whose
-- room the caller runs: all of them for an admin, their own for a TMOD.
create or replace function public.member_my_rooms()
returns table (meeting_id uuid, meeting_number integer, title text, starts_at timestamptz, voting_status text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.number, m.title, m.starts_at, private.voting_state(r.voting_status, r.voting_close_at)
    from public.meetings m
    join public.meeting_rooms r on r.meeting_id = m.id
   where (select auth.uid()) is not null
     and m.status = 'published'
     and (m.starts_at at time zone 'Asia/Kolkata')::date
         between (pg_catalog.now() at time zone 'Asia/Kolkata')::date - 7 and (pg_catalog.now() at time zone 'Asia/Kolkata')::date + 7
     and ((select public.is_admin())
          or private.person_is_tmod(m.id, (select p.id from public.people p where p.auth_user_id = (select auth.uid()))))
   order by m.starts_at;
$$;
revoke all on function public.member_my_rooms() from public, anon, authenticated;
grant execute on function public.member_my_rooms() to authenticated;

-- (Re)fills candidates from the meeting's booked roles: its website slots,
-- or for a T360 meeting the T360 roles of the same India date. Skips a
-- person or name already in the category. Returns how many were added.
create or replace function public.member_fill_candidates(p_meeting_number integer)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.room_host(p_meeting_number);
  v_booking text;
  v_t360 uuid;
  v_added integer;
begin
  perform private.lock_candidates(v_meeting);
  select m.role_booking into v_booking from public.meetings m where m.id = v_meeting;
  if v_booking = 't360' then
    v_t360 := private.meeting_t360_id(v_meeting);
  end if;

  with roles as (
    select s.role_name, s.person_id, coalesce(p.full_name, s.guest_name) as name, 1 as src, s.role_name as ord
      from public.meeting_role_slots s
      left join public.people p on p.id = s.person_id
     where v_booking = 'site' and s.meeting_id = v_meeting and (s.person_id is not null or s.guest_name is not null)
    union all
    select r.role_name, r.person_id, coalesce(p.full_name, r.t360_name), 2, r.role_name
      from public.meeting_roles r
      left join public.people p on p.id = r.person_id
     where v_booking = 't360' and r.t360_meeting_id = v_t360 and r.status = 'booked'),
  cleaned as (
    select distinct on (x.category, coalesce(x.person_id::text, x.key))
           x.category, x.person_id, x.name
      from (select private.vote_category(ro.role_name) as category, ro.person_id,
                   pg_catalog.left(pg_catalog.btrim(pg_catalog.regexp_replace(ro.name, '\s+', ' ', 'g')), 100) as name,
                   pg_catalog.lower(pg_catalog.left(pg_catalog.btrim(pg_catalog.regexp_replace(ro.name, '\s+', ' ', 'g')), 100)) as key,
                   ro.ord
              from roles ro) x
     where coalesce(x.name, '') <> ''
       and x.name !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'
     order by x.category, coalesce(x.person_id::text, x.key), x.ord)
  insert into public.vote_candidates (meeting_id, category, name, person_id)
  select v_meeting, c.category, c.name, c.person_id
    from cleaned c
   where not exists (select 1 from public.vote_candidates e
                      where e.meeting_id = v_meeting and e.category = c.category
                        and (e.person_id = c.person_id
                             or pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(e.name), '\s+', ' ', 'g')) = pg_catalog.lower(c.name)))
  on conflict do nothing;
  get diagnostics v_added = row_count;
  return v_added;
end;
$$;
revoke all on function public.member_fill_candidates(integer) from public, anon, authenticated;
grant execute on function public.member_fill_candidates(integer) to authenticated;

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
  if p_category is null or p_category not in ('best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player') then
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

create or replace function public.member_rename_candidate(p_candidate_id uuid, p_name text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meeting uuid;
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select c.meeting_id into v_meeting from public.vote_candidates c where c.id = p_candidate_id;
  if v_meeting is null then
    raise exception 'candidate_not_found' using errcode = 'PT404';
  end if;
  perform private.check_room_host(v_meeting);
  v_name := private.room_text(p_name, 'name', 100, false, true);
  perform private.lock_candidates(v_meeting);
  begin
    update public.vote_candidates set name = v_name where id = p_candidate_id;
  exception when unique_violation then
    raise exception 'duplicate_candidate' using errcode = 'PT409';
  end;
end;
$$;
revoke all on function public.member_rename_candidate(uuid, text) from public, anon, authenticated;
grant execute on function public.member_rename_candidate(uuid, text) to authenticated;

create or replace function public.member_remove_candidate(p_candidate_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meeting uuid;
begin
  if auth.uid() is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select c.meeting_id into v_meeting from public.vote_candidates c where c.id = p_candidate_id;
  if v_meeting is null then
    raise exception 'candidate_not_found' using errcode = 'PT404';
  end if;
  perform private.check_room_host(v_meeting);
  perform private.lock_candidates(v_meeting);
  delete from public.vote_candidates where id = p_candidate_id;
end;
$$;
revoke all on function public.member_remove_candidate(uuid) from public, anon, authenticated;
grant execute on function public.member_remove_candidate(uuid) to authenticated;

-- Opens or closes the vote; returns the status as it counts now. The vote
-- goes not_open -> open -> closed, never back.
--   open: from not_open only. Refused once closed (voting_closed), 4 hours
--     after the start (voting_auto_closed), before the meeting's India date
--     (too_early) or with no candidates (no_candidates). Opening stores the
--     close time (the start plus 4 hours). Opening an open vote does nothing.
--   closed: from open (voting_not_open otherwise). Closing a closed vote
--     does nothing.
create or replace function public.member_set_voting(p_meeting_number integer, p_status text)
returns text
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
  v_now_state text;
begin
  if p_status is null or p_status not in ('open', 'closed') then
    perform private.invalid('status', 'open or closed');
  end if;
  select m.starts_at, r.voting_status, r.voting_close_at into v_starts, v_stored, v_close_at
    from public.meeting_rooms r join public.meetings m on m.id = r.meeting_id
   where r.meeting_id = v_meeting
     for update of r;
  v_now_state := private.voting_state(v_stored, v_close_at);

  if p_status = 'open' then
    if v_now_state = 'open' then
      return 'open';
    end if;
    if v_stored = 'closed' then
      raise exception 'voting_closed' using errcode = 'PT409';
    end if;
    if v_stored = 'open' or pg_catalog.now() >= v_starts + interval '4 hours' then
      raise exception 'voting_auto_closed' using errcode = 'PT409';
    end if;
    if (pg_catalog.now() at time zone 'Asia/Kolkata')::date < (v_starts at time zone 'Asia/Kolkata')::date then
      raise exception 'too_early' using errcode = 'PT409';
    end if;
    if not exists (select 1 from public.vote_candidates c where c.meeting_id = v_meeting) then
      raise exception 'no_candidates' using errcode = 'PT409';
    end if;
    update public.meeting_rooms
       set voting_status = 'open', voting_opened_at = pg_catalog.now(), voting_closed_at = null,
           voting_close_at = v_starts + interval '4 hours'
     where meeting_id = v_meeting;
    return 'open';
  end if;

  if v_now_state = 'closed' then
    return 'closed';
  end if;
  if v_now_state <> 'open' then
    raise exception 'voting_not_open' using errcode = 'PT409';
  end if;
  update public.meeting_rooms set voting_status = 'closed', voting_closed_at = pg_catalog.now() where meeting_id = v_meeting;
  return 'closed';
end;
$$;
revoke all on function public.member_set_voting(integer, text) from public, anon, authenticated;
grant execute on function public.member_set_voting(integer, text) to authenticated;

-- Counts per candidate (0 included), while open and after. Never who voted.
create or replace function public.member_vote_results(p_meeting_number integer)
returns table (category text, candidate_id uuid, name text, person_id uuid, votes bigint)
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
         (select pg_catalog.count(*) from private.votes v where v.candidate_id = c.id)
    from public.vote_candidates c
   where c.meeting_id = v_meeting
   order by pg_catalog.array_position(array['best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player'], c.category),
            5 desc, pg_catalog.lower(c.name), c.id;
end;
$$;
revoke all on function public.member_vote_results(integer) from public, anon, authenticated;
grant execute on function public.member_vote_results(integer) to authenticated;

-- Saves (or with a null candidate clears) the winner of a category once the
-- vote is closed. Any candidate of that category, so a tie is broken by
-- hand. The TMOD until 7 days after the meeting (room_closed after); admins
-- any time, and in the table.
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
  if p_category is null or p_category not in ('best_speaker', 'best_evaluator', 'best_table_topics', 'best_role_player') then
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

-- Voting ------------------------------------------------------------------------------

-- A signed-in member votes as their person: one ballot per meeting, whatever device.
create or replace function public.member_cast_vote(p_room_code text, p_category text, p_candidate_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_person uuid := private.member_person_id();
  v_meeting uuid;
  v_ballot uuid;
begin
  v_meeting := private.room_for_voting(p_room_code);
  perform private.check_vote_choice(v_meeting, p_category, p_candidate_id);
  insert into private.vote_ballots (meeting_id, person_id) values (v_meeting, v_person)
  on conflict (meeting_id, person_id) where person_id is not null do nothing;
  select b.id into v_ballot from private.vote_ballots b where b.meeting_id = v_meeting and b.person_id = v_person;
  perform private.save_vote(v_ballot, v_meeting, p_category, p_candidate_id);
end;
$$;
revoke all on function public.member_cast_vote(text, text, uuid) from public, anon, authenticated;
grant execute on function public.member_cast_vote(text, text, uuid) to authenticated;

-- The caller's own choices in this room (no rows when not linked or unknown).
create or replace function public.member_my_votes(p_room_code text)
returns table (category text, candidate_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select v.category, v.candidate_id
    from private.room_lookup(p_room_code) r
    join private.vote_ballots b on b.meeting_id = r.meeting_id
    join public.people p on p.id = b.person_id
    join private.votes v on v.ballot_id = b.id
   where (select auth.uid()) is not null and p.auth_user_id = (select auth.uid())
   order by v.category;
$$;
revoke all on function public.member_my_votes(text) from public, anon, authenticated;
grant execute on function public.member_my_votes(text) to authenticated;

-- A guest votes by ballot token (the server keeps it in an httpOnly cookie;
-- only its hash is stored). Gate secret, inputs, then the rate limit (60 new
-- ballots per ip_hash per hour; a vote on an existing ballot is not counted).
create or replace function public.room_cast_vote(p_gate_secret text, p_ip_hash text, p_room_code text, p_ballot_token text,
                                                 p_category text, p_candidate_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ip text;
  v_hash text;
  v_meeting uuid;
  v_ballot uuid;
begin
  perform private.check_gate(p_gate_secret);
  v_ip := private.clean_text(p_ip_hash, 'ip_hash', 128, true);
  v_hash := private.ballot_hash(p_ballot_token);
  v_meeting := private.room_for_voting(p_room_code);
  if private.vote_members_only() then
    raise exception 'members_only' using errcode = 'PT403';
  end if;
  perform private.check_vote_choice(v_meeting, p_category, p_candidate_id);
  select b.id into v_ballot from private.vote_ballots b where b.meeting_id = v_meeting and b.token_hash = v_hash;
  if v_ballot is null then
    perform private.take_hourly_limit('vote_ballot', v_ip, 60);
    insert into private.vote_ballots (meeting_id, token_hash) values (v_meeting, v_hash)
    on conflict (meeting_id, token_hash) where token_hash is not null do nothing;
    select b.id into v_ballot from private.vote_ballots b where b.meeting_id = v_meeting and b.token_hash = v_hash;
  end if;
  perform private.save_vote(v_ballot, v_meeting, p_category, p_candidate_id);
end;
$$;
revoke all on function public.room_cast_vote(text, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.room_cast_vote(text, text, text, text, text, uuid) to anon, authenticated, service_role;

create or replace function public.room_my_votes(p_gate_secret text, p_room_code text, p_ballot_token text)
returns table (category text, candidate_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hash text;
begin
  perform private.check_gate(p_gate_secret);
  v_hash := private.ballot_hash(p_ballot_token);
  return query
  select v.category, v.candidate_id
    from private.room_lookup(p_room_code) r
    join private.vote_ballots b on b.meeting_id = r.meeting_id and b.token_hash = v_hash
    join private.votes v on v.ballot_id = b.id
   order by v.category;
end;
$$;
revoke all on function public.room_my_votes(text, text, text) from public, anon, authenticated;
grant execute on function public.room_my_votes(text, text, text) to anon, authenticated, service_role;

-- Feedback slips -------------------------------------------------------------------------

create or replace function public.member_submit_slip(p_room_code text, p_target_id uuid, p_went_well text, p_try_next text,
                                                     p_writer_name text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_person uuid := private.member_person_id();
  v_meeting uuid;
  v_speaker uuid;
  v_well text;
  v_next text;
  v_name text;
  v_id uuid;
begin
  v_meeting := private.room_for_writing(p_room_code);
  v_speaker := private.slip_speaker(v_meeting, p_target_id);
  v_well := private.room_text(p_went_well, 'went_well', 500, true, false);
  v_next := private.room_text(p_try_next, 'try_next', 500, true, false);
  if v_well is null and v_next is null then
    perform private.invalid('feedback', 'write what went well or what to try next');
  end if;
  v_name := private.room_text(p_writer_name, 'writer_name', 100, false, false);
  -- Keyed by a hash of the person with a fixed label, so the limit table
  -- never names the member who wrote a slip.
  perform private.take_hourly_limit('feedback_slip',
    'member:' || pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('ptc.feedback_slip.member.' || v_person::text, 'UTF8')), 'hex'), 30);
  insert into public.feedback_slips (meeting_id, speaker_person_id, went_well, try_next, writer_name)
  values (v_meeting, v_speaker, v_well, v_next, v_name)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.member_submit_slip(text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.member_submit_slip(text, uuid, text, text, text) to authenticated;

create or replace function public.room_submit_slip(p_gate_secret text, p_ip_hash text, p_room_code text, p_target_id uuid,
                                                   p_went_well text, p_try_next text, p_writer_name text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ip text;
  v_meeting uuid;
  v_speaker uuid;
  v_well text;
  v_next text;
  v_name text;
  v_id uuid;
begin
  perform private.check_gate(p_gate_secret);
  v_ip := private.clean_text(p_ip_hash, 'ip_hash', 128, true);
  v_meeting := private.room_for_writing(p_room_code);
  v_speaker := private.slip_speaker(v_meeting, p_target_id);
  v_well := private.room_text(p_went_well, 'went_well', 500, true, false);
  v_next := private.room_text(p_try_next, 'try_next', 500, true, false);
  if v_well is null and v_next is null then
    perform private.invalid('feedback', 'write what went well or what to try next');
  end if;
  v_name := private.room_text(p_writer_name, 'writer_name', 100, false, false);
  perform private.take_hourly_limit('feedback_slip', v_ip, 30);
  insert into public.feedback_slips (meeting_id, speaker_person_id, went_well, try_next, writer_name)
  values (v_meeting, v_speaker, v_well, v_next, v_name)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.room_submit_slip(text, text, text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.room_submit_slip(text, text, text, uuid, text, text, text) to anon, authenticated, service_role;

-- The caller's own slips (as the speaker), newest meeting first.
create or replace function public.member_my_feedback_slips()
returns table (slip_id uuid, meeting_number integer, meeting_title text, meeting_starts_at timestamptz,
               went_well text, try_next text, writer_name text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, m.number, m.title, m.starts_at, s.went_well, s.try_next, s.writer_name, s.created_at
    from public.feedback_slips s
    join public.meetings m on m.id = s.meeting_id
    join public.people p on p.id = s.speaker_person_id
   where (select auth.uid()) is not null and p.auth_user_id = (select auth.uid())
   order by m.starts_at desc, s.created_at desc, s.id;
$$;
revoke all on function public.member_my_feedback_slips() from public, anon, authenticated;
grant execute on function public.member_my_feedback_slips() to authenticated;

-- Ratings ---------------------------------------------------------------------------------

create or replace function public.member_rate_meeting(p_room_code text, p_stars integer, p_enjoyed text, p_improve text,
                                                      p_come_again text, p_name text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_person uuid := private.member_person_id();
  v_meeting uuid;
  v jsonb;
begin
  v_meeting := private.room_for_writing(p_room_code);
  v := private.rating_inputs(p_stars, p_enjoyed, p_improve, p_come_again, p_name);
  return private.save_rating(v_meeting, 'p:' || v_person, p_stars, v ->> 'enjoyed', v ->> 'improve',
                             v ->> 'come_again', v ->> 'name', true);
end;
$$;
revoke all on function public.member_rate_meeting(text, integer, text, text, text, text) from public, anon, authenticated;
grant execute on function public.member_rate_meeting(text, integer, text, text, text, text) to authenticated;

create or replace function public.room_rate_meeting(p_gate_secret text, p_ip_hash text, p_room_code text, p_ballot_token text,
                                                    p_stars integer, p_enjoyed text, p_improve text, p_come_again text, p_name text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ip text;
  v_hash text;
  v_meeting uuid;
  v jsonb;
begin
  perform private.check_gate(p_gate_secret);
  v_ip := private.clean_text(p_ip_hash, 'ip_hash', 128, true);
  v_hash := private.ballot_hash(p_ballot_token);
  v_meeting := private.room_for_writing(p_room_code);
  v := private.rating_inputs(p_stars, p_enjoyed, p_improve, p_come_again, p_name);
  perform private.take_hourly_limit('meeting_rating', v_ip, 30);
  return private.save_rating(v_meeting, 't:' || v_hash, p_stars, v ->> 'enjoyed', v ->> 'improve',
                             v ->> 'come_again', v ->> 'name', false);
end;
$$;
revoke all on function public.room_rate_meeting(text, text, text, text, integer, text, text, text, text) from public, anon, authenticated;
grant execute on function public.room_rate_meeting(text, text, text, text, integer, text, text, text, text) to anon, authenticated, service_role;

-- Admins: average stars and counts per meeting, newest first. Caller's rights.
create or replace function public.admin_meeting_rating_summary()
returns table (meeting_id uuid, meeting_number integer, meeting_title text, starts_at timestamptz,
               ratings bigint, average_stars numeric, member_ratings bigint, guest_ratings bigint)
language plpgsql
stable
set search_path = ''
as $$
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query
  select m.id, m.number, m.title, m.starts_at,
         pg_catalog.count(*), pg_catalog.round(pg_catalog.avg(r.stars), 2),
         pg_catalog.count(*) filter (where r.is_member), pg_catalog.count(*) filter (where not r.is_member)
    from public.meeting_ratings r
    join public.meetings m on m.id = r.meeting_id
   group by m.id, m.number, m.title, m.starts_at
   order by m.starts_at desc;
end;
$$;
revoke all on function public.admin_meeting_rating_summary() from public, anon, authenticated;
grant execute on function public.admin_meeting_rating_summary() to authenticated;

-- Retention: as 20261220090000_guest_invites.sql, plus slips and ratings
-- (12 months after written) and ballots, votes and candidates (3 months
-- after the meeting). Winners are kept.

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

  return pg_catalog.jsonb_build_object(
    'guest_registrations', v_guests, 'contact_messages', v_contacts,
    'rsvps', v_rsvps, 'guestbook_entries', v_guestbook, 'audit_log', v_audit,
    'form_rate_limits', v_limits, 't360_names_cleared', v_t360, 't360_sync_runs', v_runs,
    'site_visits', v_visits, 'weekly_email_log', v_wlog, 'weekly_email_runs', v_wruns,
    'guest_email_runs', v_gruns, 'feedback_slips', v_slips, 'meeting_ratings', v_ratings,
    'vote_ballots', v_ballots, 'vote_candidates', v_cands);
end;
$$;
revoke all on function private.run_retention() from public;

-- Guest emails: the thank-you asks how it went --------------------------------
-- guest_job_state as in 20261220090000_guest_invites.sql, plus room_code: the
-- room of the published meeting on the India date the guest came (came_on),
-- when exactly one published meeting has that date; null otherwise. The job
-- links it only while the room still takes ratings.
create or replace function public.guest_job_state(p_secret text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (pg_catalog.now() at time zone 'Asia/Kolkata')::date;
  v_ids   uuid[];
begin
  perform private.check_weekly_secret(p_secret);
  -- Registrations the job may still email: an email, not stopped, and a
  -- visit (or the day they came) no more than 10 days ago.
  select coalesce(pg_catalog.array_agg(g.id order by g.created_at, g.id), '{}') into v_ids
    from public.guest_registrations g
   where pg_catalog.btrim(coalesce(g.email, '')) <> ''
     and g.emails_stopped_at is null
     and greatest(g.visit_date, coalesce(g.came_on, g.visit_date)) >= v_today - 10;

  return pg_catalog.jsonb_build_object(
    'enabled', coalesce((select s.value = 'true'::jsonb from public.site_settings s where s.key = 'guest.emails_on'), false),
    'registrations', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', g.id, 'full_name', g.full_name, 'email', pg_catalog.btrim(g.email),
               'visit_date', g.visit_date, 'stage', g.stage, 'came_on', g.came_on,
               'opted_in', g.email_opt_in_at is not null, 'token', t.token,
               'room_code', (select pg_catalog.min(r.code)
                               from public.meetings m
                               join public.meeting_rooms r on r.meeting_id = m.id
                              where g.came_on is not null and m.status = 'published'
                                and (m.starts_at at time zone 'Asia/Kolkata')::date = g.came_on
                             having pg_catalog.count(*) = 1))
             order by g.created_at, g.id)
        from public.guest_registrations g
        join private.guest_email_tokens t on t.registration_id = g.id
       where g.id = any (v_ids)), '[]'::jsonb),
    'log', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'registration_id', l.registration_id, 'message', l.message, 'status', l.status, 'updated_at', l.updated_at)
             order by l.id)
        from public.guest_email_log l
       where l.registration_id = any (v_ids)), '[]'::jsonb));
end;
$$;
revoke all on function public.guest_job_state(text) from public, anon, authenticated;
grant execute on function public.guest_job_state(text) to anon, service_role;

-- Assertions: fail loudly if anything above did not land as intended. ---------

do $$
declare
  t text;
  f text;
begin
  foreach t in array array['public.meeting_rooms', 'public.vote_candidates', 'public.vote_winners', 'public.feedback_slips',
                           'public.meeting_ratings', 'private.vote_ballots', 'private.votes', 'private.meeting_rating_authors'] loop
    if not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = t::regclass) then
      raise exception 'feedback_voting_assert: RLS is off on %', t;
    end if;
    if pg_catalog.has_table_privilege('anon', t, 'select,insert,update,delete,truncate') then
      raise exception 'feedback_voting_assert: anon can reach %', t;
    end if;
  end loop;
  foreach t in array array['private.vote_ballots', 'private.votes', 'private.meeting_rating_authors'] loop
    if pg_catalog.has_table_privilege('authenticated', t, 'select,insert,update,delete,truncate') then
      raise exception 'feedback_voting_assert: authenticated can reach %', t;
    end if;
  end loop;
  foreach t in array array['public.meeting_rooms', 'public.feedback_slips', 'public.meeting_ratings'] loop
    if pg_catalog.has_table_privilege('authenticated', t, 'insert,update,truncate') then
      raise exception 'feedback_voting_assert: authenticated can write %', t;
    end if;
  end loop;
  foreach f in array array['public.member_meeting_room(integer)', 'public.member_my_rooms()', 'public.member_fill_candidates(integer)',
                           'public.member_add_candidate(integer, text, text, uuid)', 'public.member_rename_candidate(uuid, text)',
                           'public.member_remove_candidate(uuid)', 'public.member_set_voting(integer, text)',
                           'public.member_vote_results(integer)', 'public.member_save_winner(integer, text, uuid)',
                           'public.member_cast_vote(text, text, uuid)', 'public.member_my_votes(text)',
                           'public.member_submit_slip(text, uuid, text, text, text)', 'public.member_my_feedback_slips()',
                           'public.member_rate_meeting(text, integer, text, text, text, text)',
                           'public.admin_meeting_rating_summary()'] loop
    if pg_catalog.has_function_privilege('anon', f, 'execute') or not pg_catalog.has_function_privilege('authenticated', f, 'execute') then
      raise exception 'feedback_voting_assert: % must be for authenticated only', f;
    end if;
  end loop;
  foreach f in array array['public.public_meeting_room(text)', 'public.room_cast_vote(text, text, text, text, text, uuid)',
                           'public.room_my_votes(text, text, text)', 'public.room_submit_slip(text, text, text, uuid, text, text, text)',
                           'public.room_rate_meeting(text, text, text, text, integer, text, text, text, text)'] loop
    if not pg_catalog.has_function_privilege('anon', f, 'execute') then
      raise exception 'feedback_voting_assert: anon cannot execute %', f;
    end if;
  end loop;
  if exists (select 1 from public.meetings m where not exists (select 1 from public.meeting_rooms r where r.meeting_id = m.id)) then
    raise exception 'feedback_voting_assert: a meeting has no room';
  end if;
  if not exists (select 1 from pg_catalog.pg_trigger where tgrelid = 'public.meetings'::regclass and tgname = 'meeting_room_create') then
    raise exception 'feedback_voting_assert: the room trigger on meetings is missing';
  end if;
  foreach t in array array['feedback_slips', 'meeting_ratings', 'vote_ballots', 'vote_candidates', 'guest_email_runs'] loop
    if pg_catalog.strpos(pg_catalog.pg_get_functiondef('private.run_retention()'::regprocedure), t) = 0 then
      raise exception 'feedback_voting_assert: the retention job does not clean %', t;
    end if;
  end loop;
end;
$$;
