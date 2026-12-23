-- DB29 Birthdays and wedding anniversaries (20261225090000_special_days.sql).
-- Invented people and example.test emails only.
create function tests.sd_secret() returns text language sql immutable as $$ select 'test-weekly-secret-not-real' $$;
create function tests.sp(n int) returns uuid language sql immutable
  as $$ select ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.sd_member() returns uuid language sql immutable as $$ select '00000000-0000-4000-a000-00000000e029'::uuid $$;
create function tests.sd_today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into private.app_secrets (name, secret_hash)
values ('weekly_job', encode(sha256(convert_to(tests.sd_secret(), 'UTF8')), 'hex'));
insert into auth.users (id, email) values (tests.sd_member(), 'bala.days@example.test');
update public.people set auth_user_id = tests.sd_member() where id = tests.sp(2);
delete from public.member_special_days;

-- Which date: 29 February, both kinds, members only (p4 guest of honour, p5 alumni).
do $$
declare j jsonb;
begin
  insert into public.member_special_days (person_id, birthday_month, birthday_day, anniversary_month, anniversary_day) values
    (tests.sp(1), 2, 29, 3, 14), (tests.sp(3), 3, 14, null, null), (tests.sp(5), 3, 14, null, null), (tests.sp(4), 3, 14, null, null);
  perform tests.ok(jsonb_array_length(private.special_days_on('2027-02-28', false)) = 1, 'DB29 29 February falls on 28 February in a common year');
  perform tests.ok(private.special_days_on('2027-03-01', false) = '[]', 'DB29 and not on 1 March');
  perform tests.ok(private.special_days_on('2028-02-28', false) = '[]' and jsonb_array_length(private.special_days_on('2028-02-29', false)) = 1,
                   'DB29 in a leap year only on 29 February');
  j := private.special_days_on('2027-03-14', false);
  perform tests.ok(jsonb_array_length(j) = 2 and j -> 0 ->> 'kind' = 'birthday' and j -> 1 ->> 'kind' = 'anniversary',
                   'DB29 birthdays then anniversaries, members only', j::text);
  perform tests.ok(not (j -> 0 ? 'phone') and private.special_days_on('2027-03-14', true) -> 0 ? 'phone', 'DB29 the phone only when asked for');
  delete from public.member_special_days;
end $$;

-- Checks on the table.
select tests.throws($$insert into public.member_special_days (person_id, birthday_month, birthday_day) values (tests.sp(1), 4, 31)$$, '23514', 'DB29 31 April is refused');
select tests.throws($$insert into public.member_special_days (person_id, birthday_month) values (tests.sp(1), 4)$$, '23514', 'DB29 a month without a day is refused');
select tests.throws($$insert into public.member_special_days (person_id, anniversary_day) values (tests.sp(1), 4)$$, '23514', 'DB29 a day without a month is refused');
select tests.throws($$insert into public.member_special_days (person_id, birthday_month, birthday_day) values (tests.sp(1), 13, 1)$$, '23514', 'DB29 month 13 is refused');

-- A member: their own dates only.
do $$
declare a record;
begin
  insert into public.member_special_days (person_id, birthday_month, birthday_day) values (tests.sp(1), 7, 7);
  perform tests.as_user(tests.sd_member());
  perform tests.ok(public.member_special_days() ->> 'birthday_month' is null, 'DB29 nothing on file reads as empty, never another member''s');
  perform public.member_set_special_days(3, 14, null, null);
  perform tests.ok(public.member_special_days() @> '{"birthday_month": 3, "birthday_day": 14, "anniversary_month": null}', 'DB29 a member saves and reads their own birthday');
  perform tests.ok((select count(*) from public.member_special_days) = 0, 'DB29 a member sees no row of the table itself');
  perform tests.throws('select public.member_set_special_days(4, 31, null, null)', 'PT400', 'DB29 a date that does not exist is refused', 'invalid_input');
  perform tests.throws('select public.member_set_special_days(null, null, 6, null)', 'PT400', 'DB29 half a date is refused', 'invalid_input');
  perform tests.as_owner();
  select * into a from public.audit_log where table_name = 'member_special_days' and actor = tests.sd_member();
  perform tests.ok(a.actor = tests.sd_member() and a.changed_columns @> array['birthday_day'], 'DB29 the change is audited with the member as actor');
  perform tests.ok((select birthday_month from public.member_special_days where person_id = tests.sp(1)) = 7, 'DB29 nobody else''s dates changed');
  perform tests.as_user(tests.sd_member());
  perform public.member_set_special_days(null, null, null, null);
  perform tests.as_owner();
  perform tests.ok(not exists (select 1 from public.member_special_days where person_id = tests.sp(2)), 'DB29 clearing both dates deletes the row');
  perform tests.as_user(tests.user_id());
  perform tests.ok(public.member_special_days() is null, 'DB29 a login with no people row reads null');
  perform tests.throws('select public.member_set_special_days(1, 1, null, null)', 'PT404', 'DB29 and cannot save', 'no_linked_person');
  perform tests.as_owner();
