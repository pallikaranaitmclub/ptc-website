-- DB5 Guestbook flow: pending, then approved by an admin, or rejected.

insert into private.app_secrets (name, secret_hash)
values ('form_gate', encode(sha256(convert_to('test-gate-secret-not-real', 'UTF8')), 'hex'));

begin;
do $$
declare id_a uuid; id_r uuid;
begin
  perform tests.as_anon();
  id_a := public.submit_guestbook_entry('test-gate-secret-not-real', 'ip-g', 'Flow Wisher', 'Flow wish to approve', null);
  id_r := public.submit_guestbook_entry('test-gate-secret-not-real', 'ip-g', 'Flow Rejected', 'Flow wish to reject', null);
  perform tests.ok(not exists (select 1 from public.public_guestbook(100, 0) where id in (id_a, id_r)),
                   'DB5 new guestbook entries are pending and not public');

  -- a logged-in non-admin cannot approve
  perform tests.as_user(tests.user_id());
  update public.guestbook_entries set status = 'approved' where id = id_a;
  perform tests.as_anon();
  perform tests.ok(not exists (select 1 from public.public_guestbook(100, 0) where id = id_a),
                   'DB5 a non-admin cannot approve an entry');

  perform tests.as_user(tests.admin_id());
  update public.guestbook_entries set status = 'approved' where id = id_a;
  update public.guestbook_entries set status = 'rejected' where id = id_r;
  perform tests.ok((select reviewed_by = tests.admin_id() and reviewed_at is not null
                      from public.guestbook_entries where id = id_a),
                   'DB5 approval records reviewer and time');
  perform tests.as_anon();
  perform tests.ok(exists (select 1 from public.public_guestbook(100, 0) where id = id_a and message = 'Flow wish to approve'),
                   'DB5 approved entry appears in public_guestbook');
  perform tests.ok(not exists (select 1 from public.public_guestbook(100, 0) where id = id_r),
                   'DB5 rejected entry never appears');
  perform tests.ok((select id from public.public_guestbook(1, 0)) = id_a,
                   'DB5 newest approved entry comes first');
  perform tests.as_owner();
end $$;
rollback;
