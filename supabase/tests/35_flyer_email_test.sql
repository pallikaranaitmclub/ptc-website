-- DB35 The Thursday flyer email (20270101090000_flyer_email.sql).
-- Invented data and example.test emails only.
create function tests.fl_secret() returns text language sql immutable as $$ select 'test-weekly-secret-not-real' $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
insert into private.app_secrets (name, secret_hash)
values ('weekly_job', encode(sha256(convert_to(tests.fl_secret(), 'UTF8')), 'hex'));

do $$
declare j jsonb;
begin
  perform tests.as_anon();
  perform tests.throws($q$select public.flyer_job_claim('wrong')$q$, 'PT403', 'DB35 a wrong secret is refused', 'bad_secret');
  perform tests.throws($q$select public.flyer_job_mark('wrong', 701, true, null)$q$, 'PT403', 'DB35 also to mark', 'bad_secret');
  perform tests.ok(public.flyer_job_claim(tests.fl_secret()) = '{"status": "off"}', 'DB35 no address: off');
  perform tests.as_owner();
  insert into public.site_settings (key, value, is_public) values ('flyer.alert_email', '"vpe@example.test"', false);
  perform tests.ok(public.flyer_job_claim(tests.fl_secret()) ->> 'status' = 'no_meeting', 'DB35 no meeting within 7 days');

  insert into public.meetings (number, title, starts_at, ends_at, status) values
    (700, 'Draft', now() + interval '1 day', now() + interval '26 hours', 'draft'),
    (701, 'Next', now() + interval '3 days', now() + interval '74 hours', 'published'),
    (702, 'After', now() + interval '6 days', now() + interval '146 hours', 'published'),
    (703, 'Started', now() - interval '1 hour', now() + interval '1 hour', 'published');
  perform tests.as_anon();
  j := public.flyer_job_claim(tests.fl_secret());
  perform tests.ok(j ->> 'status' = 'send' and j ->> 'to' = 'vpe@example.test' and (j ->> 'number')::int = 701 and j ? 'meeting_id',
                   'DB35 the next published meeting is claimed, not a draft or one that started', j::text);
  perform tests.ok(public.flyer_job_claim(tests.fl_secret()) ->> 'status' = 'already_sent', 'DB35 a second run gets nothing');
  perform public.flyer_job_mark(tests.fl_secret(), 701, false, 'resend_500');
  perform tests.ok(public.flyer_job_claim(tests.fl_secret()) ->> 'status' = 'send', 'DB35 a failed email can be claimed again');
  perform public.flyer_job_mark(tests.fl_secret(), 701, true, null);
  perform tests.ok(public.flyer_job_claim(tests.fl_secret()) ->> 'status' = 'already_sent', 'DB35 a sent email never goes again');
  perform tests.throws(format('select public.flyer_job_mark(%L, 701, false, %L)', tests.fl_secret(), 'Not A Code'), 'PT400', 'DB35 only short codes are kept', 'invalid_input');
  perform tests.as_owner();
  perform tests.ok((select attempts from private.flyer_emails) = 2, 'DB35 the attempts are counted');
  update private.flyer_emails set status = 'sending', updated_at = now() - interval '20 minutes';
  perform tests.ok(public.flyer_job_claim(tests.fl_secret()) ->> 'status' = 'send', 'DB35 an email left behind by a stopped run can be claimed again');
  delete from public.meetings where number = 701;
  perform tests.ok(not exists (select 1 from private.flyer_emails), 'DB35 the row goes with its meeting');
end $$;

begin;
select tests.as_user(tests.user_id());
select tests.throws('select public.flyer_job_claim(tests.fl_secret())', '42501', 'DB35 a signed-in person cannot call the job doors');
rollback;
begin;
select tests.as_anon();
select tests.ok(not exists (select 1 from public.public_settings() s where s.key = 'flyer.alert_email'), 'DB35 the address is not a public setting');
rollback;
