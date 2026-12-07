-- DB4 Write doors: gate secret, rate limits, validation. Called as
-- anon, as the Next.js server does. The gate secret below is a test
-- value, not a real one.

-- Fail closed when no hash is configured.
begin;
select tests.as_anon();
select tests.throws($$select public.submit_guest_registration(p_gate_secret => 'test-gate-secret-not-real',
  p_ip_hash => 'ip-a', p_full_name => 'New Guest', p_phone => '+91 00000 00030', p_email => null,
  p_visit_date => current_date + 7, p_heard_from => null, p_consent => true)$$,
  'PT403', 'DB4 no configured gate hash: guest registration refused', 'gate_not_configured');
select tests.throws($$select public.submit_guestbook_entry('test-gate-secret-not-real', 'ip-a', 'Name', 'Wish', null)$$,
  'PT403', 'DB4 no configured gate hash: guestbook refused', 'gate_not_configured');
select tests.throws($$select public.mark_alert_status('test-gate-secret-not-real', 'guest_registration',
  '1b000000-0000-4000-8000-000000000001', 'sent')$$,
  'PT403', 'DB4 no configured gate hash: mark_alert_status refused', 'gate_not_configured');
select tests.as_owner();
select tests.ok((select count(*) from public.guest_registrations) = 1
            and (select count(*) from public.guestbook_entries) = 3
            and (select count(*) from private.form_rate_limits) = 0,
                'DB4 fail-closed calls saved nothing');
rollback;

-- Configure the test gate hash for the rest of this file.
insert into private.app_secrets (name, secret_hash)
values ('form_gate', encode(sha256(convert_to('test-gate-secret-not-real', 'UTF8')), 'hex'));

-- Wrong or missing secret.
begin;
select tests.as_anon();
select tests.throws($$select public.submit_guest_registration('wrong-secret', 'ip-a', 'New Guest',
  '+91 00000 00030', null, current_date + 7, null, true)$$, 'PT403', 'DB4 wrong gate secret refused (guest registration)', 'gate_rejected');
select tests.throws($$select public.submit_guest_registration(null, 'ip-a', 'New Guest',
  '+91 00000 00030', null, current_date + 7, null, true)$$, 'PT403', 'DB4 missing gate secret refused (guest registration)', 'gate_rejected');
select tests.throws($$select public.submit_guest_registration('', 'ip-a', 'New Guest',
  '+91 00000 00030', null, current_date + 7, null, true)$$, 'PT403', 'DB4 empty gate secret refused (guest registration)', 'gate_rejected');
select tests.throws($$select public.submit_rsvp('wrong-secret', 'ip-a', 150, 'New Rsvp', '+91 00000 00031',
  null, 'guest', 2, true)$$, 'PT403', 'DB4 wrong gate secret refused (rsvp)');
select tests.throws($$select public.submit_guestbook_entry('wrong-secret', 'ip-a', 'Name', 'Wish', null)$$,
  'PT403', 'DB4 wrong gate secret refused (guestbook)');
select tests.throws($$select public.submit_contact_message('wrong-secret', 'ip-a', 'Name', 'x@example.test',
  null, 'Hello', true)$$, 'PT403', 'DB4 wrong gate secret refused (contact)');
select tests.throws($$select public.mark_alert_status('wrong-secret', 'guest_registration',
  '1b000000-0000-4000-8000-000000000001', 'sent')$$, 'PT403', 'DB4 wrong gate secret refused (mark_alert_status)');
select tests.as_owner();
select tests.ok((select count(*) from public.guest_registrations) = 1
            and (select count(*) from public.rsvps) = 1
            and (select count(*) from public.guestbook_entries) = 3
            and (select count(*) from public.contact_messages) = 1
            and (select count(*) from private.form_rate_limits) = 0
            and (select alert_status from public.guest_registrations) = 'pending',
                'DB4 refused gate calls saved nothing');
rollback;

