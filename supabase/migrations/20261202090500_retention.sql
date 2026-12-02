-- PTC website: data retention.
--   guest_registrations and contact_messages: 12 months after creation
--   rsvps: 3 months after their meeting
--   form rate-limit rows: 1 day
-- Scheduled daily with pg_cron when that extension can be used;
-- otherwise run "select private.run_retention();" by hand or schedule it later.

create or replace function private.run_retention()
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_guests   integer;
  v_contacts integer;
  v_rsvps    integer;
  v_limits   integer;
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

  delete from private.form_rate_limits
   where created_at < pg_catalog.now() - interval '1 day';
  get diagnostics v_limits = row_count;

  return pg_catalog.jsonb_build_object(
    'guest_registrations', v_guests, 'contact_messages', v_contacts,
    'rsvps', v_rsvps, 'form_rate_limits', v_limits);
end;
$$;
revoke all on function private.run_retention() from public;

-- Daily at 21:30 UTC (03:00 Asia/Kolkata), only if pg_cron is usable.
do $$
begin
  if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
    exception when others then
      raise notice 'pg_cron could not be enabled (%); retention is not scheduled', sqlerrm;
    end;
  end if;

  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    execute $cmd$select cron.schedule('ptc-retention', '30 21 * * *', 'select private.run_retention()')$cmd$;
  else
    raise notice 'pg_cron is not available; schedule private.run_retention() another way';
  end if;
end;
$$;
