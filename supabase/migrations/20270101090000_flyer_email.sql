-- PTC website: the Thursday flyer email (1 Jan 2027).
--
--   site_settings 'flyer.alert_email' (JSON string, not public): where the
--     next meeting's flyer goes. Missing or blank means no email. It starts as
--     the birthday alert's address, when there is one.
--   private.flyer_emails: one row per meeting whose flyer email was due, so it
--     goes at most once. Status and a short error code only; deleted with the
--     meeting.
--
-- Doors for the job (anon only, guarded by the weekly job's secret,
-- private.check_weekly_secret, so no new secret is needed):
--   flyer_job_claim(secret): jsonb { status, ... }. 'off' (no address),
--     'no_meeting' (no published meeting starts in the next 7 days),
--     'already_sent' (or being sent), or 'send' with to, meeting_id and
--     number. A failed email, or one left 'sending' for more than 15 minutes,
--     can be claimed again.
--   flyer_job_mark(secret, meeting_number, ok, code).
-- The flyer itself is made from the public read doors, never from here.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: every step checks what is already there.

set local lock_timeout = '3s';

create table if not exists private.flyer_emails (
  meeting_id  uuid primary key references public.meetings (id) on delete cascade,
  status      text not null default 'sending'
              constraint flyer_emails_status_check check (status in ('sending', 'sent', 'failed')),
  error_code  text constraint flyer_emails_error_code_check check (error_code ~ '^[a-z0-9_]{1,40}$'),
  attempts    integer not null default 1,
  updated_at  timestamptz not null default now()
);
revoke all on table private.flyer_emails from public, anon, authenticated;
alter table private.flyer_emails enable row level security;
comment on table private.flyer_emails is
  'Thursday flyer email: one row per meeting, so it goes at most once. No names.';

insert into public.site_settings (key, value, is_public)
select 'flyer.alert_email', s.value, false
  from public.site_settings s
 where s.key = 'special_days.alert_email'
on conflict (key) do nothing;

create or replace function public.flyer_job_claim(p_secret text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_to     text;
  v_id     uuid;
  v_number integer;
begin
  perform private.check_weekly_secret(p_secret);

  select nullif(pg_catalog.btrim(s.value #>> '{}'), '') into v_to
    from public.site_settings s
   where s.key = 'flyer.alert_email' and pg_catalog.jsonb_typeof(s.value) = 'string';
  if v_to is null then
    return pg_catalog.jsonb_build_object('status', 'off');
  end if;

  select m.id, m.number into v_id, v_number
    from public.meetings m
   where m.status = 'published'
     and m.starts_at > pg_catalog.now()
     and m.starts_at < pg_catalog.now() + interval '7 days'
   order by m.starts_at, m.number
   limit 1;
  if v_id is null then
    return pg_catalog.jsonb_build_object('status', 'no_meeting');
  end if;

  insert into private.flyer_emails as f (meeting_id) values (v_id)
  on conflict (meeting_id) do update
     set status = 'sending', attempts = f.attempts + 1, error_code = null, updated_at = pg_catalog.now()
   where f.status = 'failed'
      or (f.status = 'sending' and f.updated_at < pg_catalog.now() - interval '15 minutes');
  if not found then
    return pg_catalog.jsonb_build_object('status', 'already_sent');
  end if;
  return pg_catalog.jsonb_build_object('status', 'send', 'to', v_to, 'meeting_id', v_id, 'number', v_number);
end;
$$;
revoke all on function public.flyer_job_claim(text) from public, anon, authenticated;
grant execute on function public.flyer_job_claim(text) to anon, service_role;

create or replace function public.flyer_job_mark(p_secret text, p_meeting_number integer, p_ok boolean, p_code text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.check_weekly_secret(p_secret);
  if p_meeting_number is null or p_ok is null or (p_code is not null and p_code !~ '^[a-z0-9_]{1,40}$') then
    raise exception 'invalid_input' using errcode = 'PT400';
  end if;
  update private.flyer_emails f
     set status = case when p_ok then 'sent' else 'failed' end,
         error_code = case when p_ok then null else coalesce(p_code, 'unknown') end,
         updated_at = pg_catalog.now()
    from public.meetings m
   where m.id = f.meeting_id and m.number = p_meeting_number and f.status = 'sending';
end;
$$;
revoke all on function public.flyer_job_mark(text, integer, boolean, text) from public, anon, authenticated;
grant execute on function public.flyer_job_mark(text, integer, boolean, text) to anon, service_role;

-- Assertions: fail loudly if anything above did not land as intended. ---------

do $$
begin
  if not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = 'private.flyer_emails'::regclass) then
    raise exception 'flyer_email_assert: RLS is off';
  end if;
  if pg_catalog.has_table_privilege('anon', 'private.flyer_emails', 'select,insert,update,delete,truncate')
     or pg_catalog.has_table_privilege('authenticated', 'private.flyer_emails', 'select,insert,update,delete,truncate') then
    raise exception 'flyer_email_assert: an API role has rights it must not have';
  end if;
  if pg_catalog.has_function_privilege('authenticated', 'public.flyer_job_claim(text)', 'execute')
     or pg_catalog.has_function_privilege('authenticated', 'public.flyer_job_mark(text, integer, boolean, text)', 'execute') then
    raise exception 'flyer_email_assert: a door is open to the wrong role';
  end if;
  if exists (select 1 from public.site_settings s where s.key = 'flyer.alert_email' and s.is_public) then
    raise exception 'flyer_email_assert: the address is public';
  end if;
end;
$$;