-- Valid calls save exactly one row each and return its id.
begin;
do $$
declare id_g uuid; id_r uuid; id_b uuid; id_c uuid; ok boolean;
begin
  perform tests.as_anon();
  id_g := public.submit_guest_registration('test-gate-secret-not-real', 'ip-a', '  New Guest  ',
            '+91 00000 00030', 'new.guest@example.test', current_date + 7, 'website', true);
  id_r := public.submit_rsvp('test-gate-secret-not-real', 'ip-a', 150, 'New Rsvp', '+91 00000 00031',
            null, 'guest', 3, true);
  id_b := public.submit_guestbook_entry('test-gate-secret-not-real', 'ip-a', 'Wisher', 'Happy 150!', 'friend');
  id_c := public.submit_contact_message('test-gate-secret-not-real', 'ip-a', 'Asker', null,
            '+91 00000 00032', 'When do you meet?', true);
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.guest_registrations) = 2
               and exists (select 1 from public.guest_registrations where id = id_g and full_name = 'New Guest'
                             and consent_at is not null and alert_status = 'pending' and not handled),
                   'DB4 valid guest registration saves one row and returns its id');
  perform tests.ok((select count(*) from public.rsvps) = 2
               and exists (select 1 from public.rsvps r join public.meetings m on m.id = r.meeting_id
                            where r.id = id_r and m.number = 150 and r.party_size = 3),
                   'DB4 valid rsvp saves one row and returns its id');
  perform tests.ok((select count(*) from public.guestbook_entries) = 4
               and exists (select 1 from public.guestbook_entries where id = id_b and status = 'pending'),
                   'DB4 valid guestbook entry saves one pending row and returns its id');
  perform tests.ok((select count(*) from public.contact_messages) = 2
               and exists (select 1 from public.contact_messages where id = id_c and alert_status = 'pending'),
                   'DB4 valid contact message saves one row and returns its id');
  perform tests.ok((select count(*) from private.form_rate_limits) = 4,
                   'DB4 each valid submission records one rate-limit row');

  perform tests.as_anon();
  ok := public.mark_alert_status('test-gate-secret-not-real', 'guest_registration', id_g, 'sent');
  perform tests.ok(ok, 'DB4 mark_alert_status reports success');
  ok := public.mark_alert_status('test-gate-secret-not-real', 'contact_message', id_c, 'failed');
  ok := public.mark_alert_status('test-gate-secret-not-real', 'contact_message',
          '00000000-0000-4000-8000-00000000ffff', 'sent');
  perform tests.ok(not ok, 'DB4 mark_alert_status returns false for an unknown id');
  perform tests.throws(format($q$select public.mark_alert_status('test-gate-secret-not-real', 'guest_registration', %L, 'pending')$q$, id_g),
                       'PT400', 'DB4 mark_alert_status rejects an invalid status');
  perform tests.throws(format($q$select public.mark_alert_status('test-gate-secret-not-real', 'people', %L, 'sent')$q$, id_g),
                       'PT400', 'DB4 mark_alert_status rejects an unknown form');
  perform tests.as_owner();
  perform tests.ok((select alert_status from public.guest_registrations where id = id_g) = 'sent'
               and (select alert_status from public.contact_messages where id = id_c) = 'failed',
                   'DB4 mark_alert_status updates alert_status');
end $$;
rollback;

