-- PTC website: a short line under a member's name on their testimonial.
-- Club decision of 10 Dec 2026 (e.g. "Founding member", "Charter President").
--
--   testimonials.byline: plain text, one line, at most 80 characters. The
--     site shows it after the person's current ExCom role, if they have one.
--
-- Consent stays on the person and the quote: the byline is returned only
-- with its quote, that is only while the quote has consent and is published
-- and the person has consent_profile, as before. A blank byline (only
-- spaces, tabs or line breaks) is returned as null.
--
-- Read door: public_testimonials() also returns the byline as its last
-- column. A changed return type needs DROP and CREATE, so the door is
-- dropped, created again (STABLE SECURITY DEFINER, empty search_path, fully
-- qualified names) and granted exactly as before: execute for anon,
-- authenticated and service_role, nothing for PUBLIC.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: every step checks what is already there.

set local lock_timeout = '10s';

alter table public.testimonials
  add column if not exists byline text
    constraint testimonials_byline_length check (char_length(byline) <= 80);

comment on column public.testimonials.byline is
  'One plain line shown under the person''s name with their quote, up to 80 characters. Public only with the quote.';

drop function if exists public.public_testimonials();
create function public.public_testimonials()
returns table (id uuid, person_id uuid, full_name text, photo_path text, quote text,
               sort_order integer, byline text)
language sql stable security definer set search_path = ''
as $$
  select t.id, p.id, p.full_name,
         case when p.consent_photo and p.photo_path like 'public-media/%' then p.photo_path end,
         t.quote, t.sort_order,
         case when t.byline ~ '[^ \t\n\r]' then pg_catalog.btrim(t.byline) end
    from public.testimonials t
    join public.people p on p.id = t.person_id and p.consent_profile
   where t.consent and t.published
   order by t.sort_order, t.created_at;
$$;
revoke all on function public.public_testimonials() from public, anon, authenticated;
grant execute on function public.public_testimonials() to anon, authenticated, service_role;
