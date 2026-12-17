# Database

Supabase Postgres. Migrations live in `supabase/migrations` (forward only, applied in file order). Tests live in `supabase/tests`. Times are stored as `timestamptz` (UTC) and shown in Asia/Kolkata by the app.

## Tables

| Table | Holds | Who can reach it |
|---|---|---|
| site_settings | key, value (jsonb), is_public | admins; public rows via `public_settings()` |
| people | members, alumni, guests of honour, with four consent flags (all off by default), an optional `t360_name` (admin only) and `weekly_emails` (on by default) | admins; masked via read doors |
| admin_users | who is an admin (`user_id` = Supabase Auth user) | admins |
| officer_terms | ExCom roles per term, e.g. `2026-27`, with an optional `note` (up to 400 characters) | admins; `public_excom()` |
| meetings | number, title, theme, times, draft/published, kind, agenda, recap, `role_booking` (`t360` or `site`), `agenda_plan` (admin changes to the agenda, null = template) | admins; read doors |
| meeting_guests | chief guests and leaders of a meeting, with an optional `message` (up to 1000 characters) | admins; `public_celebration()`, `public_meeting()` |
| awards | meeting, contest and Pathways awards | admins; `public_awards()` |
| photos | storage path, caption, alt text, consent_confirmed, published, kind (poster, group, winner or moment; default moment) | admins; `public_photos()`, the poster via `public_meetings()` and `public_meeting()` |
| milestones | club history timeline | admins; `public_milestones()` |
| testimonials | quotes with consent | admins; `public_testimonials()` |
| newsletters | issues with PDF and cover | admins; `public_newsletters()` |
| faqs | questions and answers | admins; `public_faqs()` |
| guestbook_entries | wishes; pending, approved or rejected | admins; approved via `public_guestbook()` |
| guest_registrations | guest visit sign-ups, with `invited_by` (person, from an invite link), `email_opt_in_at`, `stage` and its dates, `emails_stopped_at` | admins only; written by a door; stage changed by admins (audited) |
| invite_codes | one invite code per person (16 hex characters), made by a trigger | admins read only; a member reads their own with `member_invite_code()`; no audit trigger |
| guest_email_log | one row per (registration, message) of the guest emails: status, error code, attempts; unique | admins read only; only the `guest_job_*` doors write; no audit trigger |
| guest_email_runs | one row per run of the guest email job: time, outcome, counts, up to 10 error codes; never names or emails | admins read only; only `guest_job_record_run` writes; no audit trigger |
| rsvps | RSVPs for a meeting | admins only; written by a door |
| contact_messages | contact form messages | admins only; written by a door |
| t360_meetings | T360 meetings copied by the sync: T360 id, India date, T360 number, start and end time, agenda link | admins; `public_meeting_roles()`; written by `t360_apply_snapshot` |
| meeting_roles | roles of each T360 meeting: T360 role id, name, classification, open or booked, raw T360 name, linked person | admins; `public_meeting_roles()` (masked); written by `t360_apply_snapshot` |
| meeting_role_slots | roles of a meeting booked on the website: name, the member or guest who has it, and the speech, Grammarian or Toastmaster details | admins; members through the `member_*` functions; `public_meeting_slots()` (masked) |
| t360_sync_runs | one row per sync call: time, outcome (`ok`, `refused`, `unauthorized`), counts, error code; never names | admins read only; only `t360_apply_snapshot` writes; no audit trigger |
| weekly_email_log | one row per (meeting, message, person) of the weekly emails: status `sending`, `sent` or `failed`, short error code, attempts; unique, so an email goes at most once | admins read only; only the `weekly_job_*` doors write; no audit trigger |
| weekly_email_runs | one row per run of the weekly email job: time, outcome, meeting number, message, counts, up to 10 error codes; never names or emails | admins read only; only `weekly_job_record_run` writes; no audit trigger |
| site_visits | one row per public page view or saved form (`kind` `view`, `guest_registration`, `contact`, `rsvp`): time, daily visitor code, path, referrer host, source group, utm values, device, country; never an IP address or user agent | admins read only; only `record_site_visit` writes; no audit trigger |
| audit_log | who changed which row or storage file and which columns (never the values) | admins read; only triggers write |
| private.form_rate_limits | form, ip_hash, time | nobody through the API |
| private.guest_email_tokens | one stop-link token per guest registration (64 hex characters), made by a trigger | nobody through the API; only `guest_job_state` hands tokens to the job |
| private.email_tokens | one stop-link token per person (64 hex characters), made by a trigger for each new person | nobody through the API; only `weekly_job_state` hands tokens to the job |
| private.app_secrets | sha256 hashes of the form gate secret (`form_gate`), the T360 sync secret (`t360_sync`) and the weekly job secret (`weekly_job`, the hash of `CRON_SECRET`) | nobody through the API |

## Site settings keys

The admin Settings screen writes these keys to `site_settings` (value is a JSON string, or JSON `true`/`false` for a switch). The public pages read them
through `public_settings()`; a missing or unusable value falls back to the built-in one in `src/content/seed.ts`. Keep
the keys stable; the list lives in `src/lib/content/settings.ts`.

