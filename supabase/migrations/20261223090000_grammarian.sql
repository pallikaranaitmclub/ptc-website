-- PTC website: the Grammarian's screen.
-- Spec "Grammarian slice" (21 Dec 2026). Replaces the Grammarian's paper
-- notes, next to the Timer and Ah-Counter from 20261222090000_meeting_day.sql.
--   public.grammarian_words: one row per meeting: the word of the day, its
--     meaning and an example sentence. Not personal; kept with the meeting.
--     Admins read; only doors write; audited. Until the Grammarian saves one,
--     the sheet shows the word from the Grammarian slot's booking details
--     (website-booked meetings).
--   public.grammarian_entries: the Grammarian's rows: name, optional person,
--     word_uses (times the speaker used the word, 0 to 99), good_use and
--     to_improve notes (each up to 300 characters, several lines),
--     added_by_grammarian, source_key as the ah-counter rows (everyone who
--     speaks, once each, private.ah_roster). Admins read; only doors write;
--     audited; deleted 24 months after the meeting (personal performance data).
--
-- Who: the meeting's Grammarian, its TMOD or an admin
-- (private.tool_meeting(..., 'grammarian', ...)): role holders and the TMOD
-- write from the meeting's India date to 7 days after; admins any time.
--
-- Doors (SECURITY DEFINER, empty search_path):
--   authenticated, as auth.uid(): member_grammarian_sheet,
--     member_grammarian_word_save, member_grammarian_bump (one tap, +1 or
--     -1, so two phones never overwrite each other), member_grammarian_save
--     (the notes),
--     member_grammarian_add, member_grammarian_remove, member_my_grammar_notes.
--   member_my_meeting_tools (replaced in place) also lists 'grammarian'.
--   anon and authenticated: public_meeting_word (word, meaning, example of a
--     published meeting, or null), for the recap page.
--
-- Retention (private.run_retention, replaced in place, every earlier rule
-- kept): grammarian rows 24 months after the meeting.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: every step checks what is already there.

set local lock_timeout = '3s';

-- Word of the day ---------------------------------------------------------------------

