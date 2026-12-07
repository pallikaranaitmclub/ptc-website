-- PTC website: leaders' messages for a meeting and officer notes for /excom.
-- Club decisions of 7 Dec 2026.
--
--   meeting_guests.message: a short written message from a chief guest or
--     leader of a meeting (District Director, Program Quality Director, club
--     mentors, chief guests), plain text, at most 1000 characters.
--   officer_terms.note: a few lines from an officer about their role, plain
--     text, at most 400 characters.
--
-- Consent stays on the person: a message or note is returned only with the
-- rest of its person, that is only while people.consent_profile is on, and
-- the photo only with consent_photo, as before. A blank message or note
-- (only spaces, tabs or line breaks) is returned as null.
--
-- Read doors:
--   public_celebration() also returns each chief guest's message (jsonb, so
--     CREATE OR REPLACE keeps the function and its rights).
--   public_meeting(p_number) also returns the meeting's chief guests
--     (chief_guests jsonb, the same masked shape as in public_celebration).
--   public_excom() also returns each officer's note.
-- A changed return type needs DROP and CREATE, so public_meeting and
-- public_excom are dropped, created again (STABLE SECURITY DEFINER, empty
-- search_path, fully qualified names) and granted exactly as before: execute
-- for anon, authenticated and service_role, nothing for PUBLIC.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: every step checks what is already there.

set local lock_timeout = '10s';

alter table public.meeting_guests
  add column if not exists message text
    constraint meeting_guests_message_length check (char_length(message) <= 1000);

alter table public.officer_terms
  add column if not exists note text
    constraint officer_terms_note_length check (char_length(note) <= 400);

comment on column public.meeting_guests.message is
  'Plain text message from this guest for the meeting, up to 1000 characters. Public only with the person (consent_profile).';
comment on column public.officer_terms.note is
  'Plain text note from this officer, up to 400 characters. Public only with the person (consent_profile).';

-- The chief guests of one meeting as the doors return them, masked by consent.
-- Private and SECURITY INVOKER: only the read doors below call it, with their owner's rights.
create or replace function private.meeting_guests_json(p_meeting_id uuid)
returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'person_id', p.id,
           'full_name', p.full_name,
           'role_label', g.role_label,
           'bio', p.bio,
           'photo_path', case when p.consent_photo and p.photo_path like 'public-media/%'
                              then p.photo_path end,
           'phone', case when p.consent_phone then p.phone end,
           'email', case when p.consent_email then p.email end,
           'message', case when g.message ~ '[^ \t\n\r]' then g.message end)
         order by g.sort_order, p.full_name), '[]'::jsonb)
    from public.meeting_guests g
    join public.people p on p.id = g.person_id and p.consent_profile
   where g.meeting_id = p_meeting_id;
$$;
revoke all on function private.meeting_guests_json(uuid) from public, anon, authenticated;

create or replace function public.public_celebration()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
           'id', m.id,
           'number', m.number,
           'title', m.title,
           'theme', m.theme,
           'starts_at', m.starts_at,
           'ends_at', m.ends_at,
           'venue_override', m.venue_override,
           'agenda', m.agenda,
           'chief_guests', private.meeting_guests_json(m.id))
    from public.meetings m
   where m.status = 'published' and m.kind = 'milestone'
   order by (coalesce(m.ends_at, m.starts_at) < pg_catalog.now()),
            case when coalesce(m.ends_at, m.starts_at) >= pg_catalog.now() then m.starts_at end asc,
            m.starts_at desc
   limit 1;
$$;

drop function if exists public.public_meeting(integer);
drop function if exists public.public_excom();

create function public.public_meeting(p_number integer)
returns table (id uuid, number integer, title text, theme text, starts_at timestamptz,
               ends_at timestamptz, kind text, venue_override text, agenda jsonb, recap text,
               poster_path text, poster_alt_text text, chief_guests jsonb)
language sql stable security definer set search_path = ''
as $$
  select m.id, m.number, m.title, m.theme, m.starts_at, m.ends_at, m.kind, m.venue_override,
         m.agenda, m.recap, pst.storage_path, pst.alt_text, private.meeting_guests_json(m.id)
    from public.meetings m
    left join lateral (
      select ph.storage_path, ph.alt_text
        from public.photos ph
       where ph.meeting_id = m.id
         and ph.kind = 'poster'
         and ph.consent_confirmed
         and ph.published
         and ph.storage_path like 'public-media/%'
       order by ph.sort_order, ph.created_at
       limit 1) pst on true
   where m.status = 'published' and m.number = p_number;
$$;

create function public.public_excom()
returns table (term_label text, role text, sort_order integer, starts_on date, ends_on date,
               person_id uuid, full_name text, photo_path text, phone text, email text, note text)
language sql stable security definer set search_path = ''
as $$
  select t.term_label, t.role, t.sort_order, t.starts_on, t.ends_on,
         p.id, p.full_name,
         case when p.consent_photo and p.photo_path like 'public-media/%' then p.photo_path end,
         case when p.consent_phone then p.phone end,
         case when p.consent_email then p.email end,
         case when t.note ~ '[^ \t\n\r]' then t.note end
    from public.officer_terms t
    join public.people p on p.id = t.person_id and p.consent_profile
   order by t.term_label desc, t.sort_order, t.role;
$$;

-- The same rights as before: anon and authenticated may call the read doors.
do $$
declare f text;
begin
  foreach f in array array['public.public_celebration()', 'public.public_meeting(integer)', 'public.public_excom()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated, service_role', f);
  end loop;
end;
$$;
