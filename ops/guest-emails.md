# Guest invites and guest emails

Spec "Guest invites and follow-up". Two parts: invite links and QR codes (no setup), and the guest emails, which run
inside the daily weekly-emails job (`/api/cron/weekly`, 6:30 PM India time) with the same sender, key and secret
(`ops/weekly-emails.md`). The welcome also goes at once from the guest form; the daily run is its fallback.

## Invite links and QR codes

- A member's link is `/visit?m=<meeting number>&by=<invite code>`. `m` picks that meeting's Sunday on the guest form
  when it is a published upcoming meeting the form offers; otherwise the form keeps its first Sunday. `by` goes to the
  server with the form; `submit_guest_registration` saves the member in `guest_registrations.invited_by`. A wrong or
  made-up code is ignored without an error, and the guest is still registered.
- Every person has one invite code (`public.invite_codes`, 16 hex characters, made by a trigger; admins read only).
  A member reads their own with `member_invite_code()` on **My profile** (Invite a guest).
- QR codes are made on the server as SVG by the `qrcode` npm package (MIT, pinned at 1.5.4). It is the only new
  dependency: nothing in the repo made QR codes. `@types/qrcode` (1.5.6) is a development dependency for its types.
- The club's general QR code (no member code) is at **Guests and RSVPs**, **Club QR code for posters**
  (`/admin/guests/poster`), ready to print.

## Guest emails

| Message | When | To |
| --- | --- | --- |
| Welcome | at once, when the guest form saves; if that fails, the next run, while the visit is still ahead | every guest with an email |
| Reminder (with the map link) | the run the day before the visit (or the day itself, before the start); not the evening a welcome goes or went (at once from the form that India day) | every guest with an email |
| Thank you, with "Join the club" (a WhatsApp message to the club contact) | 1 to 6 days after the **Came** date | guests at Came or Came again who ticked "Email me about future meetings" |
| Come again this Sunday (names the next Sunday's date) | 4 to 6 days after the **Came** date (Thursday to Saturday after a Sunday visit); not the evening a thank-you goes or went, the next one instead | guests still at Came (not Came again or Joined) who ticked the box |

- **The welcome at once** (`src/lib/guests/welcome.ts`): after the guest form saves a registration with an email and
  sends the VPM alert, the server reads the guest switch and claims, sends and marks the welcome through the same doors
  as the daily run (`guest_job_state`, `guest_job_claim`, `guest_job_mark`, with `CRON_SECRET` from the server's
  environment, never sent to the browser). No new door. It needs the same settings as the daily run
  (`CRON_SECRET`, `RESEND_API_KEY`, `WEEKLY_FROM_EMAIL`, `NEXT_PUBLIC_SITE_URL`) and the switch on; otherwise
  nothing is claimed or sent. The guest waits at most 3 seconds for it (`WELCOME_WAIT_MS`); a slower send carries on
  after the answer (Next.js `after()`). A failed send is marked failed (code only in the logs, event `guest_welcome`
  or `welcome_failed`/`welcome_slow`) and the 6:30 PM run sends it, as before.
- Each email goes at most once per registration (`guest_email_log`, unique per registration and message). A failed send,
  or one left `sending` for more than 15 minutes, is tried again by later runs while its window lasts; a sent one never.
- The job reads registrations whose visit (or Came date) is at most 10 days ago, with an email and not stopped.
- Every email ends with the guest's own stop link (`/emails/guest-stop/<token>`, `private.guest_email_tokens`). Its
  button (opening the link changes nothing) calls `guest_emails_stop`, which stops every registration with the same
  email address; a later registration with that email starts stopped.
- The guest emails run after the weekly emails in the same cron call and get what is left of the 40-second budget. The
  two parts are independent: one failing never stops the other. The route's answer has a `guest` part with the outcome,
  counts and codes; each run is a row in `guest_email_runs` (outcomes and codes as in `ops/weekly-emails.md`).
- Logs and `guest_email_runs` hold counts and codes only, never names or emails.

## Setup (Suresh, once)

Apply migration 20261220090000 before you click Merge.

The app is safe for a short while either way: without an invite code or the opt-in the guest form leaves the two new
arguments out, so the old `submit_guest_registration` still matches, and the admin guest list falls back to the old
columns. But invite links, the opt-in, stages and the guest emails need the migration, so apply it first.

1. The weekly emails' setup must be done first (Resend domain, `RESEND_API_KEY`, `WEEKLY_FROM_EMAIL`, `CRON_SECRET`
   and its hash in `private.app_secrets`). The guest emails use the same sender and secret; nothing new to set.
2. **Apply the migration** `supabase/migrations/20261220090000_guest_invites.sql` to the live database (waits for
   Suresh's yes). It gives every existing person an invite code and every existing registration a stop token.
3. **Turn it on.** Settings, **Send guest emails**, **Save guest emails** (off by default, separate from the weekly
   switch). Until then each run records `off` for the guest part.

The privacy page (`/privacy`) already tells guests about the invited-by member, the welcome and reminder, and the
opt-in follow-up.

## Retention

| What | When |
| --- | --- |
| guest_registrations (with invited_by, stage, dates, opt-in and stop times) | 12 months after created, as before |
| guest_email_log, private.guest_email_tokens | deleted with their registration |
| guest_email_runs | 90 days after `ran_at` |
| invite_codes | deleted with the person |
