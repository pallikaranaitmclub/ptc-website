-- PTC website: public WRITE doors.
-- Called only by the Next.js server after it has checked Turnstile and
-- the honeypot. Order inside each door: gate secret, input checks,
-- rate limit, save. Errors the server can map (SQLSTATE / message):
--   PT403 gate_not_configured | gate_rejected   -> server misconfigured
--   PT400 invalid_input (detail = field name)   -> fix the form input
--   PT400 rsvp_closed (detail = meeting_number) -> "RSVPs for this meeting are closed"
--   PT429 rate_limited                          -> "Please try again in a few minutes"
-- PostgREST turns PTxxx into HTTP status xxx.
-- The gate secret hash lives in private.app_secrets (name 'form_gate');
-- migrations never contain the secret or its hash.

-- Helpers (schema private, not callable through the API) -------------

create or replace function private.check_gate(p_secret text)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_hash text;
begin
  select s.secret_hash into v_hash from private.app_secrets s where s.name = 'form_gate';
  if v_hash is null then
    raise exception 'gate_not_configured' using errcode = 'PT403';
  end if;
  if p_secret is null or p_secret = ''
     or pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_secret, 'UTF8')), 'hex') <> v_hash then
    raise exception 'gate_rejected' using errcode = 'PT403';
  end if;
end;
$$;

create or replace function private.invalid(p_field text, p_reason text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  raise exception 'invalid_input' using errcode = 'PT400', detail = p_field, hint = p_reason;
end;
$$;

-- Trim; empty becomes null; enforce required and maximum length.
create or replace function private.clean_text(p_value text, p_field text, p_max integer, p_required boolean)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := nullif(pg_catalog.btrim(p_value), '');
begin
  if v is null and p_required then
    perform private.invalid(p_field, 'required');
  end if;
  if pg_catalog.char_length(v) > p_max then
    perform private.invalid(p_field, 'longer than ' || p_max || ' characters');
  end if;
  return v;
end;
$$;

create or replace function private.clean_phone(p_value text, p_field text, p_required boolean)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := private.clean_text(p_value, p_field, 20, p_required);
begin
  if v is not null and v !~ '^\+?[0-9][0-9 ()-]{4,19}$' then
    perform private.invalid(p_field, 'not a phone number');
  end if;
  return v;
end;
$$;

create or replace function private.clean_email(p_value text, p_field text, p_required boolean)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := private.clean_text(p_value, p_field, 254, p_required);
begin
  if v is not null and v !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    perform private.invalid(p_field, 'not an email address');
  end if;
  return v;
end;
$$;

-- Count this ip_hash's submissions of this form in the last 10
-- minutes; refuse above p_max, otherwise record this one.
create or replace function private.take_rate_limit(p_form text, p_ip_hash text, p_max integer)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('ptc.rate.' || p_form || '.' || p_ip_hash));
  if (select count(*) from private.form_rate_limits r
       where r.form = p_form and r.ip_hash = p_ip_hash
         and r.created_at > pg_catalog.now() - interval '10 minutes') >= p_max then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Please try again in a few minutes.';
  end if;
  insert into private.form_rate_limits (form, ip_hash) values (p_form, p_ip_hash);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'private.check_gate(text)', 'private.invalid(text, text)',
    'private.clean_text(text, text, integer, boolean)', 'private.clean_phone(text, text, boolean)',
    'private.clean_email(text, text, boolean)', 'private.take_rate_limit(text, text, integer)'] loop
    execute format('revoke all on function %s from public', f);
  end loop;
end;
$$;

-- Doors -------------------------------------------------------------

