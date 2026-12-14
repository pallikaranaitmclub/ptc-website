-- PTC website: member login, "My profile" (member login spec, slice 1).
-- A member is a people row whose auth_user_id is the caller's login.
-- Members get no table rights: they read and change their own row only
-- through these two functions, which run with the owner's rights and
-- always pick the row by auth_user_id = auth.uid().
--
-- member_my_profile(): the caller's own row (id, full_name, bio, phone,
--   email, the four consent flags, has_photo). No rows when the login is
--   not linked to a person. Never returns photo_path, kind or the login id.
--
-- member_update_profile(p_bio, p_consent_profile, p_consent_photo,
--   p_consent_phone, p_consent_email): sets only those five columns on
--   the caller's own row. The bio is trimmed, blank means none, and at
--   most 2000 characters (the table's check): longer is PT400
--   'bio_too_long'. A missing consent value is PT400 'invalid_input'.
--   No linked row: PT404 'no_linked_person'.
--   The update fires the same triggers as an admin edit: the audit row
--   (actor = auth.uid(), the member) and guard_public_file, so turning
--   photo or profile consent off while the photo file is still in
--   public-media is refused with PT409 'move_or_delete_public_file_first'
--   (ExCom moves the file first), and the table check
--   people_public_photo_needs_consent still holds (23514).

create or replace function public.member_my_profile()
returns table (
  id uuid,
  full_name text,
  bio text,
  phone text,
  email text,
  consent_profile boolean,
  consent_photo boolean,
  consent_phone boolean,
  consent_email boolean,
  has_photo boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.full_name, p.bio, p.phone, p.email,
         p.consent_profile, p.consent_photo, p.consent_phone, p.consent_email,
         p.photo_path is not null
    from public.people p
   where p.auth_user_id = (select auth.uid())
     and (select auth.uid()) is not null;
$$;
revoke all on function public.member_my_profile() from public, anon, authenticated;
grant execute on function public.member_my_profile() to authenticated;

create or replace function public.member_update_profile(
  p_bio text,
  p_consent_profile boolean,
  p_consent_photo boolean,
  p_consent_phone boolean,
  p_consent_email boolean
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_bio text := nullif(pg_catalog.btrim(p_bio, E' \t\r\n'), '');
begin
  if v_uid is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_consent_profile is null or p_consent_photo is null or p_consent_phone is null or p_consent_email is null then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'consent';
  end if;
  if pg_catalog.char_length(v_bio) > 2000 then
    raise exception 'bio_too_long' using errcode = 'PT400', detail = 'bio';
  end if;

  -- The audit trigger records auth.uid() (the member) as the actor.
  update public.people
     set bio = v_bio,
         consent_profile = p_consent_profile,
         consent_photo = p_consent_photo,
         consent_phone = p_consent_phone,
         consent_email = p_consent_email
   where auth_user_id = v_uid;

  if not found then
    raise exception 'no_linked_person' using errcode = 'PT404';
  end if;
end;
$$;
revoke all on function public.member_update_profile(text, boolean, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.member_update_profile(text, boolean, boolean, boolean, boolean) to authenticated;
