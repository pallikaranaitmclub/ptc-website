# Database

Supabase Postgres. Migrations live in `supabase/migrations` (forward only, applied in file order). Tests live in `supabase/tests`. Times are stored as `timestamptz` (UTC) and shown in Asia/Kolkata by the app.

## Tables

| Table | Holds | Who can reach it |
|---|---|---|
| site_settings | key, value (jsonb), is_public | admins; public rows via `public_settings()` |
| people | members, alumni, guests of honour, with four consent flags (all off by default) | admins; masked via read doors |
| admin_users | who is an admin (`user_id` = Supabase Auth user) | admins |
| officer_terms | ExCom roles per term, e.g. `2026-27` | admins; `public_excom()` |
| meetings | number, title, theme, times, draft/published, kind, agenda, recap | admins; read doors |
| meeting_guests | chief guests for a meeting | admins; `public_celebration()` |
| awards | meeting, contest and Pathways awards | admins; `public_awards()` |
| photos | storage path, caption, alt text, consent_confirmed, published | admins; `public_photos()` |
| milestones | club history timeline | admins; `public_milestones()` |
| testimonials | quotes with consent | admins; `public_testimonials()` |
| newsletters | issues with PDF and cover | admins; `public_newsletters()` |
| faqs | questions and answers | admins; `public_faqs()` |
| guestbook_entries | wishes; pending, approved or rejected | admins; approved via `public_guestbook()` |
| guest_registrations | guest visit sign-ups | admins only; written by a door |
| rsvps | RSVPs for a meeting | admins only; written by a door |
| contact_messages | contact form messages | admins only; written by a door |
| audit_log | who changed which row and which columns (never the values) | admins read; only triggers write |
| private.form_rate_limits | form, ip_hash, time | nobody through the API |
| private.app_secrets | sha256 hash of the form gate secret | nobody through the API |

Storage: bucket `public-media` (public URLs) and `private-media` (private). Only admins upload, change, delete or list files. Paths in the tables are written as `<bucket>/<file>`, for example `public-media/photos/150-stage.jpg`. The database refuses a photo in `public-media` unless `consent_confirmed` is on, and a person's photo in `public-media` unless `consent_photo` is on. So: upload to `private-media` first, move the file to `public-media` once consent is confirmed.

## Access in one paragraph

Visitors (role `anon`) have no rights on any table. Everything they see or send goes through "doors": functions in schema `public` that run with the owner's rights, have an empty `search_path`, and are granted one by one. A logged-in user is an admin only if their id is in `admin_users`; every table policy checks `public.is_admin()`. A logged-in user who is not an admin sees nothing. The last admin cannot be removed. Every insert, update and delete on the managed tables adds an `audit_log` row (actor is null for doors and maintenance jobs). New tables and functions in `public` start with no API rights, so they must be granted on purpose.

## Doors

| Door | Who may call | Returns |
|---|---|---|
| public_settings() | anon, authenticated | public settings |
| public_people() | anon, authenticated | public people, masked |
| public_excom() | anon, authenticated | officer terms of public people, all terms, newest first |
| public_meetings() | anon, authenticated | published meetings (no agenda) |
| public_meeting(p_number) | anon, authenticated | one published meeting with agenda and recap |
| public_awards() | anon, authenticated | published awards of public people |
| public_photos(p_meeting_number) | anon, authenticated | public photos, all or for one meeting (null = all) |
| public_milestones() | anon, authenticated | published milestones |
| public_testimonials() | anon, authenticated | consented, published quotes of public people |
| public_newsletters() | anon, authenticated | published issues |
| public_faqs() | anon, authenticated | published FAQs |
| public_guestbook(p_limit, p_offset) | anon, authenticated | approved wishes, newest first, limit 1 to 100 |
| public_celebration() | anon, authenticated | jsonb: next (or latest) published milestone meeting, agenda, public chief guests |
| submit_guest_registration, submit_rsvp, submit_guestbook_entry, submit_contact_message | the Next.js server only (needs the gate secret) | new row id |
| mark_alert_status(gate, form, id, 'sent' or 'failed') | the Next.js server only | true if the row exists |

`is_admin()` is callable by logged-in users only. Everything else (helpers, triggers, retention) lives in schema `private`, which the API cannot reach.