| Key | What it is | is_public |
|---|---|---|
| schedule.weekday, schedule.start_time, schedule.end_time, schedule.arrive_by | meeting day and times as text, e.g. "Sunday", "4:00 PM" | always on |
| venue.name, venue.street_address, venue.locality, venue.city, venue.postal_code | the usual venue | always on |
| contact.name, contact.role | the person guests contact | always on |
| contact.phone | their phone with country code; Call buttons, and WhatsApp unless contact.whatsapp is set | admin switch |
| contact.whatsapp | optional separate WhatsApp number | always on |
| social.facebook, social.instagram, social.linkedin, social.whatsapp_channel, social.youtube | optional https links shown in the footer | always on |
| president.message, president.name | "A message from our President" on the home page and /excom: plain text up to 800 characters (line breaks kept) and the President's name up to 100 | on only while president.consent is on |
| president.consent | switch: the President agreed to the message, name and photo being on the website. The section shows only with a message, a name and this on; otherwise nothing. No photo is stored in settings: the photo is the one of the person who holds `President` in the newest term `public_excom()` returns (so only with their `consent_profile` and `consent_photo`); without one the message shows alone, alt text "<name>, President of Pallikaranai Toastmasters Club" | always on |
| weekly.emails_on | switch: "Send weekly emails" (JSON `true` or `false`); missing means off. Saved by its own form on Settings, not in `src/lib/content/settings.ts` | always off |
| guest.emails_on | switch: "Send guest emails" (JSON `true` or `false`); missing means off. Its own form on Settings, separate from the weekly switch | always off |

## Meeting photos by kind

Migration `20261203090000_photo_kinds.sql` adds `photos.kind`: `poster`, `group`, `winner` or `moment` (check `photos_kind_check`; rows saved before it are moments). At most one published poster per meeting (unique index `photos_one_published_poster` on `meeting_id` where `kind = 'poster'` and `published`): a second one is refused with `23505`, so the admin app asks the admin to unpublish the first poster before publishing a new one, and extra posters stay private. The migration drops and creates `public_photos`, `public_meetings` and `public_meeting` (their return types changed) with the same rights as before.

## Leaders' messages and officer notes

Migration `20261207090000_leader_messages.sql` (club decisions of 7 Dec 2026) adds two plain-text columns:

- `meeting_guests.message`: a short message from a chief guest or leader of the meeting (District Director, Program Quality Director, club mentors, chief guests), at most 1000 characters (check `meeting_guests_message_length`). A leader is a `people` row, usually of kind `guest_of_honour`.
- `officer_terms.note`: a few lines from the officer on what the role taught them, at most 400 characters (check `officer_terms_note_length`).

Consent stays on the person: a message or note is returned only with the rest of its person, so only while `consent_profile` is on, and the photo only with `consent_photo`. A message or note that is empty or only spaces, tabs or line breaks comes back as null. `public_celebration()` (jsonb, replaced in place) and `public_meeting(p_number)` both build their chief guests with `private.meeting_guests_json(meeting_id)` (SECURITY INVOKER, no API rights), so the masking is the same in both. The migration drops and creates `public_meeting` and `public_excom` (their return types changed) with the same rights as before. The admin app saves messages on the meeting screen (`setMeetingGuests`) and notes on the ExCom form; the public pages show them on `/100` ("Messages from our leaders", before the meeting and in its recap), the meeting's page and `/excom`.

## Role board (T360 roles)

Migration `20261211090000_role_board.sql` (role board spec, decisions confirmed by Suresh on 11 Dec 2026). Members book roles in T360; a scheduled sync copies each upcoming meeting's roles into the site, and the public meeting page shows which roles are open or booked.

