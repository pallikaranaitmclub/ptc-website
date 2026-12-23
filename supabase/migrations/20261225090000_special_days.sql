-- PTC website: member birthdays and wedding anniversaries, with a morning
-- alert to one admin address. Spec "Birthday and wedding anniversary alerts"
-- (23 Dec 2026).
--
--   public.member_special_days: at most one row per person: birthday and
--     wedding anniversary as day and month. The year is never asked or
--     stored. Admins read and write (RLS admin_all); a member reads and
--     changes only their own through the two member_* doors. Audited (column
--     names only). No read door of the public site returns it. The row is
--     deleted when both dates are cleared, and with the person.
--   site_settings 'special_days.alert_email' (JSON string, not public):
--     where the alert goes. Missing or blank means no alerts.
--   private.special_day_alerts: one row per India date an alert was due, so
--     it goes at most once. Dates, status and a short error code only; rows
--     older than 90 days are deleted by the next claim.
--
-- Doors for the job (anon only, guarded by the weekly job's secret,
-- private.check_weekly_secret, so no new secret is needed):
--   special_days_job_claim(secret): jsonb { status, ... }. 'off' (no alert
--     address), 'nothing_today', 'already_sent' (or being sent), or 'send'
--     with date, to, today and upcoming (the next 7 days). Each entry: name,
--     kind (birthday or anniversary), date; today's also have the phone, for
--     a WhatsApp link. A failed alert, or one left 'sending' for more than 15
--     minutes, can be claimed again the same day.
--   special_days_job_mark(secret, date, ok, code).
-- Members only (kind 'member'). 29 February falls on 28 February in a year
-- without one.
--
-- No BEGIN or COMMIT: the runner wraps the file in one transaction.
-- Safe to apply again: every step checks what is already there.

set local lock_timeout = '3s';

