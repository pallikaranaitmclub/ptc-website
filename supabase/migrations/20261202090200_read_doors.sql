-- PTC website: public READ doors.
-- Each returns only published rows and consented fields. Consent rules:
--   a person appears only if consent_profile;
--   photo_path only if consent_photo (and the file is in public-media),
--   phone only if consent_phone, email only if consent_email, else null;
--   a photo only if consent_confirmed and published (and in public-media);
--   a testimonial only if consent, published and its person is public;
--   awards only for public people; guestbook only 'approved', never contact data;
--   settings only where is_public.
-- All are STABLE SECURITY DEFINER with an empty search_path.

create or replace function public.public_settings()
returns table (key text, value jsonb)
language sql stable security definer set search_path = ''
as $$
  select s.key, s.value
    from public.site_settings s
   where s.is_public
   order by s.key;
$$;

create or replace function public.public_people()
returns table (id uuid, full_name text, bio text, kind text,
               photo_path text, phone text, email text)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.full_name, p.bio, p.kind,
         case when p.consent_photo and p.photo_path like 'public-media/%' then p.photo_path end,
         case when p.consent_phone then p.phone end,
         case when p.consent_email then p.email end
    from public.people p
   where p.consent_profile
   order by p.full_name;
$$;

create or replace function public.public_excom()
returns table (term_label text, role text, sort_order integer, starts_on date, ends_on date,
               person_id uuid, full_name text, photo_path text, phone text, email text)
language sql stable security definer set search_path = ''
as $$
  select t.term_label, t.role, t.sort_order, t.starts_on, t.ends_on,
         p.id, p.full_name,
         case when p.consent_photo and p.photo_path like 'public-media/%' then p.photo_path end,
         case when p.consent_phone then p.phone end,
         case when p.consent_email then p.email end
    from public.officer_terms t
    join public.people p on p.id = t.person_id and p.consent_profile
   order by t.term_label desc, t.sort_order, t.role;
$$;

create or replace function public.public_meetings()
returns table (id uuid, number integer, title text, theme text, starts_at timestamptz,
               ends_at timestamptz, kind text, venue_override text)
language sql stable security definer set search_path = ''
as $$
  select m.id, m.number, m.title, m.theme, m.starts_at, m.ends_at, m.kind, m.venue_override
    from public.meetings m
   where m.status = 'published'
   order by m.starts_at desc;
$$;

create or replace function public.public_meeting(p_number integer)
returns table (id uuid, number integer, title text, theme text, starts_at timestamptz,
               ends_at timestamptz, kind text, venue_override text, agenda jsonb, recap text)
language sql stable security definer set search_path = ''
as $$
  select m.id, m.number, m.title, m.theme, m.starts_at, m.ends_at, m.kind, m.venue_override,
         m.agenda, m.recap
    from public.meetings m
   where m.status = 'published' and m.number = p_number;
$$;

create or replace function public.public_awards()
returns table (id uuid, person_id uuid, full_name text, category text, title text,
               awarded_on date, meeting_number integer)
language sql stable security definer set search_path = ''
as $$
  select a.id, p.id, p.full_name, a.category, a.title, a.awarded_on, m.number
    from public.awards a
    join public.people p on p.id = a.person_id and p.consent_profile
    left join public.meetings m on m.id = a.meeting_id and m.status = 'published'
   where a.published
   order by a.awarded_on desc, a.title;
$$;

create or replace function public.public_photos(p_meeting_number integer default null)
returns table (id uuid, meeting_number integer, storage_path text, caption text,
               alt_text text, sort_order integer)
language sql stable security definer set search_path = ''
as $$
  select ph.id, m.number, ph.storage_path, ph.caption, ph.alt_text, ph.sort_order
    from public.photos ph
    left join public.meetings m on m.id = ph.meeting_id
   where ph.consent_confirmed
     and ph.published
     and ph.storage_path like 'public-media/%'
     and (ph.meeting_id is null or m.status = 'published')
     and (p_meeting_number is null or m.number = p_meeting_number)
   order by ph.sort_order, ph.created_at;
$$;

create or replace function public.public_milestones()
returns table (id uuid, happened_on date, title text, body text, kind text,
               meeting_number integer, photo_path text, photo_alt_text text)