create or replace function public.submit_guest_registration(
  p_gate_secret text, p_ip_hash text, p_full_name text, p_phone text, p_email text,
  p_visit_date date, p_heard_from text, p_consent boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ip    text;
  v_name  text;
  v_phone text;
  v_email text;
  v_heard text;
  v_id    uuid;
begin
  perform private.check_gate(p_gate_secret);
  v_ip    := private.clean_text(p_ip_hash, 'ip_hash', 128, true);
  v_name  := private.clean_text(p_full_name, 'full_name', 100, true);
  v_phone := private.clean_phone(p_phone, 'phone', true);
  v_email := private.clean_email(p_email, 'email', false);
  v_heard := private.clean_text(p_heard_from, 'heard_from', 100, false);
  if p_visit_date is null then
    perform private.invalid('visit_date', 'required');
  end if;
  -- today or up to 366 days ahead, by the club's calendar (India)
  if p_visit_date not between (pg_catalog.now() at time zone 'Asia/Kolkata')::date
                          and (pg_catalog.now() at time zone 'Asia/Kolkata')::date + 366 then
    perform private.invalid('visit_date', 'must be today or within the next 366 days');
  end if;
  if p_consent is not true then
    perform private.invalid('consent', 'consent is required');
  end if;
  perform private.take_rate_limit('guest_registration', v_ip, 5);

  insert into public.guest_registrations (full_name, phone, email, visit_date, heard_from, consent_at)
  values (v_name, v_phone, v_email, p_visit_date, v_heard, pg_catalog.now())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.submit_rsvp(
  p_gate_secret text, p_ip_hash text, p_meeting_number integer, p_full_name text, p_phone text,
  p_email text, p_attendee_type text, p_party_size integer, p_consent boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ip      text;
  v_name    text;
  v_phone   text;
  v_email   text;
  v_meeting uuid;
  v_starts  timestamptz;
  v_id      uuid;
begin
  perform private.check_gate(p_gate_secret);
  v_ip    := private.clean_text(p_ip_hash, 'ip_hash', 128, true);
  v_name  := private.clean_text(p_full_name, 'full_name', 100, true);
  v_phone := private.clean_phone(p_phone, 'phone', true);
  v_email := private.clean_email(p_email, 'email', false);
  if p_attendee_type is null or p_attendee_type not in ('member', 'guest') then
    perform private.invalid('attendee_type', 'must be member or guest');
  end if;
  if p_party_size is null or p_party_size not between 1 and 10 then
    perform private.invalid('party_size', 'must be 1 to 10');
  end if;
  if p_consent is not true then
    perform private.invalid('consent', 'consent is required');
  end if;
  -- only published meetings take RSVPs, and only until they start
  select m.id, m.starts_at into v_meeting, v_starts
    from public.meetings m
   where m.number = p_meeting_number
     and m.status = 'published';
  if v_meeting is null then
    perform private.invalid('meeting_number', 'no published meeting with this number');
  end if;
  if pg_catalog.now() >= v_starts then
    raise exception 'rsvp_closed' using errcode = 'PT400', detail = 'meeting_number',
      hint = 'RSVPs for this meeting are closed.';
  end if;
  perform private.take_rate_limit('rsvp', v_ip, 5);

  insert into public.rsvps (meeting_id, full_name, phone, email, attendee_type, party_size, consent_at)
  values (v_meeting, v_name, v_phone, v_email, p_attendee_type, p_party_size, pg_catalog.now())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.submit_guestbook_entry(
  p_gate_secret text, p_ip_hash text, p_display_name text, p_message text, p_relation text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ip       text;
  v_name     text;
  v_message  text;
  v_relation text;
  v_id       uuid;
begin
  perform private.check_gate(p_gate_secret);
  v_ip       := private.clean_text(p_ip_hash, 'ip_hash', 128, true);
  v_name     := private.clean_text(p_display_name, 'display_name', 100, true);
  v_message  := private.clean_text(p_message, 'message', 300, true);
  v_relation := private.clean_text(p_relation, 'relation', 100, false);
  perform private.take_rate_limit('guestbook', v_ip, 30);

  insert into public.guestbook_entries (display_name, message, relation)
  values (v_name, v_message, v_relation)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.submit_contact_message(
  p_gate_secret text, p_ip_hash text, p_full_name text, p_email text, p_phone text,
  p_message text, p_consent boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ip      text;
  v_name    text;
  v_email   text;
  v_phone   text;
  v_message text;
  v_id      uuid;
begin
  perform private.check_gate(p_gate_secret);
  v_ip      := private.clean_text(p_ip_hash, 'ip_hash', 128, true);
  v_name    := private.clean_text(p_full_name, 'full_name', 100, true);
  v_email   := private.clean_email(p_email, 'email', false);
  v_phone   := private.clean_phone(p_phone, 'phone', false);
  v_message := private.clean_text(p_message, 'message', 1000, true);
  if v_email is null and v_phone is null then
    perform private.invalid('phone_or_email', 'give a phone number or an email address');
  end if;
  if p_consent is not true then
    perform private.invalid('consent', 'consent is required');
  end if;
  perform private.take_rate_limit('contact', v_ip, 5);

  insert into public.contact_messages (full_name, email, phone, message, consent_at)
  values (v_name, v_email, v_phone, v_message, pg_catalog.now())
  returning id into v_id;
  return v_id;
end;
$$;

-- After the server has tried to send the alert email for a guest
-- registration or contact message. Returns false if no such row.
create or replace function public.mark_alert_status(
  p_gate_secret text, p_form text, p_id uuid, p_status text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_gate(p_gate_secret);
  if p_status is null or p_status not in ('sent', 'failed') then
    perform private.invalid('status', 'must be sent or failed');
  end if;
  if p_form = 'guest_registration' then
    update public.guest_registrations set alert_status = p_status where id = p_id;
  elsif p_form = 'contact_message' then
    update public.contact_messages set alert_status = p_status where id = p_id;
  else
    perform private.invalid('form', 'must be guest_registration or contact_message');
  end if;
  return found;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.submit_guest_registration(text, text, text, text, text, date, text, boolean)',
    'public.submit_rsvp(text, text, integer, text, text, text, text, integer, boolean)',
    'public.submit_guestbook_entry(text, text, text, text, text)',
    'public.submit_contact_message(text, text, text, text, text, text, boolean)',
    'public.mark_alert_status(text, text, uuid, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated, service_role', f);
  end loop;
end;
$$;