end $$;

-- The job.
do $$
declare j jsonb; t date := tests.sd_today();
begin
  delete from public.member_special_days;
  perform tests.as_anon();
  perform tests.throws($q$select public.special_days_job_claim('wrong')$q$, 'PT403', 'DB29 a wrong secret is refused', 'bad_secret');
  perform tests.throws($q$select public.special_days_job_mark('wrong', current_date, true, null)$q$, 'PT403', 'DB29 also to mark', 'bad_secret');
  perform tests.ok(public.special_days_job_claim(tests.sd_secret()) = '{"status": "off"}', 'DB29 no alert address: off');
  perform tests.as_owner();
  insert into public.site_settings (key, value, is_public) values ('special_days.alert_email', '"  "', false);
  perform tests.ok(public.special_days_job_claim(tests.sd_secret()) ->> 'status' = 'off', 'DB29 a blank address: off');
  update public.site_settings set value = '"vpe@example.test"' where key = 'special_days.alert_email';
  perform tests.ok(public.special_days_job_claim(tests.sd_secret()) ->> 'status' = 'nothing_today', 'DB29 nobody''s day: nothing to send');
  perform tests.ok(not exists (select 1 from private.special_day_alerts), 'DB29 and nothing is claimed, so a date added later that morning still goes');

  insert into public.member_special_days (person_id, birthday_month, birthday_day, anniversary_month, anniversary_day)
  values (tests.sp(1), extract(month from t), extract(day from t), extract(month from t + 3), extract(day from t + 3)),
         (tests.sp(2), extract(month from t + 10), extract(day from t + 10), null, null);
  perform tests.as_anon();
  j := public.special_days_job_claim(tests.sd_secret());
  perform tests.ok(j ->> 'status' = 'send' and j ->> 'to' = 'vpe@example.test' and j ->> 'date' = t::text
               and jsonb_array_length(j -> 'today') = 1 and j -> 'today' -> 0 ->> 'kind' = 'birthday', 'DB29 today''s birthday is claimed', j::text);
  perform tests.ok(jsonb_array_length(j -> 'upcoming') = 1 and j -> 'upcoming' -> 0 ->> 'date' = (t + 3)::text, 'DB29 with the next 7 days only', j::text);
  perform tests.ok(public.special_days_job_claim(tests.sd_secret()) ->> 'status' = 'already_sent', 'DB29 a second run gets nothing');
  perform public.special_days_job_mark(tests.sd_secret(), t, false, 'resend_500');
  perform tests.ok(public.special_days_job_claim(tests.sd_secret()) ->> 'status' = 'send', 'DB29 a failed alert can be claimed again');
  perform public.special_days_job_mark(tests.sd_secret(), t, true, null);
  perform tests.ok(public.special_days_job_claim(tests.sd_secret()) ->> 'status' = 'already_sent', 'DB29 a sent alert never goes again');
  perform tests.throws(format('select public.special_days_job_mark(%L, %L, false, %L)', tests.sd_secret(), t, 'Not A Code'), 'PT400', 'DB29 only short codes are kept', 'invalid_input');
  perform tests.as_owner();
  update private.special_day_alerts set status = 'sending', updated_at = now() - interval '20 minutes';
  perform tests.ok(public.special_days_job_claim(tests.sd_secret()) ->> 'status' = 'send', 'DB29 an alert left behind by a stopped run can be claimed again');
end $$;

begin;
select tests.as_anon();
select tests.throws('select public.member_special_days()', '42501', 'DB29 anon cannot read a member''s dates');
select tests.throws('select public.member_set_special_days(1, 1, null, null)', '42501', 'DB29 anon cannot save dates');
rollback;
begin;
select tests.as_user(tests.sd_member());
select tests.throws('select public.special_days_job_claim(tests.sd_secret())', '42501', 'DB29 a signed-in member cannot call the job doors');
rollback;
