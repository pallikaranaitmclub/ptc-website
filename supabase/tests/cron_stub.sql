-- Test-only stand-in for pg_cron's cron.schedule(name, schedule, command),
-- which local Postgres does not have. It records jobs in cron.job so
-- run.sh can check that the retention migration schedules its job.
-- Never apply this to a real project.

create schema if not exists cron;

create table if not exists cron.job (
  jobid    bigint generated always as identity primary key,
  jobname  text unique,
  schedule text not null,
  command  text not null
);

create or replace function cron.schedule(job_name text, schedule text, command text)
returns bigint
language sql
security definer
set search_path = ''
as $$
  insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command
  returning jobid;
$$;

grant usage on schema cron to ptc_migrator;
grant execute on function cron.schedule(text, text, text) to ptc_migrator;
