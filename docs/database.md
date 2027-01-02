# Database

Supabase Postgres. Migrations live in `supabase/migrations` (forward only, applied in file order). Tests live in `supabase/tests`. Times are stored as `timestamptz` (UTC) and shown in Asia/Kolkata by the app.

## Tables

| Table | Holds | Who can reach it |
|---|---|---|
| site_settings | key, value (jsonb), is_public | admins; public rows via `public_settings()` |
| people | members, alumni, guests of honour, with four consent flags (all off by default), an optional `t360_name` (admin only) and `weekly_emails` (on by default) | admins; masked via read doors |
| admin_users | who is an admin (`user_id` = Supabase Auth user), and the authenticator app recorded for them (`second_step_*`, see "Two-step sign-in for admins") | admins; they may insert `user_id` and `added_by` only |
| officer_terms | ExCom roles per term, e.g. `2026-27`, with an optional `note` (up to 400 characters) | admins; `public_excom()` |
| meetings | number, title, theme, times, draft/published, kind, agenda, recap, `role_booking` (`t360` or `site`), `agenda_plan` (admin changes to the agenda, null = template) | admins; read doors |
| meeting_guests | chief guests and leaders of a meeting, with an optional `message` (up to 1000 characters) | admins; `public_celebration()`, `public_meeting()` |
| awards | meeting, contest and Pathways awards | admins; `public_awards()` |
| photos | storage path, caption, alt text, consent_confirmed, published, kind (poster, group, winner or moment; default moment) | admins; `public_photos()`, the poster via `public_meetings()` and `public_meeting()` |
| milestones | club history timeline | admins; `public_milestones()` |
| testimonials | quotes with consent | admins; `public_testimonials()` |
| newsletters | issues with PDF and cover | admins; `public_newsletters()` |
| faqs | questions and answers | admins; `public_faqs()` |
| club_resources | links for members: category, title, https link, note, order, shown or draft (`20261226100000_club_resources.sql`) | admins; linked members read the shown ones with `member_club_resources()`; never public |
| table_topics_questions | the club's saved Table Topics questions: question, India date, who added it (`20261226140000_table_topics_questions.sql`) | admins; linked members read, add and remove their own (admins any) with `member_table_topics_questions()`, `member_add_table_topics_question()`, `member_remove_table_topics_question()`; never public, never who added it |
| guestbook_entries | wishes; pending, approved or rejected | admins; approved via `public_guestbook()` |
| guest_registrations | guest visit sign-ups, with `invited_by` (person, from an invite link), `email_opt_in_at`, `stage` and its dates, `emails_stopped_at` | admins only; written by a door; stage changed by admins (audited) |
| invite_codes | one invite code per person (16 hex characters), made by a trigger | admins read only; a member reads their own with `member_invite_code()`; no audit trigger |
| guest_email_log | one row per (registration, message) of the guest emails: status, error code, attempts; unique | admins read only; only the `guest_job_*` doors write; no audit trigger |
| guest_email_runs | one row per run of the guest email job: time, outcome, counts, up to 10 error codes; never names or emails | admins read only; only `guest_job_record_run` writes; no audit trigger |
| rsvps | RSVPs for a meeting | admins only; written by a door |
| contact_messages | contact form messages | admins only; written by a door |
| t360_meetings | T360 meetings copied by the sync: T360 id, India date, T360 number, start and end time, agenda link | admins; `public_meeting_roles()`; written by `t360_apply_snapshot` |
| meeting_roles | roles of each T360 meeting: T360 role id, name, classification, open or booked, raw T360 name, linked person, and speech details from the history import | admins; `public_meeting_roles()` (masked); written by `t360_apply_snapshot` |
| meeting_role_slots | roles of a meeting booked on the website: name, the member or guest who has it, and the speech, Grammarian or Toastmaster details | admins; members through the `member_*` functions; `public_meeting_slots()` (masked) |
| t360_sync_runs | one row per sync call: time, outcome (`ok`, `refused`, `unauthorized`), counts, error code; never names | admins read only; only `t360_apply_snapshot` writes; no audit trigger |
| weekly_email_log | one row per (meeting, message, person) of the weekly emails: status `sending`, `sent` or `failed`, short error code, attempts; unique, so an email goes at most once | admins read only; only the `weekly_job_*` doors write; no audit trigger |
| weekly_email_runs | one row per run of the weekly email job: time, outcome, meeting number, message, counts, up to 10 error codes; never names or emails | admins read only; only `weekly_job_record_run` writes; no audit trigger |
| site_visits | one row per public page view or saved form (`kind` `view`, `guest_registration`, `contact`, `rsvp`): time, daily visitor code, path, referrer host, source group, utm values, device, country; never an IP address or user agent | admins read only; only `record_site_visit` writes; no audit trigger |
| meeting_rooms | one room per meeting (made by a trigger): 16-hex `code` for `/m/<code>`, `voting_status` (`not_open`, `open`, `closed`) and its times | admins read only; doors write; changes audited (not the insert) |
| vote_candidates | vote candidates per meeting and category: `name`, optional `person_id` | admins (`admin_all`, audited); the TMOD through the `member_*` room doors |
| vote_winners | one saved winner per meeting and category: `candidate_name`, optional `person_id` | admins (`admin_all`, audited); the TMOD through `member_save_winner` |
| feedback_slips | slips to a speaker who is a person: `went_well`, `try_next`, optional `writer_name`; no writer identity | admins read and delete (delete audited); the speaker through `member_my_feedback_slips()`; written by doors |
| meeting_ratings | stars 1 to 5, `enjoyed`, `improve`, `come_again`, optional `name`, `is_member`; no writer identity | admins read and delete (delete audited); written by doors |
| private.vote_ballots, private.votes | one ballot per meeting per member (`person_id`) or guest (sha256 of the ballot token); one vote per ballot and category | nobody through the API, admins included; results only as counts |
| private.meeting_rating_authors | which member (`p:<person>`) or ballot token (`t:<hash>`) wrote which rating, only to keep one each | nobody through the API |
| meeting_attendance | one row per meeting and member who was there: `checked_in_at`, `how` (`self`: tapped "I'm here"; `host`: marked present by the TMOD or an admin) | admins read only; written by the check-in and attendance doors; every change audited; kept with the meeting |
| meeting_guest_checkins | one row per meeting and guest registration checked in; no phone, email or IP of its own | admins read only; written by `room_guest_check_in`; audited; goes with its registration (12 months) |
| timer_entries | the Timer's rows: `name`, `kind`, green, yellow and red limits and the time taken (seconds), optional `person_id`, `source_key` (the role it came from), `added_by_timer` | admins read only; written by the timer doors; audited; deleted 24 months after the meeting |
| ah_counter_entries | the Ah-Counter's rows: `name`, optional `person_id`, counts for ah, um, er, so, and, like, you know, repeat and other, `source_key`, `added_by_counter` | admins read only; written by the ah-counter doors; audited; deleted 24 months after the meeting |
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
| vote.members_only | switch: only signed-in members may vote in the meeting room (JSON `true`); missing or anything else means everyone in the room votes. `public_meeting_room` returns it as `members_only` | always off |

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
- `meeting_roles`: `t360_role_id` (unique), `t360_meeting_id` (deleted with its meeting), `role_name` (1 to 80 characters), `classification` (up to 80), `status` (`open` or `booked`), `t360_name` (up to 100; always null when open), `person_id` (set null if the person is deleted). `speech_title`, `pathways_path`, `project` (1 to 150 characters) and `pathways_level` (1 to 5) are filled by the one-time T360 history import only (`20261226100000_t360_speech_details.sql`); the sync never writes them. No control characters in any text, and none of the format characters above.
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
| special_days_job_claim, special_days_job_mark | anon only (the birthday alert; needs the weekly job secret) | see "Birthdays and anniversaries" |
| flyer_job_claim, flyer_job_mark | anon only (the Thursday flyer email; needs the weekly job secret) | see "Meeting flyer" |
| member_special_days, member_set_special_days | authenticated (a linked member) | see "Birthdays and anniversaries" |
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