-- Rate limits.
begin;
do $$
declare i int; n0 bigint;
begin
  -- back-dated rows older than 10 minutes do not count
  insert into private.form_rate_limits (form, ip_hash, created_at)
  select 'guest_registration', 'ip-r', now() - interval '11 minutes' from generate_series(1, 10);
  perform tests.as_anon();
  for i in 1..5 loop
    perform public.submit_guest_registration('test-gate-secret-not-real', 'ip-r', 'Guest ' || i,
              '+91 00000 00040', null, current_date + 7, null, true);
  end loop;
  perform tests.as_owner();
  n0 := (select count(*) from public.guest_registrations);
  perform tests.ok(n0 = 6, 'DB4 five guest registrations from one ip_hash are accepted (old rows ignored)');
  perform tests.as_anon();
  perform tests.throws($q$select public.submit_guest_registration('test-gate-secret-not-real', 'ip-r', 'Guest 6',
            '+91 00000 00040', null, current_date + 7, null, true)$q$,
            'PT429', 'DB4 sixth guest registration in 10 minutes is rate limited', 'rate_limited');
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.guest_registrations) = n0
               and (select count(*) from private.form_rate_limits where ip_hash = 'ip-r'
                      and created_at > now() - interval '10 minutes') = 5,
                   'DB4 rate-limited call saved nothing');
  perform tests.as_anon();
  perform tests.lives($q$select public.submit_guest_registration('test-gate-secret-not-real', 'ip-other', 'Other',
            '+91 00000 00041', null, current_date + 7, null, true)$q$,
            'DB4 a different ip_hash can still register');
  perform tests.lives($q$select public.submit_contact_message('test-gate-secret-not-real', 'ip-r', 'Same Ip',
            null, '+91 00000 00043', 'Different form', true)$q$,
            'DB4 limits are per form: same ip_hash can use another form');

  for i in 1..5 loop
    perform public.submit_rsvp('test-gate-secret-not-real', 'ip-v', 150, 'Rsvp ' || i, '+91 00000 00042',
              null, 'guest', 1, true);
  end loop;
  perform tests.throws($q$select public.submit_rsvp('test-gate-secret-not-real', 'ip-v', 150, 'Rsvp 6',
            '+91 00000 00042', null, 'guest', 1, true)$q$, 'PT429', 'DB4 sixth rsvp in 10 minutes is rate limited');
  for i in 1..4 loop
    perform public.submit_contact_message('test-gate-secret-not-real', 'ip-r', 'C' || i, null, '+91 00000 00043', 'Msg', true);
  end loop;
  perform tests.throws($q$select public.submit_contact_message('test-gate-secret-not-real', 'ip-r', 'C6',
            null, '+91 00000 00043', 'Msg', true)$q$, 'PT429', 'DB4 sixth contact message in 10 minutes is rate limited');

  for i in 1..30 loop
    perform public.submit_guestbook_entry('test-gate-secret-not-real', 'ip-b', 'Wisher ' || i, 'Wish ' || i, null);
  end loop;
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.guestbook_entries where display_name like 'Wisher %') = 30,
                   'DB4 guestbook accepts 30 entries from one ip_hash in 10 minutes');
  perform tests.as_anon();
  perform tests.throws($q$select public.submit_guestbook_entry('test-gate-secret-not-real', 'ip-b', 'Wisher 31', 'Wish', null)$q$,
            'PT429', 'DB4 31st guestbook entry is rate limited', 'rate_limited');
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.guestbook_entries where display_name like 'Wisher %') = 30,
                   'DB4 rate-limited guestbook call saved nothing');
end $$;
rollback;

