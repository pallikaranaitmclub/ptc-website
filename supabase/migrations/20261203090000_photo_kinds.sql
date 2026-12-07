-- PTC website: meeting photos by kind (poster, group, winner, moment).
-- The club asked for posters, group pictures and winner pictures with each
-- meeting. Every photo now has a kind; photos saved before this migration
-- become moments (the column default).
--
-- Read doors:
--   public_photos(p_meeting_number) also returns kind. The consent and
--     publication masking is unchanged.
--   public_meetings() and public_meeting(p_number) also return the meeting's
--     poster (poster_path, poster_alt_text), and only when that poster photo
--     is consented, published and its file is in public-media; else null.
-- Changing a function's return type needs DROP and CREATE, so the three
-- doors are dropped, created again (SECURITY DEFINER, STABLE, empty
-- search_path) and granted exactly as in 20261202090200_read_doors.sql.
--
-- At most one published poster per meeting (photos_one_published_poster).
-- A second poster can be kept unpublished; to show it, unpublish the first.
--
-- Safe to apply again: every step checks what is already there.

set local lock_timeout = '10s';

alter table public.photos
  add column if not exists kind text not null default 'moment'
    constraint photos_kind_check check (kind in ('poster', 'group', 'winner', 'moment'));

create unique index if not exists photos_one_published_poster
  on public.photos (meeting_id) where kind = 'poster' and published;

drop function if exists public.public_photos(integer);
drop function if exists public.public_meetings();
drop function if exists public.public_meeting(integer);

create function public.public_photos(p_meeting_number integer default null)
returns table (id uuid, meeting_number integer, storage_path text, caption text,
               alt_text text, sort_order integer, kind text)
language sql stable security definer set search_path = ''
as $$
  select ph.id, m.number, ph.storage_path, ph.caption, ph.alt_text, ph.sort_order, ph.kind
    from public.photos ph
    left join public.meetings m on m.id = ph.meeting_id
   where ph.consent_confirmed
     and ph.published
     and ph.storage_path like 'public-media/%'
     and (ph.meeting_id is null or m.status = 'published')
     and (p_meeting_number is null or m.number = p_meeting_number)
   order by ph.sort_order, ph.created_at;
$$;

create function public.public_meetings()
returns table (id uuid, number integer, title text, theme text, starts_at timestamptz,
               ends_at timestamptz, kind text, venue_override text,
               poster_path text, poster_alt_text text)
language sql stable security definer set search_path = ''
as $$
  select m.id, m.number, m.title, m.theme, m.starts_at, m.ends_at, m.kind, m.venue_override,
         pst.storage_path, pst.alt_text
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
   where m.status = 'published'
   order by m.starts_at desc;
$$;

create function public.public_meeting(p_number integer)
returns table (id uuid, number integer, title text, theme text, starts_at timestamptz,
               ends_at timestamptz, kind text, venue_override text, agenda jsonb, recap text,
               poster_path text, poster_alt_text text)
language sql stable security definer set search_path = ''
as $$
  select m.id, m.number, m.title, m.theme, m.starts_at, m.ends_at, m.kind, m.venue_override,
         m.agenda, m.recap, pst.storage_path, pst.alt_text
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

-- The same rights as before: anon and authenticated may call the read doors.
do $$
declare f text;
begin
  foreach f in array array['public.public_photos(integer)', 'public.public_meetings()', 'public.public_meeting(integer)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated, service_role', f);
  end loop;
end;
$$;