- `people.t360_name`: the person's name as T360 shows it, up to 100 characters, no control characters and no format characters that hide or reorder text (U+200B to U+200F, U+202A to U+202E, U+2066 to U+2069). Unique ignoring case and extra spaces (index `people_t360_name_key` on `lower(regexp_replace(btrim(t360_name), '\s+', ' ', 'g'))`), so a second person with the same T360 name is refused with `23505`. Admin only: no read door returns it.
- `t360_meetings`: primary key `t360_meeting_id` (T360's id), `meeting_date` (the India date as T360 gives it; not unique), `t360_number`, `start_time`, `end_time`, `agenda_url` (must match `https://app.t360.in/weblogin/pallikaranai-toastmasters-club/agenda/<number>/<uuid>`, lower-case hex). Audit rows use `t360_meeting_id` as `row_id`.
- `meeting_roles`: `t360_role_id` (unique), `t360_meeting_id` (deleted with its meeting), `role_name` (1 to 80 characters), `classification` (up to 80), `status` (`open` or `booked`), `t360_name` (up to 100; always null when open), `person_id` (set null if the person is deleted). No control characters in any text, and none of the format characters above.
- `t360_sync_runs`: `id`, `ran_at`, `outcome`, `meetings`, `roles`, `error_code`. Admins may read it (`admin_select`); nobody inserts, updates or deletes it through the API.

The write door `t360_apply_snapshot(p_secret, p_snapshot)` (jsonb) is called by the sync over PostgREST with the anon key; logged-in users cannot call it. It:

1. Checks the secret: sha256 hex of `p_secret` must equal the `t360_sync` row of `private.app_secrets`. No row, or another secret: one run row `unauthorized` / `bad_secret` (at most 30 such rows an hour, so the public anon key alone cannot fill the log; the count and the insert take an advisory lock with `pg_try_advisory_xact_lock`, and a call that finds it taken is refused without a row and never waits), returns `{"ok":false,"error":"bad_secret"}`.
2. Validates the whole snapshot, `{"meetings":[{"t360_meeting_id","date","number","start_time","end_time","agenda_url","roles":[{"t360_role_id","role","classification","status","assigned_to"}]}]}`, before writing anything. On the first problem it writes one run row `refused` with the code and returns `{"ok":false,"error":<code>}`. Codes: `bad_shape` (not an object, `meetings` or `roles` not an array, a meeting or role not an object), `too_many_meetings` (over 10), `bad_id` (a meeting or role id not a uuid), `duplicate_meeting_id`, `duplicate_role_id` (anywhere in the snapshot), `bad_date` (not a real `YYYY-MM-DD`), `duplicate_date` (two meetings on one date), `bad_number` (not a positive integer), `bad_time` (not `HH:MM` or `HH:MM:SS`), `bad_agenda_url`, `no_roles`, `too_many_roles` (over 80 in a meeting), `bad_role` (empty or over 80), `bad_classification` (over 80), `bad_assigned_to` (over 100), `control_chars` (a control character or a zero-width, direction or bidi format character in any text, even a name on an open role), `bad_status` (not exactly `open` or `booked`). Lengths count characters after trimming and collapsing spaces. An empty `meetings` array is valid.
3. Applies it in one go: upserts the meetings, deletes the roles of those meetings that the snapshot no longer has, upserts the roles by `t360_role_id` (a role may move to another meeting). A row is updated only when a value differs, so a repeat of the same snapshot writes no audit rows. Text is stored trimmed with inner spaces collapsed. `t360_name` is `assigned_to` when booked, null when open. `person_id` is the person whose `t360_name` matches `assigned_to` ignoring case and extra spaces (linked whatever their consent; consent is applied when reading), else null; a person given a `t360_name` later is linked by the next sync. Meetings not in the snapshot are untouched. An unexpected error undoes the apply and logs `refused` / `apply_failed`.
4. Writes one run row `ok` with the counts and returns `{"ok":true,"meetings":n,"roles":n,"deleted":n,"linked":n}`.

The door never raises for these failures, so the run row is always kept. Only one sync runs at a time (advisory lock).

The read door `public_meeting_roles(p_number)` returns `role_name`, `classification`, `status`, `display_name`, `agenda_url`, `last_synced_at` for the published site meeting with that number, but only when its India date (`starts_at` in Asia/Kolkata) has exactly one published site meeting and exactly one T360 meeting; otherwise no rows. `display_name` is the linked person's `full_name` only when the role is booked and the person has `consent_profile`; it never returns `t360_name`. `last_synced_at` is the newest `ok` run (the same on every row). Which roles show on the board (main roles always, others only when booked) and whether the meeting is still upcoming are decided by the app.

To set the sync secret, follow "Setting the gate secret" below with the name `t360_sync` in place of `form_gate`. The raw secret lives only in the sync job's environment (`T360_SYNC_SECRET`).

## Role booking on the website

Migration `20261216090000_site_role_booking.sql` (role booking, slice 1). An admin switches one meeting at a time from T360 to booking on the website; members then book, withdraw and add details on the meeting's page.

- `meetings.role_booking`: `t360` (default; every existing meeting) or `site`. Switching a meeting back to `t360` while any of its slots has a holder is refused with `PT409` `site_bookings_exist` (trigger `private.guard_role_booking_switch`).
- `meeting_role_slots`: `meeting_id` (deleted with its meeting), `role_name` (1 to 80 characters, unique per meeting ignoring case and extra spaces, index `meeting_role_slots_name_key`), and at most one holder: `person_id` (set null if the person is deleted) or `guest_name` (1 to 100). Details: `speech_title`, `pathways_path`, `project`, `idiom`, `quote`, `theme` (up to 150 each), `word` (up to 50), `pathways_level` (1 to 5), `minutes_min` and `minutes_max` (1 to 60, min not above max). An open slot has no details, and a change of holder clears them (trigger `private.slot_holder_change`). No control characters and none of the hiding format characters in any text. RLS with `admin_all`; every change writes `audit_log`.
- The kind of a slot comes from its name (`private.slot_kind`): Prepared Speaker, Ice Breaker, Educational Speaker and Keynote Speaker slots are `speech` (title, path, level, project, minutes), Grammarian is `grammarian` (word, idiom, quote), Toastmaster of the Day is `tmod` (theme), Table Topics Speaker slots are `table_topics`. Table Topics Speaker slots and every other role have no details.

Member functions (SECURITY DEFINER, empty `search_path`, execute for `authenticated` only). Each finds the caller's person by `people.auth_user_id`; no login: `42501`; a login with no person: `PT404` `no_linked_person`. Only published `site` meetings count.

| Function | Does | Errors |
|---|---|---|
| member_book_role(p_slot_id) | gives the open slot to the caller; booking your own slot again does nothing. Locks the meeting row, so two members booking at once cannot both win | `PT404` `slot_not_found`, `PT409` `meeting_started` (now ≥ `starts_at`), `PT409` `just_taken`, `PT409` `already_has_role` (the caller already has a role in the meeting; Table Topics Speaker slots only count among themselves, so one of those may be held besides one other role) |
| member_withdraw_role(p_slot_id) | makes the caller's slot open again and clears its details | `PT404` `slot_not_found`, `PT403` `not_your_role`, `PT409` `meeting_started`, `PT409` `withdraw_closed` (within 24 hours of `starts_at`) |
| member_update_role_details(p_slot_id, speech_title, pathways_path, pathways_level, project, minutes_min, minutes_max, word, idiom, quote, theme) | saves the details of the caller's own slot until the start; empty text is stored as null | `PT404`, `PT403` `not_your_role`, `PT409` `meeting_started`, `PT400` `invalid_input` with the field in `detail` (too long, control characters, level or minutes out of range, or a field that does not belong to the slot's kind: `detail` `speech`, `grammarian` or `theme`) |
| member_my_roles() | the caller's slots in upcoming (not yet ended) published `site` meetings, soonest first, with their details | |