-- Validation: each bad input raises PT400 and saves nothing.
begin;
do $$
declare
  s constant text := 'test-gate-secret-not-real';
  long101 constant text := repeat('a', 101);
  cases constant text[][] := array[
    ['guest: empty name',          format($q$select public.submit_guest_registration(%L,'ip-x','','+91 00000 00050',null,current_date + 7,null,true)$q$, s)],
    ['guest: blank name',          format($q$select public.submit_guest_registration(%L,'ip-x','   ','+91 00000 00050',null,current_date + 7,null,true)$q$, s)],
    ['guest: null name',           format($q$select public.submit_guest_registration(%L,'ip-x',null,'+91 00000 00050',null,current_date + 7,null,true)$q$, s)],
    ['guest: name over 100',       format($q$select public.submit_guest_registration(%L,'ip-x',%L,'+91 00000 00050',null,current_date + 7,null,true)$q$, s, long101)],
    ['guest: missing phone',       format($q$select public.submit_guest_registration(%L,'ip-x','Name',null,null,current_date + 7,null,true)$q$, s)],
    ['guest: phone over 20',       format($q$select public.submit_guest_registration(%L,'ip-x','Name','+91 00000 00000 00000 0',null,current_date + 7,null,true)$q$, s)],
    ['guest: phone with letters',  format($q$select public.submit_guest_registration(%L,'ip-x','Name','call me maybe',null,current_date + 7,null,true)$q$, s)],
    ['guest: email over 254',      format($q$select public.submit_guest_registration(%L,'ip-x','Name','+91 00000 00050',%L,current_date + 7,null,true)$q$, s, repeat('e', 250) || '@example.test')],
    ['guest: malformed email',     format($q$select public.submit_guest_registration(%L,'ip-x','Name','+91 00000 00050','not-an-email',current_date + 7,null,true)$q$, s)],
    ['guest: missing visit date',  format($q$select public.submit_guest_registration(%L,'ip-x','Name','+91 00000 00050',null,null,null,true)$q$, s)],
    ['guest: heard_from over 100', format($q$select public.submit_guest_registration(%L,'ip-x','Name','+91 00000 00050',null,current_date + 7,%L,true)$q$, s, long101)],
    ['guest: consent false',       format($q$select public.submit_guest_registration(%L,'ip-x','Name','+91 00000 00050',null,current_date + 7,null,false)$q$, s)],
    ['guest: consent null',        format($q$select public.submit_guest_registration(%L,'ip-x','Name','+91 00000 00050',null,current_date + 7,null,null)$q$, s)],
    ['guest: missing ip_hash',     format($q$select public.submit_guest_registration(%L,null,'Name','+91 00000 00050',null,current_date + 7,null,true)$q$, s)],
    ['rsvp: party size 0',         format($q$select public.submit_rsvp(%L,'ip-x',150,'Name','+91 00000 00050',null,'guest',0,true)$q$, s)],
    ['rsvp: party size 11',        format($q$select public.submit_rsvp(%L,'ip-x',150,'Name','+91 00000 00050',null,'guest',11,true)$q$, s)],
    ['rsvp: party size null',      format($q$select public.submit_rsvp(%L,'ip-x',150,'Name','+91 00000 00050',null,'guest',null,true)$q$, s)],
    ['rsvp: bad attendee type',    format($q$select public.submit_rsvp(%L,'ip-x',150,'Name','+91 00000 00050',null,'vip',1,true)$q$, s)],
    ['rsvp: consent false',        format($q$select public.submit_rsvp(%L,'ip-x',150,'Name','+91 00000 00050',null,'guest',1,false)$q$, s)],
    ['rsvp: draft meeting',        format($q$select public.submit_rsvp(%L,'ip-x',2,'Name','+91 00000 00050',null,'guest',1,true)$q$, s)],
    ['rsvp: unknown meeting',      format($q$select public.submit_rsvp(%L,'ip-x',4242,'Name','+91 00000 00050',null,'guest',1,true)$q$, s)],
    ['rsvp: empty name',           format($q$select public.submit_rsvp(%L,'ip-x',150,'','+91 00000 00050',null,'guest',1,true)$q$, s)],
    ['guestbook: empty name',      format($q$select public.submit_guestbook_entry(%L,'ip-x','','Wish',null)$q$, s)],
    ['guestbook: empty message',   format($q$select public.submit_guestbook_entry(%L,'ip-x','Name','  ',null)$q$, s)],
    ['guestbook: message over 300',format($q$select public.submit_guestbook_entry(%L,'ip-x','Name',%L,null)$q$, s, repeat('m', 301))],
    ['guestbook: name over 100',   format($q$select public.submit_guestbook_entry(%L,'ip-x',%L,'Wish',null)$q$, s, long101)],
    ['guestbook: relation over 100',format($q$select public.submit_guestbook_entry(%L,'ip-x','Name','Wish',%L)$q$, s, long101)],
    ['contact: empty name',        format($q$select public.submit_contact_message(%L,'ip-x','',null,null,'Hello',true)$q$, s)],
    ['contact: empty message',     format($q$select public.submit_contact_message(%L,'ip-x','Name',null,null,'',true)$q$, s)],
    ['contact: message over 1000', format($q$select public.submit_contact_message(%L,'ip-x','Name',null,null,%L,true)$q$, s, repeat('m', 1001))],
    ['contact: consent false',     format($q$select public.submit_contact_message(%L,'ip-x','Name',null,null,'Hello',false)$q$, s)],
    ['contact: malformed email',   format($q$select public.submit_contact_message(%L,'ip-x','Name','a@b',null,'Hello',true)$q$, s)]
  ];
  i int;
begin
  perform tests.as_anon();
  for i in 1 .. array_length(cases, 1) loop
    perform tests.throws(cases[i][2], 'PT400', 'DB4 invalid input refused: ' || cases[i][1], 'invalid_input');
  end loop;
  perform tests.as_owner();
  perform tests.ok((select count(*) from public.guest_registrations) = 1
               and (select count(*) from public.rsvps) = 1
               and (select count(*) from public.guestbook_entries) = 3
               and (select count(*) from public.contact_messages) = 1
               and (select count(*) from private.form_rate_limits) = 0,
                   'DB4 invalid inputs saved nothing');
  -- boundaries that must pass
  perform tests.as_anon();
  perform tests.lives(format($q$select public.submit_guestbook_entry(%L,'ip-y',%L,%L,null)$q$, s, repeat('n', 100), repeat('m', 300)),
                      'DB4 guestbook accepts name of 100 and message of 300');
  perform tests.lives(format($q$select public.submit_contact_message(%L,'ip-y','Name',null,'+91 00000 00043',%L,true)$q$, s, repeat('m', 1000)),
                      'DB4 contact accepts message of 1000');
  perform tests.lives(format($q$select public.submit_rsvp(%L,'ip-y',150,'Name','+91 00000 00050',null,'member',10,true)$q$, s),
                      'DB4 rsvp accepts party size 10');
  perform tests.lives(format($q$select public.submit_rsvp(%L,'ip-y',150,'Name','+91 00000 00050',null,'guest',1,true)$q$, s),
                      'DB4 rsvp accepts party size 1');
  perform tests.as_owner();
