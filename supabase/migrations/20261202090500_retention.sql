-- PTC website: data retention.
--   guest_registrations and contact_messages: 12 months after creation
--   rsvps: 3 months after their meeting
--   guestbook_entries with status 'rejected': 3 months after review
--     (reviewed_at, or created_at if never stamped); approved and
--     pending wishes are kept
--   audit_log: 24 months
--   form rate-limit rows: 1 day
-- Scheduled daily with pg_cron. If pg_cron cannot be used this
-- migration FAILS, so retention is never skipped silently. Only the
-- local test runner sets ptc.allow_missing_cron = 'on' to skip it.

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

  return pg_catalog.jsonb_build_object(
    'guest_registrations', v_guests, 'contact_messages', v_contacts,
    'rsvps', v_rsvps, 'guestbook_entries', v_guestbook, 'audit_log', v_audit,
    'form_rate_limits', v_limits);
end;
$$;
revoke all on function private.run_retention() from public;

-- Daily at 21:30 UTC (03:00 Asia/Kolkata).
do $$
declare
  v_allow boolean := coalesce(pg_catalog.current_setting('ptc.allow_missing_cron', true), '') = 'on';
begin
  if pg_catalog.to_regprocedure('cron.schedule(text,text,text)') is null
     and exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
    exception when others then
      if not v_allow then
        raise;
      end if;
      raise notice 'pg_cron could not be enabled (%); skipped because ptc.allow_missing_cron is on', sqlerrm;
    end;
  end if;

  if pg_catalog.to_regprocedure('cron.schedule(text,text,text)') is not null then
    execute $cmd$select cron.schedule('ptc-retention', '30 21 * * *', 'select private.run_retention()')$cmd$;
  elsif v_allow then
    raise notice 'pg_cron is not available; retention NOT scheduled (ptc.allow_missing_cron is on)';
  else
    raise exception 'pg_cron_unavailable'
      using detail = 'Retention must run daily. Enable pg_cron (Database, Extensions), then apply this migration again.';
  end if;
end;
$$;