Write doors check, in order: gate secret, inputs, rate limit, then save. Errors the server can map:

- `PT403` `gate_not_configured` or `gate_rejected`: server setup problem.
- `PT400` `invalid_input`, field name in `detail`: bad form input. Limits: names 100, phone 20 (digits, spaces, `+ ( ) -`), email 254, guestbook message 300, other messages 1000, party size 1 to 10, consent must be true (registration, RSVP, contact). RSVPs only for published meetings that have not ended.
- `PT429` `rate_limited`: show "Please try again in a few minutes". More than 5 per ip_hash per form in 10 minutes (30 for the guestbook).

## Consent masking

A person appears in any read door only when `consent_profile` is on. Their photo path is returned only when `consent_photo` is on, phone only when `consent_phone` is on, email only when `consent_email` is on; otherwise the field is null. A photo needs `consent_confirmed` and `published`. A testimonial needs its own `consent`, `published` and a public person. Awards and chief guests show only public people. The guestbook returns only `approved` entries and never has phone or email. Settings appear only when `is_public` is on. Unpublished meetings, milestones, newsletters and FAQs never appear.

## Setting the gate secret

The server keeps the secret in its environment. The database keeps only its sha256 hash. Until the hash is set, every write door refuses (fail closed).

1. Make a secret on your own computer: `openssl rand -hex 32`. Put it in the server's environment settings, not in the repo or chat.
2. Hash it on your own computer: `printf '%s' 'THE_SECRET' | sha256sum` (64 hex characters).
3. In the Supabase SQL editor, run the one statement, pasting only the hash:

```sql
insert into private.app_secrets (name, secret_hash) values ('form_gate', 'PASTE_THE_64_CHARACTER_HASH')
on conflict (name) do update set secret_hash = excluded.secret_hash, updated_at = now();
```

To rotate, repeat with a new secret, then update the server.

## Adding the first admin

1. Create the user in Supabase: Authentication, Users, Add user (or sign in once on the admin page).
2. In the SQL editor (it runs as the owner, so it is allowed):

```sql
insert into public.admin_users (user_id) select id from auth.users where email = 'their-address@example.com';
```

After that, admins add and remove other admins from the admin screens.

## Retention

`private.run_retention()` deletes guest registrations and contact messages older than 12 months, RSVPs 3 months after their meeting, and rate-limit rows older than 1 day. The migration schedules it daily at 03:00 India time with pg_cron when pg_cron can be enabled. If not, enable pg_cron in the dashboard and run: `select cron.schedule('ptc-retention', '30 21 * * *', 'select private.run_retention()');`

## Running the tests locally

Needs `psql` and any Postgres 15 or newer where you are a superuser (no Supabase needed):

```sh
PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres supabase/tests/run.sh
```

Optional: `PGPASSWORD`, `PGDATABASE` (default `postgres`), `PTC_TEST_DB_PREFIX` (default `ptc_test`), `PTC_TEST_KEEP=1` to keep the test databases. The runner builds two fresh databases with `shim.sql` (a small Supabase look-alike) and all migrations, applied as a non-superuser role, then runs each `*_test.sql` in its own copy with `fixtures.sql` (invented people, fake numbers). It prints one `ok` or `not ok` line per check and exits non-zero on any failure. Never apply `shim.sql` to a real Supabase project.

## Phase 2: how it fits

- Member login: `people.auth_user_id` already links a person to a Supabase Auth user. Add policies such as "a member may read and update their own consent flags" using `auth_user_id = (select auth.uid())`. No table changes.
- Speeches: a new table `speeches(id, meeting_id references meetings, person_id references people, title, project, ...)` with the same admin policy and audit trigger, plus a read door that applies the person masking.
- Posts: a new table `posts(id, title, body, published, published_at, author_person_id references people)` with the admin policy, audit trigger and a `public_posts()` door.
- DCP goals: a new table `dcp_goals(id, term_label, goal_number, achieved_on, note)` keyed by the same `term_label` format as `officer_terms`.

For each new table: enable RLS, grant to `authenticated` with the `admin_all` policy, add the `audit_row_change` trigger, add fixtures, and the access matrix test will check it automatically.
