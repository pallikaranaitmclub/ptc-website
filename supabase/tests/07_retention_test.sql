-- DB8 Retention removes only rows past their limits.

begin;
-- meetings for RSVP retention
insert into public.meetings (id, number, title, starts_at, status) values
  ('12000000-0000-4000-8000-000000000901', 901, 'Old meeting',    now() - interval '3 months 2 days', 'published'),
  ('12000000-0000-4000-8000-000000000902', 902, 'Recent meeting', now() - interval '2 months 25 days', 'published');

insert into public.guest_registrations (full_name, phone, visit_date, consent_at, created_at) values
  ('Old Guest',    '+91 00000 00070', current_date, now(), now() - interval '12 months 1 day'),
  ('Recent Guest', '+91 00000 00071', current_date, now(), now() - interval '11 months 29 days');
insert into public.contact_messages (full_name, message, consent_at, created_at) values
  ('Old Contact',    'old', now(), now() - interval '12 months 1 day'),
  ('Recent Contact', 'new', now(), now() - interval '11 months 29 days');
insert into public.rsvps (meeting_id, full_name, phone, attendee_type, party_size, consent_at) values
  ('12000000-0000-4000-8000-000000000901', 'Old Rsvp',    '+91 00000 00072', 'guest', 1, now()),
  ('12000000-0000-4000-8000-000000000902', 'Recent Rsvp', '+91 00000 00073', 'guest', 1, now());
insert into private.form_rate_limits (form, ip_hash, created_at) values
  ('guestbook', 'ip-old', now() - interval '25 hours'),
  ('guestbook', 'ip-new', now() - interval '23 hours');
insert into public.audit_log (table_name, row_id, action, at) values
  ('test_table', 'old-audit', 'insert', now() - interval '24 months 1 day'),
  ('test_table', 'new-audit', 'insert', now() - interval '23 months 29 days');
insert into public.guestbook_entries (display_name, message, status, reviewed_at, created_at) values
  ('Old Rejected',        'x', 'rejected', now() - interval '3 months 1 day',  now() - interval '4 months'),
  ('Recent Rejected',     'x', 'rejected', now() - interval '2 months 29 days', now() - interval '5 months'),
  ('Unreviewed Rejected', 'x', 'rejected', null,                              now() - interval '3 months 1 day'),
  ('Old Approved',        'x', 'approved', now() - interval '2 years',         now() - interval '2 years'),
  ('Old Pending',         'x', 'pending',  null,                              now() - interval '2 years');

select tests.throws('select private.run_retention()', '42501', 'DB8 anon cannot run retention')
  from (select tests.as_anon()) x;
select tests.as_owner();

select private.run_retention();

select tests.ok(not exists (select 1 from public.guest_registrations where full_name = 'Old Guest')
            and exists (select 1 from public.guest_registrations where full_name = 'Recent Guest')
            and exists (select 1 from public.guest_registrations where full_name = 'Fake Guest'),
                'DB8 guest registrations older than 12 months are deleted, newer kept');
select tests.ok(not exists (select 1 from public.contact_messages where full_name = 'Old Contact')
            and exists (select 1 from public.contact_messages where full_name = 'Recent Contact')
            and exists (select 1 from public.contact_messages where full_name = 'Fake Contact'),
                'DB8 contact messages older than 12 months are deleted, newer kept');
select tests.ok(not exists (select 1 from public.rsvps where full_name = 'Old Rsvp')
            and exists (select 1 from public.rsvps where full_name = 'Recent Rsvp')
            and exists (select 1 from public.rsvps where full_name = 'Fake Rsvp'),
                'DB8 rsvps are deleted 3 months after their meeting, others kept');
select tests.ok(not exists (select 1 from private.form_rate_limits where ip_hash = 'ip-old')
            and exists (select 1 from private.form_rate_limits where ip_hash = 'ip-new'),
                'DB8 rate-limit rows older than 1 day are deleted, newer kept');
select tests.ok((select count(*) from public.meetings where number in (901, 902)) = 2
            and (select count(*) from public.people) = 5
            and (select count(*) from public.guestbook_entries
                  where display_name in ('Happy Visitor', 'Pending Visitor', 'Rude Visitor')) = 3,
                'DB8 retention touches nothing else');
select tests.ok(not exists (select 1 from public.audit_log where row_id = 'old-audit')
            and exists (select 1 from public.audit_log where row_id = 'new-audit'),
                'DB8 audit_log rows older than 24 months are deleted, newer kept');
select tests.ok(not exists (select 1 from public.guestbook_entries where display_name = 'Old Rejected')
            and exists (select 1 from public.guestbook_entries where display_name = 'Recent Rejected'),
                'DB8 rejected wishes are deleted 3 months after review, newer kept');
select tests.ok(not exists (select 1 from public.guestbook_entries where display_name = 'Unreviewed Rejected'),
                'DB8 rejected wishes without reviewed_at fall back to created_at');
select tests.ok(exists (select 1 from public.guestbook_entries where display_name = 'Old Approved')
            and exists (select 1 from public.guestbook_entries where display_name = 'Old Pending'),
                'DB8 approved and pending wishes are kept however old');
rollback;