end $$;
rollback;

-- Club rules: contact needs phone or email (B1), RSVPs close when the
-- meeting starts (B2), visit date is today to 366 days ahead in India (B3).
begin;
insert into public.meetings (number, title, starts_at, ends_at, status) values
  (951, 'Running meeting', now() - interval '1 minute', now() + interval '2 hours', 'published'),
  (952, 'Soon meeting',    now() + interval '1 hour',   now() + interval '3 hours', 'published');
do $$
declare
  s constant text := 'test-gate-secret-not-real';
  ist constant date := (now() at time zone 'Asia/Kolkata')::date;
  d text;
begin
  perform tests.as_anon();
  -- B1
  perform tests.throws(format($q$select public.submit_contact_message(%L,'ip-b1a','Name',null,null,'Hello',true)$q$, s),
                       'PT400', 'DB4 contact with neither phone nor email is refused', 'invalid_input');
  perform tests.throws(format($q$select public.submit_contact_message(%L,'ip-b1b','Name','  ','',' Hello ',true)$q$, s),
                       'PT400', 'DB4 contact with blank phone and email is refused', 'invalid_input');
  begin
    perform public.submit_contact_message(s, 'ip-b1c', 'Name', null, null, 'Hello', true);
    d := 'no error';
  exception when others then
    get stacked diagnostics d = pg_exception_detail;
  end;
  perform tests.ok(d = 'phone_or_email', 'DB4 contact without phone and email names the field phone_or_email', d);
  perform tests.lives(format($q$select public.submit_contact_message(%L,'ip-b1d','Name','a@example.test',null,'Hello',true)$q$, s),
                      'DB4 contact with only an email is accepted');
  perform tests.lives(format($q$select public.submit_contact_message(%L,'ip-b1e','Name',null,'+91 00000 00044','Hello',true)$q$, s),
                      'DB4 contact with only a phone is accepted');
  -- B2
  perform tests.throws(format($q$select public.submit_rsvp(%L,'ip-b2a',951,'Name','+91 00000 00050',null,'guest',1,true)$q$, s),
                       'PT400', 'DB4 RSVP is closed once the meeting has started', 'rsvp_closed');
  perform tests.throws(format($q$select public.submit_rsvp(%L,'ip-b2b',1,'Name','+91 00000 00050',null,'guest',1,true)$q$, s),
                       'PT400', 'DB4 RSVP is closed for a past meeting', 'rsvp_closed');
  perform tests.throws(format($q$select public.submit_rsvp(%L,'ip-b2c',2,'Name','+91 00000 00050',null,'guest',1,true)$q$, s),
                       'PT400', 'DB4 RSVP for a draft meeting is invalid_input, not closed', 'invalid_input');
  perform tests.lives(format($q$select public.submit_rsvp(%L,'ip-b2d',952,'Name','+91 00000 00050',null,'guest',1,true)$q$, s),
                      'DB4 RSVP is open until the meeting starts');
  -- B3
  perform tests.throws(format($q$select public.submit_guest_registration(%L,'ip-b3a','Name','+91 00000 00050',null,%L,null,true)$q$, s, ist - 1),
                       'PT400', 'DB4 guest visit date yesterday (India time) is refused', 'invalid_input');
  perform tests.throws(format($q$select public.submit_guest_registration(%L,'ip-b3b','Name','+91 00000 00050',null,%L,null,true)$q$, s, ist + 367),
                       'PT400', 'DB4 guest visit date 367 days ahead is refused', 'invalid_input');
  begin
    perform public.submit_guest_registration(s, 'ip-b3c', 'Name', '+91 00000 00050', null, ist - 1, null, true);
    d := 'no error';
  exception when others then
    get stacked diagnostics d = pg_exception_detail;
  end;
  perform tests.ok(d = 'visit_date', 'DB4 a visit date out of range names the field visit_date', d);
  perform tests.lives(format($q$select public.submit_guest_registration(%L,'ip-b3d','Name','+91 00000 00050',null,%L,null,true)$q$, s, ist),
                      'DB4 guest visit date today (India time) is accepted');
  perform tests.lives(format($q$select public.submit_guest_registration(%L,'ip-b3e','Name','+91 00000 00050',null,%L,null,true)$q$, s, ist + 366),
                      'DB4 guest visit date 366 days ahead is accepted');
  perform tests.as_owner();
end $$;
rollback;