create table if not exists public.grammarian_words (
  id          uuid primary key default gen_random_uuid(),
  meeting_id  uuid not null unique references public.meetings (id) on delete cascade,
  word        text not null constraint grammarian_words_word_check
              check (char_length(btrim(word)) between 1 and 50
                     and word !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  meaning     text constraint grammarian_words_meaning_check
              check (char_length(meaning) between 1 and 200
                     and meaning !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  example     text constraint grammarian_words_example_check
              check (char_length(example) between 1 and 200
                     and example !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
revoke all on table public.grammarian_words from public, anon, authenticated;
alter table public.grammarian_words enable row level security;
grant select on table public.grammarian_words to authenticated;
drop policy if exists admin_select on public.grammarian_words;
create policy admin_select on public.grammarian_words for select to authenticated
  using ((select public.is_admin()));
create or replace trigger set_updated_at before update on public.grammarian_words
  for each row execute function private.set_updated_at();
drop trigger if exists audit_row_change on public.grammarian_words;
create trigger audit_row_change after insert or update or delete on public.grammarian_words
  for each row execute function private.audit_row_change();
comment on table public.grammarian_words is
  'The word of the day per meeting (word, meaning, example). The Grammarian, TMOD and admins through doors (audited). Not personal; kept with the meeting.';

-- Grammarian entries ------------------------------------------------------------------

create table if not exists public.grammarian_entries (
  id                   uuid primary key default gen_random_uuid(),
  meeting_id           uuid not null references public.meetings (id) on delete cascade,
  person_id            uuid references public.people (id) on delete set null,
  source_key           text constraint grammarian_entries_source_key_check
                       check (source_key ~ '^(slot|t360|cand):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  name                 text not null constraint grammarian_entries_name_check
                       check (char_length(btrim(name)) between 1 and 100
                              and name !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  word_uses            integer not null default 0 constraint grammarian_entries_word_uses_check check (word_uses between 0 and 99),
  good_use             text constraint grammarian_entries_good_use_check
                       check (char_length(good_use) between 1 and 300
                              and good_use !~ '[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  to_improve           text constraint grammarian_entries_to_improve_check
                       check (char_length(to_improve) between 1 and 300
                              and to_improve !~ '[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]'),
  added_by_grammarian  boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint grammarian_entries_added_or_keyed check (added_by_grammarian or source_key is not null)
);
revoke all on table public.grammarian_entries from public, anon, authenticated;
alter table public.grammarian_entries enable row level security;
create unique index if not exists grammarian_entries_source_key on public.grammarian_entries (meeting_id, source_key) where source_key is not null;
create index if not exists grammarian_entries_meeting_idx on public.grammarian_entries (meeting_id);
create index if not exists grammarian_entries_person_idx on public.grammarian_entries (person_id);
grant select on table public.grammarian_entries to authenticated;
drop policy if exists admin_select on public.grammarian_entries;
create policy admin_select on public.grammarian_entries for select to authenticated
  using ((select public.is_admin()));
create or replace trigger set_updated_at before update on public.grammarian_entries
  for each row execute function private.set_updated_at();
drop trigger if exists audit_row_change on public.grammarian_entries;
create trigger audit_row_change after insert or update or delete on public.grammarian_entries
  for each row execute function private.audit_row_change();
comment on table public.grammarian_entries is
  'The Grammarian''s notes per meeting and speaker: word of the day uses, good use, to improve. The Grammarian, TMOD and admins through doors (audited); a member reads their own. Deleted 24 months after the meeting.';

-- Helpers ---------------------------------------------------------------------------

-- The word of the day of a meeting: the Grammarian's saved word, else the
-- word on the Grammarian slot's booking (website-booked meetings). from_booking
-- says which. Null when there is none.
create or replace function private.meeting_word(p_meeting_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select pg_catalog.jsonb_build_object('word', w.word, 'meaning', w.meaning, 'example', w.example, 'from_booking', false)
       from public.grammarian_words w where w.meeting_id = p_meeting_id),
    (select pg_catalog.jsonb_build_object('word', s.word, 'meaning', null, 'example', null, 'from_booking', true)
       from public.meetings m
       join public.meeting_role_slots s on s.meeting_id = m.id
      where m.id = p_meeting_id and m.role_booking = 'site'
        and private.meeting_day_kind(s.role_name) = 'grammarian' and coalesce(pg_catalog.btrim(s.word), '') <> ''
      order by s.id limit 1));
$$;
revoke all on function private.meeting_word(uuid) from public;

create or replace function private.grammarian_rows(p_meeting_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with roster as (select * from private.ah_roster(p_meeting_id)),
  merged as (
    select r.source_key as row_key, e.id as entry_id, coalesce(e.name, r.name) as name,
           coalesce(e.word_uses, 0) as word_uses, e.good_use, e.to_improve, false as added, 1 as ord, e.created_at
      from roster r
      left join public.grammarian_entries e on e.meeting_id = p_meeting_id and e.source_key = r.source_key
    union all
    select coalesce(e.source_key, 'entry:' || e.id), e.id, e.name, e.word_uses, e.good_use, e.to_improve,
           e.added_by_grammarian, 2, e.created_at
      from public.grammarian_entries e
     where e.meeting_id = p_meeting_id
       and (e.source_key is null or not exists (select 1 from roster r where r.source_key = e.source_key)))
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'row_key', x.row_key, 'entry_id', x.entry_id, 'name', x.name, 'word_uses', x.word_uses,
           'good_use', x.good_use, 'to_improve', x.to_improve, 'added', x.added)
           order by x.ord, pg_catalog.lower(x.name), x.created_at, x.row_key), '[]'::jsonb)
    from merged x;
$$;
revoke all on function private.grammarian_rows(uuid) from public;

-- Grammarian sheet ----------------------------------------------------------------------

create or replace function public.member_grammarian_sheet(p_meeting_number integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.tool_meeting(p_meeting_number, 'grammarian', false);
begin
  return (select pg_catalog.jsonb_build_object(
                   'meeting_number', m.number, 'title', m.title, 'starts_at', m.starts_at,
                   'india_date', (m.starts_at at time zone 'Asia/Kolkata')::date,
                   'word', private.meeting_word(m.id),
                   'rows', private.grammarian_rows(m.id))
            from public.meetings m where m.id = v_meeting);
end;
$$;
revoke all on function public.member_grammarian_sheet(integer) from public, anon, authenticated;
grant execute on function public.member_grammarian_sheet(integer) to authenticated;

-- Saves the word of the day (required), its meaning and an example (optional).
create or replace function public.member_grammarian_word_save(p_meeting_number integer, p_word text, p_meaning text, p_example text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.tool_meeting(p_meeting_number, 'grammarian', true);
  v_word text := private.room_text(p_word, 'word_of_day', 50, false, true);
  v_meaning text := private.room_text(p_meaning, 'meaning', 200, false, false);
  v_example text := private.room_text(p_example, 'example', 200, false, false);
begin
  insert into public.grammarian_words (meeting_id, word, meaning, example)
  values (v_meeting, v_word, v_meaning, v_example)
  on conflict (meeting_id) do update
     set word = excluded.word, meaning = excluded.meaning, example = excluded.example
   where (public.grammarian_words.word, public.grammarian_words.meaning, public.grammarian_words.example)
         is distinct from (excluded.word, excluded.meaning, excluded.example);
end;
$$;
revoke all on function public.member_grammarian_word_save(integer, text, text, text) from public, anon, authenticated;
grant execute on function public.member_grammarian_word_save(integer, text, text, text) to authenticated;

-- The entry of a sheet row (made for a role's row on first use), or PT400 row_key.
create or replace function private.grammarian_entry(p_meeting_id uuid, p_row_key text)
returns uuid
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_role record;
  v_id uuid;
begin
  if p_row_key ~ '^entry:[0-9a-f-]{36}$' then
    select e.id into v_id from public.grammarian_entries e
     where e.meeting_id = p_meeting_id and e.id::text = pg_catalog.substr(p_row_key, 7);
  else
    select r.* into v_role from private.ah_roster(p_meeting_id) r where r.source_key = p_row_key;
    if v_role.source_key is not null then
      insert into public.grammarian_entries (meeting_id, person_id, source_key, name)
      values (p_meeting_id, v_role.person_id, v_role.source_key, v_role.name)
      on conflict (meeting_id, source_key) where source_key is not null do nothing;
    end if;
    select e.id into v_id from public.grammarian_entries e where e.meeting_id = p_meeting_id and e.source_key = p_row_key;
  end if;
  if v_id is null then
    perform private.invalid('row_key', 'not a row of this sheet');
  end if;
  return v_id;
end;
$$;
revoke all on function private.grammarian_entry(uuid, text) from public;

-- One tap: adds 1 (or with -1 takes 1 off, never below 0 or above 99) to
-- the times a row used the word. A tap, not a total, so two phones on the
-- same sheet never overwrite each other. Returns the new count.
create or replace function public.member_grammarian_bump(p_meeting_number integer, p_row_key text, p_delta integer)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.tool_meeting(p_meeting_number, 'grammarian', true);
  v_id uuid;
  v_uses integer;
begin
  if p_delta is null or p_delta not in (1, -1) then
    perform private.invalid('delta', '1 or -1');
  end if;
  v_id := private.grammarian_entry(v_meeting, p_row_key);
  update public.grammarian_entries e
     set word_uses = least(99, greatest(0, e.word_uses + p_delta))
   where e.id = v_id
  returning e.word_uses into v_uses;
  return v_uses;
end;
$$;
revoke all on function public.member_grammarian_bump(integer, text, integer) from public, anon, authenticated;
grant execute on function public.member_grammarian_bump(integer, text, integer) to authenticated;

-- Saves one row's two notes (null or blank clears). The count is left alone.
-- A role's row is made on its first save. Returns the entry id.
create or replace function public.member_grammarian_save(p_meeting_number integer, p_row_key text, p_good_use text, p_to_improve text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.tool_meeting(p_meeting_number, 'grammarian', true);
  v_good text := private.room_text(p_good_use, 'good_use', 300, true, false);
  v_improve text := private.room_text(p_to_improve, 'to_improve', 300, true, false);
  v_id uuid := private.grammarian_entry(v_meeting, p_row_key);
begin
  update public.grammarian_entries e
     set good_use = v_good, to_improve = v_improve
   where e.id = v_id
     and (e.good_use, e.to_improve) is distinct from (v_good, v_improve);
  return v_id;
end;
$$;
revoke all on function public.member_grammarian_save(integer, text, text, text) from public, anon, authenticated;
grant execute on function public.member_grammarian_save(integer, text, text, text) to authenticated;

create or replace function public.member_grammarian_add(p_meeting_number integer, p_name text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_meeting uuid := private.tool_meeting(p_meeting_number, 'grammarian', true);
  v_id uuid;
begin
  insert into public.grammarian_entries (meeting_id, name, added_by_grammarian)
  values (v_meeting, private.room_text(p_name, 'name', 100, false, true), true)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.member_grammarian_add(integer, text) from public, anon, authenticated;
grant execute on function public.member_grammarian_add(integer, text) to authenticated;

create or replace function public.member_grammarian_remove(p_entry_id uuid)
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
  select m.number, e.added_by_grammarian into v_number, v_added
    from public.grammarian_entries e join public.meetings m on m.id = e.meeting_id where e.id = p_entry_id;
  if v_number is null then
    raise exception 'entry_not_found' using errcode = 'PT404';
  end if;
  perform private.tool_meeting(v_number, 'grammarian', true);
  if not v_added then
    raise exception 'not_added_row' using errcode = 'PT409';
  end if;
  delete from public.grammarian_entries where id = p_entry_id;
end;
$$;
revoke all on function public.member_grammarian_remove(uuid) from public, anon, authenticated;
grant execute on function public.member_grammarian_remove(uuid) to authenticated;

-- A member's own notes ---------------------------------------------------------------------

-- The caller's own Grammarian notes, by meeting, newest first: the word of
-- the day, times used and the notes. Only rows that name the caller's person
-- and say something (a use or a note). [] when none or not linked.
create or replace function public.member_my_grammar_notes()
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
             'meeting_number', x.number, 'title', x.title, 'starts_at', x.starts_at,
             'word', private.meeting_word(x.id) ->> 'word',
             'word_uses', x.word_uses, 'good_use', x.good_use, 'to_improve', x.to_improve)
             order by x.starts_at desc, x.number desc)
      from (select m.id, m.number, m.title, m.starts_at,
                   pg_catalog.sum(g.word_uses)::integer as word_uses,
                   pg_catalog.string_agg(g.good_use, E'\n' order by g.created_at) as good_use,
                   pg_catalog.string_agg(g.to_improve, E'\n' order by g.created_at) as to_improve
              from public.grammarian_entries g
              join public.meetings m on m.id = g.meeting_id
             where g.person_id = v_person
               and (g.word_uses > 0 or g.good_use is not null or g.to_improve is not null)
             group by m.id, m.number, m.title, m.starts_at) x), '[]'::jsonb);
end;
$$;
revoke all on function public.member_my_grammar_notes() from public, anon, authenticated;
grant execute on function public.member_my_grammar_notes() to authenticated;

-- As 20261222090000_meeting_day.sql, plus the Grammarian role.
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
     and r.kind in ('timer', 'ah_counter', 'grammarian')
     and (m.starts_at at time zone 'Asia/Kolkata')::date
         between (pg_catalog.now() at time zone 'Asia/Kolkata')::date - 7 and (pg_catalog.now() at time zone 'Asia/Kolkata')::date + 7
   group by m.number, m.starts_at, r.kind
   order by m.starts_at, r.kind;
$$;
revoke all on function public.member_my_meeting_tools() from public, anon, authenticated;
grant execute on function public.member_my_meeting_tools() to authenticated;

-- Public word of the day ---------------------------------------------------------------------

-- The word of the day (word, meaning, example) of a published meeting, or
-- null. Not personal data; for the recap page.
create or replace function public.public_meeting_word(p_number integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select (private.meeting_word(m.id) - 'from_booking')
    from public.meetings m
   where m.number = p_number and m.status = 'published';
$$;
revoke all on function public.public_meeting_word(integer) from public, anon, authenticated;
grant execute on function public.public_meeting_word(integer) to anon, authenticated;

-- Retention: as 20261222090000_meeting_day.sql, plus grammarian rows 24
-- months after the meeting. The word of the day is kept.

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
  v_gram      integer;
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

  delete from public.grammarian_entries g
   using public.meetings m
   where m.id = g.meeting_id
     and coalesce(m.ends_at, m.starts_at) < pg_catalog.now() - interval '24 months';
  get diagnostics v_gram = row_count;

  return pg_catalog.jsonb_build_object(
    'guest_registrations', v_guests, 'contact_messages', v_contacts,
    'rsvps', v_rsvps, 'guestbook_entries', v_guestbook, 'audit_log', v_audit,
    'form_rate_limits', v_limits, 't360_names_cleared', v_t360, 't360_sync_runs', v_runs,
    'site_visits', v_visits, 'weekly_email_log', v_wlog, 'weekly_email_runs', v_wruns,
    'guest_email_runs', v_gruns, 'feedback_slips', v_slips, 'meeting_ratings', v_ratings,
    'vote_ballots', v_ballots, 'vote_candidates', v_cands,
    'timer_entries', v_timer, 'ah_counter_entries', v_ah,
    'grammarian_entries', v_gram);
end;
$$;
revoke all on function private.run_retention() from public;

-- Assertions: fail loudly if anything above did not land as intended. ---------

do $$
declare
  t text;
  f text;
begin
  foreach t in array array['public.grammarian_words', 'public.grammarian_entries'] loop
    if not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = t::regclass) then
      raise exception 'grammarian_assert: RLS is off on %', t;
    end if;
    if pg_catalog.has_table_privilege('anon', t, 'select,insert,update,delete,truncate') then
      raise exception 'grammarian_assert: anon can reach %', t;
    end if;
    if pg_catalog.has_table_privilege('authenticated', t, 'insert,update,delete,truncate') then
      raise exception 'grammarian_assert: authenticated can write %', t;
    end if;
  end loop;
  foreach f in array array['public.member_grammarian_sheet(integer)', 'public.member_grammarian_word_save(integer, text, text, text)',
                           'public.member_grammarian_save(integer, text, text, text)',
                           'public.member_grammarian_bump(integer, text, integer)',
                           'public.member_grammarian_add(integer, text)', 'public.member_grammarian_remove(uuid)',
                           'public.member_my_grammar_notes()', 'public.member_my_meeting_tools()'] loop
    if pg_catalog.has_function_privilege('anon', f, 'execute') or not pg_catalog.has_function_privilege('authenticated', f, 'execute') then
      raise exception 'grammarian_assert: % must be for authenticated only', f;
    end if;
  end loop;
  if not pg_catalog.has_function_privilege('anon', 'public.public_meeting_word(integer)', 'execute') then
    raise exception 'grammarian_assert: anon cannot execute public_meeting_word';
  end if;
  foreach t in array array['grammarian_entries', 'timer_entries', 'ah_counter_entries', 'vote_candidates', 'feedback_slips', 'guest_email_runs'] loop
    if pg_catalog.strpos(pg_catalog.pg_get_functiondef('private.run_retention()'::regprocedure), t) = 0 then
      raise exception 'grammarian_assert: the retention job does not clean %', t;
    end if;
  end loop;
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.member_my_meeting_tools()'::regprocedure), 'grammarian') = 0 then
    raise exception 'grammarian_assert: member_my_meeting_tools does not list the Grammarian';
  end if;
end;
$$;