Admins change slots directly through the table (RLS `admin_all`), so they can assign a person or a guest, clear or rename at any time, even after the start and past the one-role rule.

The read door `public_meeting_slots(p_number)` returns `slot_id`, `role_name`, `status` (`open` or `booked`) and `display_name` for a published `site` meeting: the person's `full_name` only with `consent_profile`, `Guest` for a guest (never the guest's name), else null. `public_meeting_roles(p_number)` (replaced in place, same rights) now returns rows only for meetings with `role_booking` = `t360`, so a site meeting never shows T360's copy.

## Meeting agenda

Migration `20261217090000_meeting_agenda.sql`, tests `supabase/tests/21_meeting_agenda_test.sql`. The agenda of a `site` meeting is built by the app (`src/lib/roles/agenda.ts`) from the 17-segment template, the meeting's slots and `meetings.agenda_plan`. Only the admin's changes are stored, in that one jsonb column (null = the template, unchanged order, pairing by order). A column, not a table, so a save is one atomic update that the existing `meetings` RLS and audit trigger already cover (the audit row lists `agenda_plan` in `changed_columns`).

`agenda_plan` is `{"segments": [...], "pairings": [...]}`, checked by the trigger `private.check_agenda_plan()` (refused with `PT400` `invalid_input`, `detail` = `plan`, `segments` or `pairings`):
- `segments`: at most 40, in display order. Each is `{"key", "minutes", "hidden"}`: `key` a template key (used once) or `custom`; `minutes` a whole number 1 to 120; `hidden` true or false. A `custom` segment also has `title` (1 to 80 characters) and an optional `who` (up to 80), no control characters; a template segment has neither. An empty list means the template order and minutes. Template keys missing from the list are shown at the end.
- `pairings`: at most 30 `{"speaker", "evaluator"}` slot ids of this meeting, each used once; the speaker a Prepared Speaker or Ice Breaker slot, the evaluator an Evaluator slot. A pairing whose slot is later renamed or deleted is ignored when reading.

The read door `public_meeting_agenda(p_number)` returns one jsonb for a published `site` meeting, else null (draft, `t360` or unknown): `number`, `title`, `theme`, `starts_at`, `ends_at`, `plan` and `slots` (each `slot_id`, `role_name`, `status`, `display_name` masked as in `public_meeting_slots`, and the speech and Table Topics details the booker gave). The admin's WhatsApp text (full names) is built on the server from the admin's own reads; the LinkedIn text uses the same masking as the door.

## Weekly emails

Migration `20261219090000_weekly_emails.sql`, tests `supabase/tests/23_weekly_emails_test.sql`; app code in `src/lib/weekly/`, the cron route `src/app/api/cron/weekly/route.ts` (daily 13:00 UTC, 6:30 PM India, `vercel.json`). Setup: `ops/weekly-emails.md`.

- `people.weekly_emails`: on by default; off through the stop link or My profile. Changes are audited by the `people` trigger (the stop link with no actor).
- `private.email_tokens`: `person_id` (primary key, deleted with the person), `token` (unique, `^[0-9a-f]{64}$`, from two random UUIDs). A trigger makes one for each new person; existing people got one when the migration ran.
- `weekly_email_log`: `meeting_id`, `message` (`roles_open`, `still_open`, `details`, `final_agenda`), `person_id`, `status`, `error_code` (`^[a-z0-9_]{1,40}$`), `attempts`, `updated_at`; unique on (meeting, message, person). The job claims one row (`sending`) just before it sends, then marks it `sent` or `failed`. A `failed` row, or a row left `sending` for more than 15 minutes by a stopped run, can be claimed again; a `sent` row never. The job stops starting new sends after 40 seconds, so the people it did not reach stay unclaimed.
- `weekly_email_runs`: `ran_at`, `outcome` (`ok`, `nothing_due`, `some_failed`, `partial` (stopped at its 40-second time budget), `off`, `not_configured`, `failed`), `meeting_number`, `message`, `sent`, `failed`, `error_codes` (at most 10).

The job uses the anon key and its own secret (`CRON_SECRET`; its sha256 hash is `weekly_job` in `private.app_secrets`), never the service-role key. Each door checks the secret first: no hash is `PT403` `weekly_job_not_configured`, another secret `PT403` `bad_secret`.