language sql stable security definer set search_path = ''
as $$
  select ms.id, ms.happened_on, ms.title, ms.body, ms.kind,
         m.number, ph.storage_path, ph.alt_text
    from public.milestones ms
    left join public.meetings m on m.id = ms.meeting_id and m.status = 'published'
    left join public.photos ph on ph.id = ms.photo_id
                              and ph.consent_confirmed and ph.published
                              and ph.storage_path like 'public-media/%'
   where ms.published
   order by ms.happened_on, ms.title;
$$;

create or replace function public.public_testimonials()
returns table (id uuid, person_id uuid, full_name text, photo_path text, quote text,
               sort_order integer)
language sql stable security definer set search_path = ''
as $$
  select t.id, p.id, p.full_name,
         case when p.consent_photo and p.photo_path like 'public-media/%' then p.photo_path end,
         t.quote, t.sort_order
    from public.testimonials t
    join public.people p on p.id = t.person_id and p.consent_profile
   where t.consent and t.published
   order by t.sort_order, t.created_at;
$$;

create or replace function public.public_newsletters()
returns table (id uuid, issue_number integer, title text, published_on date,
               pdf_path text, cover_path text)
language sql stable security definer set search_path = ''
as $$
  select n.id, n.issue_number, n.title, n.published_on,
         case when n.pdf_path like 'public-media/%' then n.pdf_path end,
         case when n.cover_path like 'public-media/%' then n.cover_path end
    from public.newsletters n
   where n.published
   order by n.issue_number desc;
$$;

create or replace function public.public_faqs()
returns table (id uuid, question text, answer text, sort_order integer)
language sql stable security definer set search_path = ''
as $$
  select f.id, f.question, f.answer, f.sort_order
    from public.faqs f
   where f.published
   order by f.sort_order, f.created_at;
$$;

-- Newest first. p_limit is clamped to 1..100, p_offset to 0 or more.
create or replace function public.public_guestbook(p_limit integer default 20, p_offset integer default 0)
returns table (id uuid, display_name text, message text, relation text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select g.id, g.display_name, g.message, g.relation, g.created_at
    from public.guestbook_entries g
   where g.status = 'approved'
   order by g.created_at desc, g.id
   limit least(greatest(coalesce(p_limit, 20), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

-- The celebration: the next published milestone meeting that has not
-- ended, or else the most recent one. Null when there is none.
create or replace function public.public_celebration()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
           'id', m.id,
           'number', m.number,
           'title', m.title,
           'theme', m.theme,
           'starts_at', m.starts_at,
           'ends_at', m.ends_at,
           'venue_override', m.venue_override,
           'agenda', m.agenda,
           'chief_guests', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'person_id', p.id,
                      'full_name', p.full_name,
                      'role_label', g.role_label,
                      'bio', p.bio,
                      'photo_path', case when p.consent_photo and p.photo_path like 'public-media/%'
                                         then p.photo_path end,
                      'phone', case when p.consent_phone then p.phone end,
                      'email', case when p.consent_email then p.email end)
                    order by g.sort_order, p.full_name)
               from public.meeting_guests g
               join public.people p on p.id = g.person_id and p.consent_profile
              where g.meeting_id = m.id), '[]'::jsonb))
    from public.meetings m
   where m.status = 'published' and m.kind = 'milestone'
   order by (coalesce(m.ends_at, m.starts_at) < pg_catalog.now()),
            case when coalesce(m.ends_at, m.starts_at) >= pg_catalog.now() then m.starts_at end asc,
            m.starts_at desc
   limit 1;
$$;

-- Grants: anon and authenticated may call the read doors, nothing else.
do $$
declare f text;
begin
  foreach f in array array[
    'public.public_settings()', 'public.public_people()', 'public.public_excom()',
    'public.public_meetings()', 'public.public_meeting(integer)', 'public.public_awards()',
    'public.public_photos(integer)', 'public.public_milestones()', 'public.public_testimonials()',
    'public.public_newsletters()', 'public.public_faqs()', 'public.public_guestbook(integer, integer)',
    'public.public_celebration()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated, service_role', f);
  end loop;
end;
$$;