Visitors (role `anon`) have no rights on any table. Everything they see or send goes through "doors": functions in schema `public` that run with the owner's rights, have an empty `search_path`, and are granted one by one. A logged-in user is an admin only if their id is in `admin_users` and their session meets the two-step rule (see "Two-step sign-in for admins"); every table policy checks `public.is_admin()`. A logged-in user who is not an admin sees nothing. The last admin cannot be removed, and removing an admin is refused unless the transaction is READ COMMITTED (the default; error `admin_removal_needs_read_committed`). `added_by` is always the admin who adds the row. Every insert, update and delete on the managed tables adds an `audit_log` row (actor is null for doors and maintenance jobs). New tables and functions in `public` start with no API rights, so they must be granted on purpose.

## Guest invites and guest emails

Migration `20261220090000_guest_invites.sql`, tests `supabase/tests/24_guest_invites_test.sql`; app code in `src/lib/guests/`, run by the weekly cron route after the weekly emails. Setup: `ops/guest-emails.md`.

- `guest_registrations.stage`: `registered` (default), `came`, `came_again`, `joined`; `came_on`, `came_again_on`, `joined_on` (India dates) must be set for their stage. Admins change them directly (RLS `admin_all`, audited by the table's trigger).
- `invited_by`: set only by `submit_guest_registration` from a known invite code; a wrong or malformed code is ignored. Set to null when the person is deleted.
- `email_opt_in_at`: the "Email me about future meetings" box, saved only with an email. `emails_stopped_at`: set by the stop link for every registration with the same email (trimmed, lower case); a new registration with a stopped email starts stopped.
- `guest_email_log`: `registration_id` (deleted with the registration), `message` (`welcome`, `reminder`, `thank_you`, `come_again`), `status`, `error_code`, `attempts`, `updated_at`; claimed, sent and retried exactly like `weekly_email_log`.

| Function | What it does | Refusals |
|---|---|---|
| submit_guest_registration(..., p_invite_code, p_email_opt_in) | the guest form door, with two new optional arguments (default null and false) | as before |
| guest_job_state(p_secret) | jsonb: `enabled` (`guest.emails_on`), `registrations` (with an email, not stopped, visit or Came date at most 10 days ago, with `opted_in`, the stop token and `room_code`, see "Meeting feedback and voting"), `log` | the secret (`weekly_job`) |
| guest_job_claim(p_secret, p_registration_id, p_message) | true when claimed now (new, `failed`, or `sending` over 15 minutes); only while the guest may still get that message | `PT400` `invalid_input` |
| guest_job_mark(p_secret, p_registration_id, p_message, p_ok, p_code) | a `sending` row becomes `sent` or `failed` | `PT400` `invalid_input` |
| guest_job_record_run(p_secret, p_outcome, p_sent, p_failed, p_codes) | one run row | `PT400` `invalid_input` |
| guest_emails_stop(p_token) | anon and authenticated: true and every guest email to that address off for a known token, false otherwise; audited with no actor | |
| member_invite_code() | authenticated: the caller's own invite code (null when the login is not linked) | |

The `guest_job_*` doors are for anon only, like the `weekly_job_*` doors.

## Birthdays and anniversaries

Migration `20261225090000_special_days.sql`, tests `supabase/tests/29_special_days_test.sql`; app code in `src/lib/special-days/`, cron route `src/app/api/cron/special-days/route.ts` (daily 01:30 and 05:30 UTC, about 7 and 11 AM India time).

- `member_special_days`: one row per person, birthday and wedding anniversary as day and month (no year). Admins read and write (RLS, audited). A member reads and changes only their own through `member_special_days()` and `member_set_special_days(...)` (`PT404` `no_linked_person`, `PT400` `invalid_input`). Clearing both dates deletes the row. No public read door returns it.
- `site_settings` `special_days.alert_email` (string, not public): where the alert goes. Blank or missing means off.
- `private.special_day_alerts`: one row per India date, so the alert goes at most once; no names; 90 days.
- `special_days_job_claim(secret)` answers `off`, `nothing_today`, `already_sent` or `send` (with the address, today's people and the next 7 days). `special_days_job_mark` records the result; a failed alert can be claimed again that day. Members only; 29 February falls on 28 February in other years.

## Meeting flyer

Migration `20270101090000_flyer_email.sql`, tests `supabase/tests/35_flyer_email_test.sql`; app code in `src/lib/flyer/`, admin page `/admin/meetings/<id>/flyer`, cron route `src/app/api/cron/flyer/route.ts` (Thursdays 04:30 and 08:30 UTC, about 10 AM and 2 PM India time).

- The flyer is made only from the public read doors, so a name shows only with that person's consent.
- `site_settings` `flyer.alert_email` (string, not public): where the Thursday email goes. Blank or missing means off.
- `private.flyer_emails`: one row per meeting, so its flyer is emailed at most once; no names.
- `flyer_job_claim(secret)` answers `off`, `no_meeting`, `already_sent` or `send` (with the address, `meeting_id` and `number` of the next published meeting within 7 days). `flyer_job_mark` records the result; a failed email can be claimed again.

## Meeting feedback and voting

Migration `20261221090000_feedback_voting.sql`, tests `supabase/tests/25_feedback_voting_test.sql`. One room code per meeting. The Toastmaster of the Day (TMOD) or an admin shows a QR code that opens `/m/<code>`: Vote, Feedback slips, Rate the meeting.

- Room: `meeting_rooms.code` is 16 lower-case hex characters (64 random bits, like invite codes), made by a trigger for every new meeting (and for every meeting when the migration ran). A code works only for a published meeting, from its India date (`starts_at` in Asia/Kolkata) to 7 days after; after that, a draft, an unknown or a malformed code all look the same (null or `room_not_found`). Before the India date the room shows with `window_open` false.
- Voting status: `not_open` -> `open` -> `closed`, never back (opening a closed vote: `PT409` `voting_closed`). Opening needs the India date to have come, less than 4 hours since `starts_at`, and at least one candidate; it stores `meeting_rooms.voting_close_at` = `starts_at` + 4 hours as it is then (a check keeps it set while open). From that stored time an open vote counts as `closed` everywhere (`voting_status` in every door is this effective status), so a later change to the start time cannot open it again.
- Categories (fixed): `best_speaker`, `best_evaluator`, `best_table_topics`, `best_role_player` and, since `20261226150000_best_tag_role_player.sql` (tests `34_best_tag_role_player_test.sql`), `best_tag_role_player`. Candidates change only while the vote has never opened (`not_open`); admins writing the table are not bound by this (deleting a candidate deletes its votes).
- Filling from roles (`member_fill_candidates`): the booked website slots of a `site` meeting, or for a `t360` meeting the booked T360 roles of the only T360 meeting on its India date (when no other published meeting has that date, as `public_meeting_roles`). Prepared Speaker, Ice Breaker, Educational and Keynote slots are `best_speaker`; `Evaluator`/`Speech Evaluator` (with a number) `best_evaluator` (not the General Evaluator); Table Topics Speaker `best_table_topics`; every other booked role (TMOD, General Evaluator, Table Topics Master, ...) `best_role_player`, except the TAG roles (Timer, Ah-Counter, Grammarian), which are `best_tag_role_player`. Name: the person's `full_name`, else the slot's guest name or the T360 name. A person or a name (case and extra spaces ignored) already in the category is skipped, so it can run again.
- Host: an admin (`is_admin()`), or the signed-in member whose person holds the meeting's Toastmaster of the Day role: its website slot for a `site` meeting, the linked booked T360 role of the same India date for a `t360` meeting (`private.person_is_tmod`).
- Ballots: a member votes as their person (one ballot per meeting whatever the device); a guest by a ballot token the server keeps in an httpOnly cookie (32 to 128 of `A-Z a-z 0-9 _ -`; only its sha256 is stored). One vote per ballot and category; voting again replaces the choice while open. The candidate must be of that meeting and category. Ballots and votes are in schema `private`: no API role, admins included, can read them, and no door returns who voted for whom.
- Feedback slips go to the meeting's speakers taken from its roles, not from the ballot (`private.slip_targets`): the website slots of a `site` meeting, or the booked T360 roles of the same India date for a `t360` meeting, whose role is Prepared Speaker, Ice Breaker, Educational or Keynote (`private.slot_kind` = `speech`) and whose person is a member with a login (`auth_user_id` set); one per person. The browser gets and sends back an opaque `target_id` (the slot id or the T360 role row id), never a person id; the door resolves it and the slip keeps `speaker_person_id`. Available once the India date has come, with or without candidates. A slip stores no writer identity, and writing one adds no audit row (its actor would name the member); an admin's delete is audited. The same applies to ratings: one per member or per ballot token, the key kept in `private.meeting_rating_authors`.
- Rate limits (`private.form_rate_limits`, per `ip_hash` per hour): 60 new guest ballots (`vote_ballot`; a vote on an existing ballot is not counted), 30 guest slips (`feedback_slip`, and 30 an hour per member, keyed `member:` + sha256 of `ptc.feedback_slip.member.` and the person id, so the table never holds the person id), 30 guest ratings including updates (`meeting_rating`).
- Guest ballot cookie (server side, not the database): the server issues a token only after Turnstile passes: a 16-byte nonce and an HMAC-SHA256 of the nonce and the room code (key derived from `FORMS_GATE_SECRET` with a fixed label), base64url, 65 characters, so it fits the token format. A cookie counts as a known ballot (no Turnstile) only when its HMAC verifies for that room (constant-time compare).
- Guest thank-you email: `guest_job_state` (replaced in this migration) gives each registration `room_code`: the room of the one published meeting on the India date the guest came (`came_on`), null when there is none or more than one. The job adds "Tell us how it went: <site>/m/<code>?tab=rate" while that room takes ratings.

Room doors. Write doors check, in order: gate secret (guest doors), inputs (room, voting state, choice, text), rate limit, save. Text: one-line fields collapse spaces; slips and rating texts keep line breaks (CR LF becomes LF, tabs spaces); all are trimmed, blank is null, and a control character or a hiding format character is refused.

| Function | Who may call | Returns | Errors |
|---|---|---|---|
| public_meeting_room(p_code) | anon, authenticated | jsonb or null: `meeting_number`, `title`, `starts_at`, `india_date`, `window_open`, `window_ends_on`, `voting_status`, `members_only`, `candidates` (`candidate_id`, `category`, `name`; only while open, else `[]`), `slip_targets` (`target_id`, `full_name`; once `window_open`, else `[]`) | none (null) |
| room_cast_vote(p_gate_secret, p_ip_hash, p_room_code, p_ballot_token, p_category, p_candidate_id) | the Next.js server (gate secret) | nothing | `PT403` `gate_not_configured`/`gate_rejected`, `PT400` `invalid_input` (`ip_hash`, `ballot_token`, `category`, `candidate_id`), `PT404` `room_not_found`, `PT409` `voting_not_open`, `PT403` `members_only`, `PT429` `rate_limited` |
| room_my_votes(p_gate_secret, p_room_code, p_ballot_token) | the Next.js server | rows `category`, `candidate_id` of that token's ballot (none for an unknown room) | gate, `PT400` `ballot_token` |
| room_submit_slip(p_gate_secret, p_ip_hash, p_room_code, p_target_id, p_went_well, p_try_next, p_writer_name) | the Next.js server | slip id | gate, `PT404` `room_not_found`, `PT409` `room_not_open`, `PT400` `invalid_input` (`target_id` not one of the meeting's slip targets, `went_well`/`try_next` over 500, `feedback` both blank, `writer_name` over 100), `PT429` |
| room_rate_meeting(p_gate_secret, p_ip_hash, p_room_code, p_ballot_token, p_stars, p_enjoyed, p_improve, p_come_again, p_name) | the Next.js server | rating id (the same id when the token rates again) | gate, `PT404`, `PT409` `room_not_open`, `PT400` (`stars` 1 to 5 required, `enjoyed`/`improve` over 1000, `come_again` not `yes`/`maybe`/`no`, `name` over 100, `ballot_token`), `PT429` |
| member_cast_vote(p_room_code, p_category, p_candidate_id) | authenticated (a linked member) | nothing | `42501` signed out, `PT404` `no_linked_person`, `PT404` `room_not_found`, `PT409` `voting_not_open`, `PT400` (`category`, `candidate_id`) |
| member_my_votes(p_room_code) | authenticated | the caller's `category`, `candidate_id` rows | |
| member_submit_slip(p_room_code, p_target_id, p_went_well, p_try_next, p_writer_name) | authenticated (a linked member) | slip id | as `room_submit_slip` without the gate; `PT429` after 30 an hour |
| member_rate_meeting(p_room_code, p_stars, p_enjoyed, p_improve, p_come_again, p_name) | authenticated (a linked member) | rating id (`is_member` true; again updates it) | as `room_rate_meeting` without the gate and limit |
| member_my_feedback_slips() | authenticated | the caller's slips as speaker: `slip_id`, `meeting_number`, `meeting_title`, `meeting_starts_at`, `went_well`, `try_next`, `writer_name`, `created_at`, newest meeting first | |
| member_meeting_room(p_meeting_number) | the meeting's TMOD or an admin | jsonb: `meeting_id`, `meeting_number`, `title`, `status`, `starts_at`, `india_date`, `window_ends_on`, `room_code`, `voting_status`, `voting_opened_at`, `voting_closed_at`, `auto_close_at` (the stored close time once opened, else `starts_at` + 4 hours), `candidates` (with `person_id`), `winners` (`category`, `candidate_name`, `person_id`) | `42501`, `PT404` `meeting_not_found`, `PT403` `not_room_host` |
| member_my_rooms() | authenticated | `meeting_id`, `meeting_number`, `title`, `starts_at`, `voting_status` of published meetings from 7 days ago to 7 days ahead (India dates) the caller hosts (all for an admin) | |
| member_fill_candidates(p_meeting_number) | TMOD or admin | how many candidates were added | host errors, `PT409` `voting_started` |
| member_add_candidate(p_meeting_number, p_category, p_name, p_person_id default null) | TMOD or admin | candidate id | host errors, `PT400` (`category`, `name` 1 to 100, `person_id` unknown), `PT409` `voting_started`, `PT409` `duplicate_candidate` |
| member_rename_candidate(p_candidate_id, p_name), member_remove_candidate(p_candidate_id) | TMOD or admin | nothing | `42501`, `PT404` `candidate_not_found`, `PT403` `not_room_host`, `PT400` `name`, `PT409` `voting_started`, `PT409` `duplicate_candidate` (rename) |
| member_set_voting(p_meeting_number, p_status) | TMOD or admin | the effective status | host errors, `PT400` `status` (only `open` or `closed`), `PT409` `voting_closed` (open a closed vote), `voting_auto_closed`, `too_early`, `no_candidates` (open), `voting_not_open` (close a vote that is not open) |
| member_vote_results(p_meeting_number) | TMOD or admin | `category`, `candidate_id`, `name`, `person_id`, `votes` (0 included), any time | host errors |
| member_save_winner(p_meeting_number, p_category, p_candidate_id) | TMOD (until 7 days after the India date) or admin | nothing; a null candidate clears the category | host errors, `PT400` (`category`, `candidate_id`), `PT409` `voting_not_closed`, `PT409` `room_closed` (TMOD after the 7 days) |
| admin_meeting_rating_summary() | admins (caller's rights; others `42501`) | per meeting with ratings: `meeting_id`, `meeting_number`, `meeting_title`, `starts_at`, `ratings`, `average_stars` (2 decimals), `member_ratings`, `guest_ratings`, newest first | |

"Host errors" are `42501` signed out, `PT404` `meeting_not_found`, `PT403` `not_room_host`. Admins read `meeting_rooms`, `feedback_slips` and `meeting_ratings`, delete slips and ratings, and write `vote_candidates` and `vote_winners` directly.

## Meeting-day tools

Migration `20261222090000_meeting_day.sql`, tests `supabase/tests/26_meeting_day_test.sql`. The room QR code of a meeting (`/m/<code>`) gets a first tab, **Check in**; the host screen gets the attendance list; the Timer and the Ah-Counter get their own screens (`/members/meeting/<number>/timer` and `/ah-counter`, never indexed, not counted in the visitor stats).

- Check-in is open only on the meeting's India date (`check_in_open` in `public_meeting_room`; otherwise `PT409` `check_in_closed`). A signed-in member checks in with one tap (`member_check_in`); again returns the first time with `already` true.
- Guest check-in (`room_guest_check_in`, server only, gate secret; the app asks Turnstile every time): name and mobile required, email and how they heard optional, consent required (the /visit words), email opt-in optional and off by default. The mobile is matched on its 10 Indian digits in any format (`private.mobile_key`). In order: a registration for that India date at Registered turns Came (`came_on`) and returns `came`; else an earlier registration at Came or Came again turns Came again (`came_again_on`) and returns `came_again`; a Joined guest stays Joined (`came`); else a new registration at Came for that date with the consent time (`new`). The same mobile twice on one meeting returns `already`. On a match the email is never overwritten, and the opt-in is set only when the row already has an email. 30 an hour per IP hash (`guest_check_in`). A new registration gets a stop token like a /visit one.
- Who holds a role comes from the meeting's website slots (`site`) or the booked T360 roles of the only T360 meeting on its India date (`t360`), through `private.meeting_day_kind` (Ice Breaker, Prepared Speaker and Keynote are `speech` kinds for timing, Educational, Evaluator, General Evaluator, Table Topics, TMOD, Timer, Ah Counter, Grammarian). The booking rules' `private.slot_kind` is unchanged. Table Topics speakers on the ballot (`vote_candidates`, `best_table_topics`) are added when not already a Table Topics role.
- Timer rows: every timed role (Ice Breaker, prepared speech, Educational, Table Topics, Evaluator, General Evaluator), shown live from the roles; a row is stored on its first save. Default limits (green, yellow, red): Ice Breaker 4:00, 5:00, 6:00; prepared speech (and Keynote) 5:00, 6:00, 7:00; Educational 15:00, 17:30, 20:00; Table Topics 1:00, 1:30, 2:00; Evaluator 2:00, 2:30, 3:00; General Evaluator 4:00, 5:00, 6:00. Limits 1 second to 60 minutes, green <= yellow <= red; time 0 to 120 minutes. Result: Under below green less 30 seconds, Over above red plus 30 seconds, else Within.
- Ah-Counter rows: everyone with a role plus the Table Topics names; a tap adds or takes off one (never below 0).
- Who: the attendance list and Mark present for the meeting's TMOD or an admin (the TMOD only on the India date); take off (`member_unmark_present`) for admins only. Timer doors for the meeting's Timer, TMOD or an admin; ah-counter doors for its Ah-Counter, TMOD or an admin. Role holders and the TMOD write from the India date to 7 days after (`PT409` `sheet_closed`); admins any time. Only rows added by hand can be removed (`PT409` `not_added_row`).
- Times play no part in voting (Suresh, 21 Dec 2026): `member_vote_results` is unchanged.

| Function | Who may call | Returns | Errors |
|---|---|---|---|
| public_meeting_room(p_code) | anon, authenticated | as before, plus `check_in_open` | none (null) |
| member_check_in(p_room_code) | authenticated (a linked member) | jsonb `checked_in_at`, `already` | `42501`, `PT404` `no_linked_person`, `PT404` `room_not_found`, `PT409` `check_in_closed` |
| member_my_check_in(p_room_code) | authenticated | the caller's check-in time or null | |
| room_guest_check_in(p_gate_secret, p_ip_hash, p_room_code, p_full_name, p_phone, p_email, p_heard_from, p_consent, p_email_opt_in) | the Next.js server (gate secret) | `came`, `came_again`, `new` or `already` | gate, `PT400` `invalid_input` (`ip_hash`, `full_name`, `phone`, `email`, `heard_from`, `consent`), `PT404` `room_not_found`, `PT409` `check_in_closed`, `PT429` |
| member_meeting_attendance(p_meeting_number) | TMOD or admin | jsonb `meeting_number`, `india_date`, `check_in_open`, `counts` (`members`, `guests`), `members_in` (`person_id`, `full_name`, `checked_in_at`, `how`), `members_not_in` (members only), `guests` (`first_name`, `checked_in_at`; admins also `full_name`, `stage`, `registration_id`) | host errors |
| member_mark_present(p_meeting_number, p_person_id) | TMOD (India date) or admin | nothing | host errors, `PT400` `person_id`, `PT409` `check_in_closed` |
| member_unmark_present(p_meeting_number, p_person_id) | admin | nothing | `42501`, `PT403` `admin_only` |
| member_timer_sheet(p_meeting_number) | Timer, TMOD or admin | jsonb `meeting_number`, `title`, `starts_at`, `india_date`, `rows` (`row_key`, `entry_id`, `name`, `kind`, `green_seconds`, `yellow_seconds`, `red_seconds`, `duration_seconds`, `result`, `added`) in running order | `42501`, `PT404` `meeting_not_found`, `PT403` `not_meeting_role` |
| member_timer_save(p_meeting_number, p_row_key, p_green, p_yellow, p_red, p_duration) | Timer, TMOD or admin | entry id | as the sheet, `PT400` (`row_key`, `limits`, `duration`), `PT409` `sheet_closed` |
| member_timer_add(p_meeting_number, p_name, p_kind), member_timer_remove(p_entry_id) | Timer, TMOD or admin | entry id / nothing | as the sheet, `PT400` (`name` 1 to 100, `kind`), `PT404` `entry_not_found`, `PT409` `not_added_row`, `sheet_closed` |
| member_ah_sheet(p_meeting_number) | Ah-Counter, TMOD or admin | jsonb as the timer sheet with `rows` (`row_key`, `entry_id`, `name`, `counts`, `added`) | as the timer sheet |
| member_ah_bump(p_meeting_number, p_row_key, p_word, p_delta) | Ah-Counter, TMOD or admin | the row's counts (each word and `total`) | as the sheet, `PT400` (`row_key`, `word`, `delta` 1 or -1), `PT409` `sheet_closed` |
| member_ah_add(p_meeting_number, p_name), member_ah_remove(p_entry_id) | Ah-Counter, TMOD or admin | entry id / nothing | as the timer add and remove |
| member_my_meeting_stats() | authenticated | jsonb list, newest meeting first: `meeting_number`, `title`, `starts_at`, `timings` (kind, time, limits, result), `fillers` (counts or null) of the caller's own rows | |
| member_my_meeting_tools() | authenticated | `meeting_number`, `starts_at`, `tool` (`timer`, `ah_counter` or, since `20261223090000_grammarian.sql`, `grammarian`) for published meetings from 7 days ago to 7 days ahead where the caller holds that role | |

## Grammarian

Migration `20261223090000_grammarian.sql`, tests `supabase/tests/27_grammarian_test.sql`. The Grammarian's screen (`/members/meeting/<number>/grammarian`, never indexed), linked from **My profile** and the host screen.

- `public.grammarian_words`: one row per meeting: `word` (1 to 50), `meaning` and `example` (each up to 200, optional). Not personal; kept with the meeting. Until the Grammarian saves one, the sheet shows the word on the Grammarian slot's booking (website-booked meetings; `from_booking` true).
- `public.grammarian_entries`: one row per speaker, the same list as the Ah-Counter (everyone with a role, once each, plus the Table Topics names on the ballot), stored on its first save: `word_uses` (0 to 99), `good_use` and `to_improve` (each up to 300, several lines). Rows added by hand (`added_by_grammarian`) are the only ones that can be removed. Deleted 24 months after the meeting (`private.run_retention`).
- Both: RLS on, admins read, only the doors write, every change in `audit_log`.
- Who: the meeting's Grammarian, its TMOD or an admin; role holders and the TMOD write from the India date to 7 days after (`PT409` `sheet_closed`), admins any time.

| Function | Who may call | Returns | Errors |
|---|---|---|---|
| member_grammarian_sheet(p_meeting_number) | Grammarian, TMOD or admin | jsonb `meeting_number`, `title`, `starts_at`, `india_date`, `word` (`word`, `meaning`, `example`, `from_booking`, or null), `rows` (`row_key`, `entry_id`, `name`, `word_uses`, `good_use`, `to_improve`, `added`) | `42501`, `PT404` `meeting_not_found`, `PT403` `not_meeting_role` |
| member_grammarian_word_save(p_meeting_number, p_word, p_meaning, p_example) | Grammarian, TMOD or admin | nothing (blank meaning or example clears it) | as the sheet, `PT400` (`word_of_day`, `meaning`, `example`), `PT409` `sheet_closed` |
| member_grammarian_bump(p_meeting_number, p_row_key, p_delta) | Grammarian, TMOD or admin | the row's new `word_uses` (one tap, +1 or -1, kept 0 to 99, so two phones never overwrite each other) | as the sheet, `PT400` (`row_key`, `delta`), `PT409` `sheet_closed` |
| member_grammarian_save(p_meeting_number, p_row_key, p_good_use, p_to_improve) | Grammarian, TMOD or admin | entry id (the notes only; the count is left alone) | as the sheet, `PT400` (`row_key`, `good_use`, `to_improve`), `PT409` `sheet_closed` |
| member_grammarian_add(p_meeting_number, p_name), member_grammarian_remove(p_entry_id) | Grammarian, TMOD or admin | entry id / nothing | as the timer add and remove |
| member_my_grammar_notes() | authenticated | jsonb list, newest meeting first: `meeting_number`, `title`, `starts_at`, `word`, `word_uses`, `good_use`, `to_improve` of the caller's own rows that say something | |
| public_meeting_word(p_number) | anon, authenticated | jsonb `word`, `meaning`, `example` of a published meeting, or null | |

## Recaps and history

Migration `20261224090000_recap_history.sql`, tests `supabase/tests/28_recap_history_test.sql`; `20261226100000_t360_speech_details.sql` replaces `private.recap_roles` and `private.person_history` in place so T360 roles carry their speech details (tests `32_t360_speech_details_test.sql`); app code `src/lib/recap/` (the fake copy in `fake.ts` is checked against the SQL by `recap-contract.test.ts`). New functions only: no table, no column, no replaced function. Nothing is typed in for a recap: it is read from the roles (website slots of a `site` meeting, or the booked T360 roles of the only T360 meeting on its India date), `vote_winners`, `meeting_attendance`, `meeting_guest_checkins` and `awards`.

- A meeting has ended at `ends_at`, or `starts_at` + 2 hours without one (`private.meeting_ended`).
- Public names (`private.recap_public_name`): a person's `full_name` only with `consent_profile`; `Guest` for a guest holding a website slot; otherwise null (the page says "Name not shown"). A winner without a consenting person is null. Never a guest's or a T360 name, never timer or filler data.
- Roles are in running order (`private.recap_kind_order`: TMOD, speeches, evaluators, General Evaluator, Table Topics, Grammarian, Timer, Ah-Counter, others), then by role name. Open slots are left out.
- Word of the day: the `word` of the meeting's Grammarian slot (website meetings). The Grammarian slice may add its own store later.
- History (`private.person_history`): only published meetings whose India date has come. Roles: website slots of `site` meetings; booked T360 roles linked to the person on dates with no published `site` meeting (number: the published meeting of that date, else `t360_number`). Attendance, vote wins and published awards, newest first.

| Function | Who may call | Returns | Errors |
|---|---|---|---|
| public_meeting_recap(p_number) | anon, authenticated | jsonb or null (draft, unknown, not ended): `number`, `title`, `theme`, `starts_at`, `ends_at`, `ended`, `roles` (`role_name`, `kind`, `display_name`, `speech_title`), `winners` (`category`, `display_name`), `attendance` (`members`, `guests` counts), `word` (the Grammarian's saved word, else the word on the Grammarian's booking) | none |
| member_meeting_recap(p_number) | the meeting's TMOD or an admin, any time | as above, each role also with `name` (full, guest or T360 name), `pathways_path`, `pathways_level`, `project`; each winner with `name` | `42501`, `PT404` `meeting_not_found`, `PT403` `not_room_host` |
| member_my_history() | authenticated | jsonb `roles` (`meeting_number`, `meeting_date`, `title`, `role_name`, `kind`, `speech_title`, `pathways_path`, `pathways_level`, `project`), `attendance` (`meeting_number`, `meeting_date`, `checked_in_at`), `wins` (`meeting_number`, `meeting_date`, `category`), `awards` (`title`, `category`, `awarded_on`, `meeting_number`); null for a login without a person | `42501` |
| admin_member_history(p_person_id) | admins | as above for any person | `42501` not an admin, `PT404` `person_not_found` |
| admin_role_report() | admins | jsonb `today`, `three_from`, `six_from`, `members` (`id`, `name`, `last_role_on`, `roles` with `meeting_date` and `kind` since `six_from`; roles come from `private.person_history`), `meetings` (`number`, `meeting_date`, `has_roles`: past published meetings since `six_from`), `unlinked` (`t360_name`, `meeting_date`: booked T360 roles without a person; the name is null once retention cleared it). Migration `20261226090000_role_report.sql`, tests `30_role_report_test.sql`, app code `src/lib/recap/role-report.ts` | `42501` |

## Winners on the Wall of Fame

Migration `20261226130000_wall_of_fame_winners.sql`, tests `supabase/tests/31_wall_of_fame_winners_test.sql`. `public_awards()` is replaced in place (same columns and grants): it also reads `vote_winners`, so nothing is copied into `awards` and a corrected or cleared winner is right at once.

- A winner shows only when the meeting is published and has ended (`private.meeting_ended`) and the winner is a person with `consent_profile`, as in the recap. A guest or a name typed on the ballot (no `person_id`) never shows.
- Date: the meeting's India date. Title: `private.vote_award_title` (Best Speaker, Best Evaluator, Best Table Topics Speaker, Best Role Player, Best TAG Role Player).
- No duplicates: a winner is left out when `awards` has a row for the same meeting and person whose title stands for the same category (`private.award_vote_category`, case and spaces ignored; "Best Prepared Speaker" and "Best Table Topics" count too). A draft row counts, so a draft keeps a winner off.
- The meeting page shows the vote's winners in the recap and leaves them out of "Awards at this meeting" (`src/lib/recap/awards.ts`).

## Doors

| Door | Who may call | Returns |
|---|---|---|
| public_settings() | anon, authenticated | public settings |
| public_people() | anon, authenticated | public people, masked |
| public_excom() | anon, authenticated | officer terms of public people, all terms, newest first, with each officer's `note` |
| public_meetings() | anon, authenticated | published meetings (no agenda), with `poster_path` and `poster_alt_text` |
| public_meeting(p_number) | anon, authenticated | one published meeting with agenda, recap, `poster_path`, `poster_alt_text` and `chief_guests` (jsonb, as in `public_celebration()`) |
| public_awards() | anon, authenticated | published awards of public people, and the saved vote winners of ended published meetings (`category` `meeting_award`, `id` of the `vote_winners` row) who are public people |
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
| public_meeting_room(p_code) | anon, authenticated | the room of a valid code, or null; see "Meeting feedback and voting" |
| room_cast_vote, room_my_votes, room_submit_slip, room_rate_meeting | the Next.js server only (needs the gate secret) | see "Meeting feedback and voting" |
| member_cast_vote, member_my_votes, member_submit_slip, member_rate_meeting, member_my_feedback_slips | authenticated (a linked member) | see "Meeting feedback and voting" |
| member_meeting_room, member_my_rooms, member_fill_candidates, member_add_candidate, member_rename_candidate, member_remove_candidate, member_set_voting, member_vote_results, member_save_winner | authenticated (the meeting's TMOD or an admin) | see "Meeting feedback and voting" |
| admin_meeting_rating_summary() | admins (caller's rights, refuses others with 42501) | rating average and counts per meeting |
| public_meeting_recap(p_number) | anon, authenticated | the recap of an ended published meeting, names masked; see "Recaps and history" |
| member_meeting_recap, member_my_history, admin_member_history, admin_role_report | authenticated (TMOD or admin; the caller; admins) | see "Recaps and history" |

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
  who added them, oldest first. The Team screen shows these emails. It also returns `second_step` (`none`, `waiting`
  or `confirmed`), `second_step_confirmed_at` and `second_step_set_up_at` (when the authenticator app was set up).

## Two-step sign-in for admins

An admin can add a second step to their login: the 6 digit code from an authenticator app. Supabase Auth keeps the
app (`auth.mfa_factors`) and writes into each token how the session signed in (`aal`, `amr`). The database follows it
(migration `20270102090000_admin_second_step.sql`).

- `admin_users.second_step_factor_id`, `second_step_confirmed_at`, `second_step_confirmed_by`: the app recorded for
  the admin, when, and by whom. Only the functions below write them; the API roles cannot.
- `private.admin_security`: one row. `second_step_required` is the switch "Require two-step sign-in for all admins".
- `private.second_step_sessions` (`session_id`, `user_id`, `factor_id`, `checked_at`): the sessions the website
  checked the app code for, and with which app. A row counts for 30 days, so an admin enters the code again after 30
  days on a device. A login's rows go when its `admin_users` row is removed; rows for an earlier app go when another
  admin confirms a new one.
- `private.second_step_passed_challenges` (`challenge_id`, `user_id`, `passed_at`): the code checks
  (`auth.mfa_challenges.id`) the website passed. Kept 24 hours.
- `private.second_step_site_tries` (`user_id`, `tried_at`): code checks on the website in the last 15 minutes, per
  login. After 5 the website holds that login's code step for up to 15 minutes.

`public.is_admin()` has three cases, so every table policy, storage policy and admin function follows them:

1. Nothing recorded, no app set up, switch off: an admin, as before.
2. An app recorded: an admin only in a session that passed the app code (`aal` = `aal2` and `amr` has `totp`) and that
   the website checked the code for in the last 30 days with that same app (a row in `private.second_step_sessions`
   for the token's `session_id`, this login and the recorded app; a token with no `session_id`, or one that is not a uuid, has none), while that app is
   still set up, is an authenticator app and is the login's only verified second step.
3. Anything else: not an admin. That covers the switch being on with nothing recorded, an app that is set up but not
   recorded, and a recorded app that was deleted.

Functions (SECURITY DEFINER, empty `search_path`, no rights for anon, execute for authenticated):

- `admin_second_step_state()`: one row about the caller: `listed`, `required`, `has_verified_factor`, `confirmed`
  (an app is recorded and still in place), `aal2` (this session passed the app code), `recorded` (an app was recorded
  at some time), `checked` (the website checked the code for this session in the last 30 days, with an app the login still has). A caller who is not
  in `admin_users` gets `listed` = false and nulls.
- `admin_confirm_own_second_step()`: records the caller's own app. Only for a listed admin, in a session that passed
  the app code, while the switch is off and nothing is recorded yet, and the login has exactly one verified app.
- `admin_confirm_second_step(p_user_id)`: an admin with two-step sign-in records another admin's app, with the switch
  on or off. Never for oneself. The other admin must have exactly one verified app, set up after they became an admin.
- `admin_require_second_step()`: turns the switch on. The caller must be an admin with two-step sign-in and at least
  two admins must be confirmed. Calling it again changes nothing. No function turns the switch off.

Doors for the website's code step (same kind of function; any logged-in user, acting on their own login only). Each
takes the gate secret of the write doors as `p_gate` (see "Setting the gate secret"). A wrong, empty or missing gate,
or a gate that is not set up, is `42501` `not_allowed`, with no detail:

- `admin_second_step_begin_try(p_gate)` returns boolean. The website calls it before every code check. It removes
  the login's tries older than 15 minutes, then returns false if 5 remain, or if Supabase Auth accepted a code for
  the login in the last 15 minutes that the website did not pass (no try is counted then); otherwise it counts one
  try and returns true. A login with no app gets true unless it has 5 tries. On false the website shows "Too many
  tries" without asking Supabase Auth.
- `admin_second_step_passed(p_gate, p_mark_session, p_challenge_id)` returns nothing. The website asks Supabase Auth
  for a challenge and has it check the code (`mfa.challenge()`, then `mfa.verify()`), then calls this with that
  challenge's id. The challenge must belong to a verified authenticator app of the caller, have been accepted in the
  last 2 minutes, and not have been passed before. It is then recorded as passed and the login's newest try is taken
  back. With `p_mark_session` = true the session is also recorded as checked, with the challenge's app
  (`private.second_step_sessions`), and the login's rows older than 30 days are removed. Marking also needs a token
  with `aal2`, `amr` `totp` and a `session_id`, and no other code accepted for the login (for any of its apps) in the
  last 15 minutes unless the website passed it. Every refusal is `42501` `not_allowed` and changes nothing, so the
  try stays counted. The admin sign-in code step and the first code at set-up pass true; the password pages pass
  false.

Both doors take one call at a time per login (one advisory lock) and work under READ COMMITTED only. The website
should call `admin_second_step_passed` straight after the code is accepted: until it does, that accepted code counts
as one the website did not pass, and other code steps for the login wait. If the website could not report an accepted
code, or two sign-ins of one login are accepted at the same moment, that login's code step is held for up to 15
minutes.

`admin_confirm_own_second_step()` does not ask for a checked session (the set-up page marks the session first, then
calls it). Tries, passed challenges and checked sessions are not written to `audit_log`.

Errors: `42501` `not_allowed`; `PT400` `invalid_input` (no login given, or your own); `PT404` `not_an_admin`; `PT409`
`second_step_already_recorded`, `second_step_required`, `second_step_not_set_up`, `second_step_older_than_admin`,
`needs_two_confirmed_admins`; `P0001` `last_confirmed_admin` (with the switch on, the last admin with two-step
sign-in cannot be removed). Recording an app, turning the switch on and removing an admin each add an `audit_log` row
(tables `admin_users` and `admin_security`).

Owner only, in the Supabase SQL editor (no website or API path does these):

```sql
-- Turn the requirement off.
update private.admin_security set second_step_required = false, required_at = null, required_by = null;
```

When an admin has lost or changed their phone, in this order:

1. In the Supabase dashboard (Authentication, Users, that user), delete their authenticator app.
2. Run the two deletes for that login: its checked sessions and its tries on the website.

   ```sql
   delete from private.second_step_sessions
    where user_id = (select id from auth.users where email = 'their-address@example.com');
   delete from private.second_step_site_tries
    where user_id = (select id from auth.users where email = 'their-address@example.com');
   ```

3. The admin sets up a new app on the website. Another admin with two-step sign-in confirms it on the Team page.
4. Only when no other admin with two-step sign-in exists: clear the admin's two-step record before step 3, so they
   set up as new (allowed while the requirement is off).

   ```sql
   update public.admin_users
      set second_step_factor_id = null, second_step_confirmed_at = null, second_step_confirmed_by = null
    where user_id = (select id from auth.users where email = 'their-address@example.com');
   ```

`private.second_step_passed_challenges` needs no owner step: its rows clear themselves after 24 hours. Leave them in
place; a row removed by hand makes that code count as one the website did not pass.

If no admin with two-step sign-in is left, turn the requirement off first; until then removing any admin is refused.

`public.hook_mfa_verification_attempt(event)` is an optional Supabase Auth hook ("MFA verification attempt"), offered
on the Supabase Teams and Enterprise plans. It counts wrong codes per app in `private.second_step_tries`; after 5 in 15
minutes it rejects further tries for that app until the 15 minutes have passed. While an app is held, Supabase Auth
also signs that login out on every device. Only `supabase_auth_admin` may call it. It does nothing until it is chosen
in the Supabase dashboard (Authentication, Hooks).

The migration stops at its first step if the role applying it cannot see rows of `auth.mfa_factors` or
`auth.mfa_challenges` (row level security is on for those tables on Supabase; the owner role bypasses it).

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
| feedback_slips, meeting_ratings (with their authors) | 12 months after created |
| private.vote_ballots (with their votes), vote_candidates | 3 months after their meeting ends (or starts, with no end); `vote_winners` are kept |
| timer_entries, ah_counter_entries | 24 months after their meeting; `meeting_attendance` is kept |

The retention migration fails with `pg_cron_unavailable` if pg_cron cannot be enabled, so the job is never skipped quietly. Enable pg_cron (Database, Extensions) and apply it again. Only the local test runner sets `ptc.allow_missing_cron = 'on'` to skip the schedule; never set it on a real project.

## Running the tests locally

Needs `psql` and any Postgres 15 or newer where you are a superuser (no Supabase needed):

```sh
PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres supabase/tests/run.sh
```

Optional: `PGPASSWORD`, `PGDATABASE` (default `postgres`), `PTC_TEST_DB_PREFIX` (default `ptc_test`), `PTC_TEST_KEEP=1` to keep the test databases. The runner builds two fresh databases with `shim.sql` (a small Supabase look-alike) and all migrations, applied as a non-superuser role, then runs each `*_test.sql` in its own copy with `fixtures.sql` (invented people, fake numbers). The shim's `auth.users` has only `id`, `email` and `email_confirmed_at`. Its `auth.mfa_factors` has only `id`, `user_id`, `status`, `factor_type` and `created_at`, and its `auth.mfa_challenges` only `id`, `factor_id`, `created_at`, `verified_at` and `ip_address`; `tests.as_session(uid, aal, methods)` sets `aal`, `amr` and `session_id` in the test token. One check sends tries from 8 connections at once; it needs the `dblink` extension and is left out where a second connection cannot be made. It also checks a database with only the first migration (`first_migration_only.sql`), the retention schedule with and without a pg_cron stand-in (`cron_stub.sql`), and that the two-step migration refuses a role that cannot see rows of `auth.mfa_factors`. It prints one `ok` or `not ok` line per check and exits non-zero on any failure. Never apply `shim.sql` to a real Supabase project.

## Phase 2: how it fits

- Member login (slice 1 done, migration `20261214090000_member_profile.sql`): `people.auth_user_id` links a person to their Supabase Auth login. Members get no table rights and no new policies; two SECURITY DEFINER functions, executable by `authenticated` only, pick the row by `auth_user_id = auth.uid()`:
  - `member_my_profile()`: the caller's own `id`, `full_name`, `bio`, `phone`, `email`, the four consent flags and `has_photo` (never the photo path, kind or login id). No rows when the login is not linked.
  - `member_update_profile(p_bio, p_consent_profile, p_consent_photo, p_consent_phone, p_consent_email)`: sets only those five columns on the caller's own row. Bio trimmed, blank means none, at most 2000 characters (`PT400` `bio_too_long`); a null switch is `PT400` `invalid_input`; no linked row is `PT404` `no_linked_person`. The audit trigger records the member as actor. `guard_public_file` applies as for an admin: turning photo or profile consent off while the photo file is in `public-media` is `PT409` (and the `people_public_photo_needs_consent` check still holds), so ExCom moves the file first. Tests: `supabase/tests/18_member_profile_test.sql`.
- Speeches: a new table `speeches(id, meeting_id references meetings, person_id references people, title, project, ...)` with the same admin policy and audit trigger, plus a read door that applies the person masking.
- Posts: a new table `posts(id, title, body, published, published_at, author_person_id references people)` with the admin policy, audit trigger and a `public_posts()` door.
- DCP goals: a new table `dcp_goals(id, term_label, goal_number, achieved_on, note)` keyed by the same `term_label` format as `officer_terms`.

For each new table: enable RLS, grant to `authenticated` with the `admin_all` policy, add the `audit_row_change` trigger, add fixtures, and the access matrix test will check it automatically.