| Function | What it does | Refusals |
|---|---|---|
| weekly_job_state(p_secret) | jsonb: `enabled` (the switch), `meetings` (every published `site` meeting starting within 7 days, earliest first), `slots` (with `meeting_id`; holder: the member's full name, `Guest` for a guest), `people` (members with an email and the emails on, with their token), `log` (those meetings' send log, with `meeting_id` and `updated_at`) | the secret |
| weekly_job_claim(p_secret, p_meeting_id, p_message, p_person_ids) | uuid[] of the people claimed now: new rows, `failed` rows and rows left `sending` for over 15 minutes (attempts + 1); only recipients | `PT400` `invalid_input`, `PT404` `meeting_not_found` (draft, `t360` or started) |
| weekly_job_mark(p_secret, p_meeting_id, p_message, p_person_id, p_ok, p_code) | a `sending` row becomes `sent` or `failed` with the code | `PT400` `invalid_input` |
| weekly_job_record_run(p_secret, p_outcome, p_meeting_number, p_message, p_sent, p_failed, p_codes) | one run row | `PT400` `invalid_input` |
| weekly_emails_stop(p_token) | anon and authenticated: true and the emails off for a known token, false otherwise | |
| member_weekly_emails(), member_set_weekly_emails(p_on) | authenticated: the caller's own switch (null when the login is not linked) | `42501` signed out, `PT404` `no_linked_person`, `PT400` `invalid_input` (null) |
| admin_weekly_test_slot() | admins: true (and counted in `private.form_rate_limits`, form `weekly_test`, keyed by the admin's user id) when they sent fewer than 5 test emails in 10 minutes, else false | `42501` not an admin |

The `weekly_job_*` doors are for anon only (not authenticated). The site's switch is `site_settings` `weekly.emails_on` (not public); admins change it like any setting.

## Visitor stats

Migration `20261218090000_visitor_stats.sql`, tests `supabase/tests/22_visitor_stats_test.sql`. Counts visits to the public site for `/admin/visitors`. No cookies and no outside service.

- The browser sends one beacon per page it really opens (`src/components/site/VisitBeacon.tsx`), never for `/admin` or `/emails` (a stop link holds the member's token), Do Not Track, Global Privacy Control or a prerendered page. `POST /api/visit` (`src/app/api/visit/route.ts`, `src/lib/visits/record.ts`) also drops bots, prefetches and requests whose `Sec-Fetch-Site` is present and not `same-origin`, keeps only the path (no query string), the referrer's host (our own host counts as none), utm source, medium and campaign (lower case, at most 100 characters), the device from the screen width (phone below 768px, tablet below 1024px) and, on Vercel only, `x-vercel-ip-country`. It always answers 204.
- `visitor_code` is 32 hex characters: an HMAC of the IP and user agent under a key made from `IP_HASH_SALT` and the India date, so it changes every day. Unique visitors are counted per day and cannot be linked across days. The IP and user agent are never stored.
- `source`: utm_source wins (whatsapp or wa, google, linkedin, instagram or ig, facebook or fb, else other), then the referrer host, then `direct` for a landing page with neither; null for a click inside the site. WhatsApp usually sends no referrer, so WhatsApp links need `utm_source=whatsapp` to be counted as WhatsApp.
- `record_site_visit(gate, kind, visitor_code, path, referrer_host, source, utm_source, utm_medium, utm_campaign, device, country, ip_code)`: anon and authenticated may execute it; it needs the forms' gate secret, so only the server calls it. `PT400` `invalid_input` (detail = the field) for a bad value; `PT429` `rate_limited` after 120 page views in an hour per visitor code, or 600 in an hour per IP code (conversions are not limited). `ip_code` is a second daily HMAC, of the IP alone, so one IP cannot get round the first limit by changing its user agent; it is required for a page view and kept only in `private.form_rate_limits` (form `site_visit`, cleared after a day), never in `site_visits`. Saved guest registrations, contact messages and RSVPs log a conversion with the same code from the form's Server Action; a failure there is logged and never fails the form.
- `admin_visitor_stats(p_from date, p_to date)`: runs with the caller's rights (RLS applies) and refuses non-admins with `42501`. India dates, both included, at most 370 days (`PT400` otherwise). Returns jsonb: `views`, `uniques` (sum of daily uniques), `conversions` by kind, `daily` (every date, zeros included) and the top 10 `pages`, `sources`, `campaigns`, `devices` and `countries`, each with `views` and `uniques`.

## Storage

Buckets: `public-media` (anyone with the URL can fetch a file) and `private-media` (admins only). Only admins upload, move, delete or list files; every upload, move and delete in either bucket adds an `audit_log` row (`table_name` = `storage.objects`, `row_id` = `<bucket>/<file>`).

Paths in the tables are written as `<bucket>/<file>`, for example `public-media/photos/150-stage.jpg`. A path must not start with `/`, contain `..`, a backslash or an empty part (`//`).

A file may go into `public-media` only while a row points at exactly that path: a person with `consent_profile` and `consent_photo` on, a photo with `consent_confirmed` on, or a published newsletter (`pdf_path` or `cover_path`). Anything else goes to `private-media`. A draft newsletter cannot point at `public-media` at all (`newsletters_public_needs_published`, migration `20261202090700_newsletter_files.sql`, a club decision: draft PDFs stay private).

Order for the admin app:

1. To publish: first save the row with consent on and the path `public-media/<file>`, then upload the file to that name (or move it there from `private-media`).
2. To withdraw: first move the file to `private-media` (or delete it), then remove consent, change the path or delete the row.

While the file is still in `public-media`, step 2 is refused with `PT409` `move_or_delete_public_file_first`. Show: "Move or delete the public file first." Edits that keep the path and consent (caption, bio, published) always work. For newsletters the same guard also watches `published`: an issue cannot be unpublished, change `pdf_path` or `cover_path`, or be deleted while a public file it points at exists.

The admin app (`src/lib/admin/media-flows.ts`) always uploads to `private-media` first, with a signed upload URL made with the admin's session (the insert policy is checked then; the URL works for 2 hours). Making a photo or issue public then moves the file with the admin's session (the update policy is checked). A photo is set to not published before its file moves back, so no page lists a file in the middle of a move. Files are named `photos/<meeting>/<random>.webp|jpg` and `newsletters/<issue>/<random>[-cover].pdf|webp|jpg`; a new upload never reuses a name.

Limits (migration `20261202090800_storage_limits.sql`): both buckets accept only `image/jpeg`, `image/webp` and `application/pdf` files of at most 10 MB (`allowed_mime_types`, `file_size_limit`), so a signed upload URL, which can be used again until it expires, cannot store anything else. The app also refuses a stored file whose type does not fit its use, or a picture that still has Exif (GPS) details, and deletes it. Withdrawal always wins: if moving a file back to `private-media` fails because that name is taken there, the public copy is deleted, the private copy is kept and the row is still changed. A later save also finishes a publish that stopped half way (a public row whose file is still in `private-media`).

## Access in one paragraph

Visitors (role `anon`) have no rights on any table. Everything they see or send goes through "doors": functions in schema `public` that run with the owner's rights, have an empty `search_path`, and are granted one by one. A logged-in user is an admin only if their id is in `admin_users`; every table policy checks `public.is_admin()`. A logged-in user who is not an admin sees nothing. The last admin cannot be removed, and removing an admin is refused unless the transaction is READ COMMITTED (the default; error `admin_removal_needs_read_committed`). `added_by` is always the admin who adds the row. Every insert, update and delete on the managed tables adds an `audit_log` row (actor is null for doors and maintenance jobs). New tables and functions in `public` start with no API rights, so they must be granted on purpose.

## Guest invites and guest emails

Migration `20261220090000_guest_invites.sql`, tests `supabase/tests/24_guest_invites_test.sql`; app code in `src/lib/guests/`, run by the weekly cron route after the weekly emails. Setup: `ops/guest-emails.md`.

- `guest_registrations.stage`: `registered` (default), `came`, `came_again`, `joined`; `came_on`, `came_again_on`, `joined_on` (India dates) must be set for their stage. Admins change them directly (RLS `admin_all`, audited by the table's trigger).
- `invited_by`: set only by `submit_guest_registration` from a known invite code; a wrong or malformed code is ignored. Set to null when the person is deleted.
- `email_opt_in_at`: the "Email me about future meetings" box, saved only with an email. `emails_stopped_at`: set by the stop link for every registration with the same email (trimmed, lower case); a new registration with a stopped email starts stopped.
- `guest_email_log`: `registration_id` (deleted with the registration), `message` (`welcome`, `reminder`, `thank_you`, `come_again`), `status`, `error_code`, `attempts`, `updated_at`; claimed, sent and retried exactly like `weekly_email_log`.

| Function | What it does | Refusals |
|---|---|---|
| submit_guest_registration(..., p_invite_code, p_email_opt_in) | the guest form door, with two new optional arguments (default null and false) | as before |
| guest_job_state(p_secret) | jsonb: `enabled` (`guest.emails_on`), `registrations` (with an email, not stopped, visit or Came date at most 10 days ago, with `opted_in` and the stop token), `log` | the secret (`weekly_job`) |
| guest_job_claim(p_secret, p_registration_id, p_message) | true when claimed now (new, `failed`, or `sending` over 15 minutes); only while the guest may still get that message | `PT400` `invalid_input` |
| guest_job_mark(p_secret, p_registration_id, p_message, p_ok, p_code) | a `sending` row becomes `sent` or `failed` | `PT400` `invalid_input` |
| guest_job_record_run(p_secret, p_outcome, p_sent, p_failed, p_codes) | one run row | `PT400` `invalid_input` |
| guest_emails_stop(p_token) | anon and authenticated: true and every guest email to that address off for a known token, false otherwise; audited with no actor | |
| member_invite_code() | authenticated: the caller's own invite code (null when the login is not linked) | |

The `guest_job_*` doors are for anon only, like the `weekly_job_*` doors.

## Doors

| Door | Who may call | Returns |
|---|---|---|
| public_settings() | anon, authenticated | public settings |
| public_people() | anon, authenticated | public people, masked |
| public_excom() | anon, authenticated | officer terms of public people, all terms, newest first, with each officer's `note` |
| public_meetings() | anon, authenticated | published meetings (no agenda), with `poster_path` and `poster_alt_text` |
| public_meeting(p_number) | anon, authenticated | one published meeting with agenda, recap, `poster_path`, `poster_alt_text` and `chief_guests` (jsonb, as in `public_celebration()`) |
| public_awards() | anon, authenticated | published awards of public people |
| public_photos(p_meeting_number) | anon, authenticated | public photos with their `kind`, all or for one meeting (null = all) |
| public_milestones() | anon, authenticated | published milestones |
| public_testimonials() | anon, authenticated | consented, published quotes of public people |
| public_newsletters() | anon, authenticated | published issues |
| public_faqs() | anon, authenticated | published FAQs |
| public_guestbook(p_limit, p_offset) | anon, authenticated | approved wishes, newest first, limit 1 to 100 |
| public_celebration() | anon, authenticated | jsonb: next (or latest) published milestone meeting, agenda, public chief guests with their `message` |
| public_meeting_roles(p_number) | anon, authenticated | the T360 roles of one published `t360` meeting, names masked by consent; see "Role board" |
| public_meeting_slots(p_number) | anon, authenticated | the website roles of one published `site` meeting, names masked by consent, guests as `Guest`; see "Role booking on the website" |
| public_meeting_agenda(p_number) | anon, authenticated | the agenda inputs of one published `site` meeting, names masked as in `public_meeting_slots`; see "Meeting agenda" |
| member_book_role, member_withdraw_role, member_update_role_details, member_my_roles | authenticated (a linked member) | see "Role booking on the website" |
| submit_guest_registration, submit_rsvp, submit_guestbook_entry, submit_contact_message | the Next.js server only (needs the gate secret) | new row id |
| t360_apply_snapshot(p_secret, p_snapshot) | anon only (the T360 sync; needs the sync secret); not authenticated | jsonb `{"ok":...}`; see "Role board" |
| mark_alert_status(gate, form, id, 'sent' or 'failed') | the Next.js server only | true if the row exists |
| admin_add_by_email(p_email) | admins (authenticated; refuses others with 42501) | nothing; see "Admin functions" |
| admin_list_admins() | admins (authenticated; refuses others with 42501) | user_id, email, added_at, added_by_email |
| record_site_visit(gate, kind, ...) | the Next.js server only (needs the gate secret) | true; see "Visitor stats" |
| admin_visitor_stats(p_from, p_to) | admins (authenticated; caller's rights, refuses others with 42501) | jsonb sums; see "Visitor stats" |
| weekly_job_state, weekly_job_claim, weekly_job_mark, weekly_job_record_run | anon only (the weekly email job; needs its secret) | see "Weekly emails" |
| weekly_emails_stop(p_token) | anon, authenticated | true when the token is known; see "Weekly emails" |
| guest_job_state, guest_job_claim, guest_job_mark, guest_job_record_run | anon only (the guest email job; needs the weekly job secret) | see "Guest invites and guest emails" |
| guest_emails_stop(p_token) | anon, authenticated | true when the token is known; see "Guest invites and guest emails" |
| member_invite_code() | authenticated (a linked member) | the member's own invite code |
| member_weekly_emails, member_set_weekly_emails | authenticated (a linked member) | see "Weekly emails" |
| admin_weekly_test_slot() | authenticated (checks `is_admin()`) | the test-send limit; see "Weekly emails" |

`is_admin()` is callable by logged-in users only, like the two admin functions. Everything else (helpers, triggers, retention) lives in schema `private`, which the API cannot reach. The first migration revokes the API roles' default rights and turns RLS on for each table as it is created, so nothing is reachable before the access rules exist.

Write doors check, in order: gate secret, inputs, rate limit, then save. Errors the server can map:

- `PT403` `gate_not_configured` or `gate_rejected`: server setup problem.
- `PT400` `invalid_input`, field name in `detail`: bad form input. Limits: names 100, phone 20 (digits, spaces, `+ ( ) -`), email 254, guestbook message 300, other messages 1000, party size 1 to 10, consent must be true (registration, RSVP, contact). Contact needs a phone or an email (`detail` = `phone_or_email`). Guest visit date must be today up to 366 days ahead, by India date (`detail` = `visit_date`). RSVP for an unknown or draft meeting: `detail` = `meeting_number`.
- `PT400` `rsvp_closed`: the meeting has started. Show "RSVPs for this meeting are closed". RSVPs close at `starts_at`, not at the end.
- `PT429` `rate_limited`: show "Please try again in a few minutes". More than 5 per ip_hash per form in 10 minutes (30 for the guestbook).

The `ip_hash` is only as good as the IP the server reads. The server trusts only a header the host sets: on Vercel `x-vercel-forwarded-for` (then `x-real-ip`), elsewhere the header named in `TRUSTED_IP_HEADER`; never `x-forwarded-for`. This is trusted on Vercel only while the Cloudflare DNS record stays DNS only, not proxied. With no trusted IP the server does not call a write door at all (see README, "Visitor IP and the rate limit").

## Admin functions

Admins cannot read `auth.users` through the API, so two functions in `public` read it with the owner's rights
(SECURITY DEFINER, empty `search_path`, no rights for anon, execute for authenticated). Each one first checks
`public.is_admin()` and raises `42501` for anyone else.

- `admin_add_by_email(p_email)`: finds the login whose email matches (any case, spaces trimmed) and whose email is
  confirmed (`email_confirmed_at` set), and adds it to `admin_users` with `added_by` = the caller (the audit trigger
  writes the row). Already an admin: nothing happens. No such confirmed login: `PT404` `no_confirmed_user`, the same
  for an unknown and an unconfirmed email, with no detail. Show: "That email has no confirmed account yet. Ask them to
  accept the invite first." It returns nothing, so it never reveals a user id.
- `admin_list_admins()`: every admin with their email, when they were added (`added_at`) and the email of the admin
  who added them, oldest first. The Team screen shows these emails.

## Consent masking

A person appears in any read door only when `consent_profile` is on. Their photo path is returned only when `consent_photo` is on, phone only when `consent_phone` is on, email only when `consent_email` is on; otherwise the field is null. A photo needs `consent_confirmed` and `published`, whatever its kind. A meeting's `poster_path` and `poster_alt_text` (in `public_meetings()` and `public_meeting()`) are null unless its poster photo (`kind` = `poster`) has `consent_confirmed`, is published and its file is in `public-media`. A testimonial needs its own `consent`, `published` and a public person. Awards and chief guests show only public people; a chief guest's `message` and an officer's `note` show only with their public person. The guestbook returns only `approved` entries and never has phone or email. Settings appear only when `is_public` is on. Unpublished meetings, milestones, newsletters and FAQs never appear. A meeting role's `display_name` (in `public_meeting_roles()`) is the person's name only for a booked role linked to a public person; a T360 name (`people.t360_name`, `meeting_roles.t360_name`) is never returned. A website role's `display_name` (in `public_meeting_slots()` and `public_meeting_agenda()`) follows the same rule, and a guest's name is never returned.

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

After that, admins add other admins by email on the Team screen (`admin_add_by_email`) and remove them there.

## Retention

`private.run_retention()` runs daily at 03:00 India time (21:30 UTC) with pg_cron and deletes:

| What | When |
|---|---|
| guest_registrations (with their guest_email_log rows and stop tokens), contact_messages | 12 months after created |
| rsvps | 3 months after their meeting |
| guestbook_entries with status `rejected` | 3 months after `reviewed_at` (or `created_at` if empty); approved and pending are kept |
| audit_log | 24 months after `at` |
| private.form_rate_limits | 1 day |
| meeting_roles.t360_name | set to null 3 months after the meeting's date (India date); the role and its linked person stay |
| t360_sync_runs | 90 days after `ran_at` |
| site_visits | 13 months after `occurred_at` |
| weekly_email_log | 3 months after its meeting ends (or starts, with no end) |
| weekly_email_runs | 90 days after `ran_at` |
| guest_email_runs | 90 days after `ran_at` |

The retention migration fails with `pg_cron_unavailable` if pg_cron cannot be enabled, so the job is never skipped quietly. Enable pg_cron (Database, Extensions) and apply it again. Only the local test runner sets `ptc.allow_missing_cron = 'on'` to skip the schedule; never set it on a real project.

## Running the tests locally

Needs `psql` and any Postgres 15 or newer where you are a superuser (no Supabase needed):

```sh
PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres supabase/tests/run.sh
```

Optional: `PGPASSWORD`, `PGDATABASE` (default `postgres`), `PTC_TEST_DB_PREFIX` (default `ptc_test`), `PTC_TEST_KEEP=1` to keep the test databases. The runner builds two fresh databases with `shim.sql` (a small Supabase look-alike) and all migrations, applied as a non-superuser role, then runs each `*_test.sql` in its own copy with `fixtures.sql` (invented people, fake numbers). The shim's `auth.users` has only `id`, `email` and `email_confirmed_at`. It also checks a database with only the first migration (`first_migration_only.sql`), and the retention schedule with and without a pg_cron stand-in (`cron_stub.sql`). It prints one `ok` or `not ok` line per check and exits non-zero on any failure. Never apply `shim.sql` to a real Supabase project.

## Phase 2: how it fits

- Member login (slice 1 done, migration `20261214090000_member_profile.sql`): `people.auth_user_id` links a person to their Supabase Auth login. Members get no table rights and no new policies; two SECURITY DEFINER functions, executable by `authenticated` only, pick the row by `auth_user_id = auth.uid()`:
  - `member_my_profile()`: the caller's own `id`, `full_name`, `bio`, `phone`, `email`, the four consent flags and `has_photo` (never the photo path, kind or login id). No rows when the login is not linked.
  - `member_update_profile(p_bio, p_consent_profile, p_consent_photo, p_consent_phone, p_consent_email)`: sets only those five columns on the caller's own row. Bio trimmed, blank means none, at most 2000 characters (`PT400` `bio_too_long`); a null switch is `PT400` `invalid_input`; no linked row is `PT404` `no_linked_person`. The audit trigger records the member as actor. `guard_public_file` applies as for an admin: turning photo or profile consent off while the photo file is in `public-media` is `PT409` (and the `people_public_photo_needs_consent` check still holds), so ExCom moves the file first. Tests: `supabase/tests/18_member_profile_test.sql`.
- Speeches: a new table `speeches(id, meeting_id references meetings, person_id references people, title, project, ...)` with the same admin policy and audit trigger, plus a read door that applies the person masking.
- Posts: a new table `posts(id, title, body, published, published_at, author_person_id references people)` with the admin policy, audit trigger and a `public_posts()` door.
- DCP goals: a new table `dcp_goals(id, term_label, goal_number, achieved_on, note)` keyed by the same `term_label` format as `officer_terms`.

For each new table: enable RLS, grant to `authenticated` with the `admin_all` policy, add the `audit_row_change` trigger, add fixtures, and the access matrix test will check it automatically.