create or replace function private.valid_month_day(p_month integer, p_day integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p_month is null and p_day is null then true
    when p_month is null or p_day is null then false
    when p_month not between 1 and 12 then false
    else p_day between 1 and (array[31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])[p_month]
  end;
$$;
revoke all on function private.valid_month_day(integer, integer) from public;

create table if not exists public.member_special_days (
  id                 uuid primary key default gen_random_uuid(),
  person_id          uuid not null unique references public.people (id) on delete cascade,
  birthday_month     smallint,
  birthday_day       smallint,
  anniversary_month  smallint,
  anniversary_day    smallint,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  -- Written out, not a call to private.valid_month_day: the API roles insert
  -- here and may not use schema private.
  constraint member_special_days_birthday_check check (
    (birthday_month is null and birthday_day is null)
    or (birthday_month is not null and birthday_day is not null and birthday_month between 1 and 12
        and birthday_day between 1 and (array[31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])[birthday_month])),
  constraint member_special_days_anniversary_check check (
    (anniversary_month is null and anniversary_day is null)
    or (anniversary_month is not null and anniversary_day is not null and anniversary_month between 1 and 12
        and anniversary_day between 1 and (array[31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])[anniversary_month]))
);
revoke all on table public.member_special_days from public, anon, authenticated;
alter table public.member_special_days enable row level security;
grant select, insert, update, delete on table public.member_special_days to authenticated;
drop policy if exists admin_all on public.member_special_days;
create policy admin_all on public.member_special_days for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create or replace trigger set_updated_at before update on public.member_special_days
  for each row execute function private.set_updated_at();
drop trigger if exists audit_row_change on public.member_special_days;
create trigger audit_row_change after insert or update or delete on public.member_special_days
  for each row execute function private.audit_row_change();
comment on table public.member_special_days is
  'Birthday and wedding anniversary per person, day and month only. Admins, and the member through member_special_days(). Never public.';

create table if not exists private.special_day_alerts (
  alert_date  date primary key,
  status      text not null default 'sending'
              constraint special_day_alerts_status_check check (status in ('sending', 'sent', 'failed')),
  error_code  text constraint special_day_alerts_error_code_check check (error_code ~ '^[a-z0-9_]{1,40}$'),
  attempts    integer not null default 1,
  updated_at  timestamptz not null default now()
);
revoke all on table private.special_day_alerts from public, anon, authenticated;
alter table private.special_day_alerts enable row level security;
comment on table private.special_day_alerts is
  'Birthday alert email: one row per India date, so it goes at most once. No names.';

-- Whose day it is on one date -------------------------------------------------

create or replace function private.special_days_on(p_date date, p_with_phone boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(
           pg_catalog.jsonb_build_object('name', x.full_name, 'kind', x.kind, 'date', p_date)
           || case when p_with_phone then pg_catalog.jsonb_build_object('phone', x.phone) else '{}'::jsonb end
           order by x.kind desc, pg_catalog.lower(x.full_name), x.id), '[]'::jsonb)
    from (
      select p.id, p.full_name, p.phone, d.kind
        from public.member_special_days s
        join public.people p on p.id = s.person_id and p.kind = 'member'
        cross join lateral (values ('birthday', s.birthday_month, s.birthday_day),
                                   ('anniversary', s.anniversary_month, s.anniversary_day)) d (kind, m, d)
       where (d.m = extract(month from p_date) and d.d = extract(day from p_date))
          or (d.m = 2 and d.d = 29 and extract(month from p_date) = 2 and extract(day from p_date) = 28
              and extract(month from p_date + 1) = 3)
    ) x;
$$;
revoke all on function private.special_days_on(date, boolean) from public;

-- Doors for the job -------------------------------------------------------------

create or replace function public.special_days_job_claim(p_secret text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_date  date := (pg_catalog.now() at time zone 'Asia/Kolkata')::date;
  v_to    text;
  v_today jsonb;
  v_next  jsonb;
begin
  perform private.check_weekly_secret(p_secret);
  delete from private.special_day_alerts where alert_date < v_date - 90;

  select nullif(pg_catalog.btrim(s.value #>> '{}'), '') into v_to
    from public.site_settings s
   where s.key = 'special_days.alert_email' and pg_catalog.jsonb_typeof(s.value) = 'string';
  if v_to is null then
    return pg_catalog.jsonb_build_object('status', 'off');
  end if;

  v_today := private.special_days_on(v_date, true);
  if v_today = '[]'::jsonb then
    return pg_catalog.jsonb_build_object('status', 'nothing_today');
  end if;

  insert into private.special_day_alerts as a (alert_date) values (v_date)
  on conflict (alert_date) do update
     set status = 'sending', attempts = a.attempts + 1, error_code = null, updated_at = pg_catalog.now()
   where a.status = 'failed'
      or (a.status = 'sending' and a.updated_at < pg_catalog.now() - interval '15 minutes');
  if not found then
    return pg_catalog.jsonb_build_object('status', 'already_sent');
  end if;

  select coalesce(pg_catalog.jsonb_agg(e.item order by g.n, e.pos), '[]'::jsonb) into v_next
    from pg_catalog.generate_series(1, 7) g (n)
    cross join lateral pg_catalog.jsonb_array_elements(private.special_days_on(v_date + g.n, false)) with ordinality e (item, pos);

  return pg_catalog.jsonb_build_object('status', 'send', 'date', v_date, 'to', v_to, 'today', v_today, 'upcoming', v_next);
end;
$$;
revoke all on function public.special_days_job_claim(text) from public, anon, authenticated;
grant execute on function public.special_days_job_claim(text) to anon, service_role;

create or replace function public.special_days_job_mark(p_secret text, p_date date, p_ok boolean, p_code text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.check_weekly_secret(p_secret);
  if p_date is null or p_ok is null or (p_code is not null and p_code !~ '^[a-z0-9_]{1,40}$') then
    raise exception 'invalid_input' using errcode = 'PT400';
  end if;
  update private.special_day_alerts
     set status = case when p_ok then 'sent' else 'failed' end,
         error_code = case when p_ok then null else coalesce(p_code, 'unknown') end,
         updated_at = pg_catalog.now()
   where alert_date = p_date and status = 'sending';
end;
$$;
revoke all on function public.special_days_job_mark(text, date, boolean, text) from public, anon, authenticated;
grant execute on function public.special_days_job_mark(text, date, boolean, text) to anon, service_role;

-- My profile -----------------------------------------------------------------------

create or replace function public.member_special_days()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
           'birthday_month', s.birthday_month, 'birthday_day', s.birthday_day,
           'anniversary_month', s.anniversary_month, 'anniversary_day', s.anniversary_day)
    from public.people p
    left join public.member_special_days s on s.person_id = p.id
   where p.auth_user_id = (select auth.uid())
     and (select auth.uid()) is not null;
$$;
revoke all on function public.member_special_days() from public, anon, authenticated;
grant execute on function public.member_special_days() to authenticated;

create or replace function public.member_set_special_days(p_birthday_month integer, p_birthday_day integer,
                                                          p_anniversary_month integer, p_anniversary_day integer)
returns void
language plpgsql
volatile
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
    raise exception 'no_linked_person' using errcode = 'PT404';
  end if;
  if not private.valid_month_day(p_birthday_month, p_birthday_day) then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'birthday';
  end if;
  if not private.valid_month_day(p_anniversary_month, p_anniversary_day) then
    raise exception 'invalid_input' using errcode = 'PT400', detail = 'anniversary';
  end if;

  if p_birthday_month is null and p_anniversary_month is null then
    delete from public.member_special_days where person_id = v_person;
    return;
  end if;
  insert into public.member_special_days (person_id, birthday_month, birthday_day, anniversary_month, anniversary_day)
  values (v_person, p_birthday_month, p_birthday_day, p_anniversary_month, p_anniversary_day)
  on conflict (person_id) do update
     set birthday_month = excluded.birthday_month, birthday_day = excluded.birthday_day,
         anniversary_month = excluded.anniversary_month, anniversary_day = excluded.anniversary_day;
end;
$$;
revoke all on function public.member_set_special_days(integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.member_set_special_days(integer, integer, integer, integer) to authenticated;

-- Assertions: fail loudly if anything above did not land as intended. ---------

do $$
begin
  if not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = 'public.member_special_days'::regclass)
     or not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = 'private.special_day_alerts'::regclass) then
    raise exception 'special_days_assert: RLS is off';
  end if;
  if pg_catalog.has_table_privilege('anon', 'public.member_special_days', 'select,insert,update,delete,truncate')
     or pg_catalog.has_table_privilege('authenticated', 'private.special_day_alerts', 'select,insert,update,delete,truncate') then
    raise exception 'special_days_assert: an API role has rights it must not have';
  end if;
  if pg_catalog.has_function_privilege('authenticated', 'public.special_days_job_claim(text)', 'execute')
     or pg_catalog.has_function_privilege('anon', 'public.member_special_days()', 'execute')
     or pg_catalog.has_function_privilege('anon', 'public.member_set_special_days(integer, integer, integer, integer)', 'execute') then
    raise exception 'special_days_assert: a door is open to the wrong role';
  end if;
end;
$$;
