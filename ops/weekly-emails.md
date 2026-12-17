# Weekly emails (announcement cycle)

The daily job that emails members about the next meeting booked on the website (spec "Weekly announcement cycle").
Vercel calls `/api/cron/weekly` once a day at 6:30 PM India time. The job takes every published meeting with
"Book on website" that starts within 7 days (a special meeting midweek does not hide Sunday's), and for each sends the
message whose day it is:

| Days before (India dates) | Message | To |
| --- | --- | --- |
| 6 (or 5, if day 6 was missed) | Roles open | every member with an email |
| 4 (or 3) | Still open | members with no role; not sent when no main role is open |
| 2 | Add your speech details | role holders whose speech title, theme or word of the day is missing |
| 1 (or the day itself, before the start) | Final agenda | every member with an email |

Only `kind` = member, with an email and **Meeting reminder emails** on. Never alumni, guests of honour or guests.
Each email goes at most once per person (the send log is unique per meeting, message and person). Every email ends with
the member's own stop link.

**Retries.** A failed send, or a row left `sending` for more than 15 minutes by a run that was stopped, is tried again
by each later run while the message still matters, and only if the person would still get it today:

| Message | Retried until |
| --- | --- |
| Roles open, Still open | the details day (2 days before) |
| Add your speech details | the meeting starts (not once the details are in) |
| Final agenda | the meeting starts |

The daily run is at 6:30 PM, so for an afternoon meeting a final agenda that failed the day before is not retried (the
meeting-day run comes after the start). A sent email is never sent again.

Nothing is sent until an admin turns on **Send weekly emails** in Settings. With it off, each run records `off`.

The same daily call also runs the guest emails (welcome, reminder, thank-you, come again), with their own switch
**Send guest emails**: see `ops/guest-emails.md`.

## What it needs (no service-role key)

The job reads and writes only through four `weekly_job_*` database functions, with the public anon key and its own
secret (`CRON_SECRET`). The database keeps only the secret's sha256 hash. The service-role key is not used.

| Vercel environment variable | What it is |
| --- | --- |
| `CRON_SECRET` | A random secret of at least 16 characters (use `openssl rand -hex 32`). Vercel sends it as `Authorization: Bearer ...` on every cron call; the route refuses every call while it is missing. Its sha256 hash goes in the database (below). |
| `RESEND_API_KEY` | The Resend API key (the same one the forms use is fine) |
| `WEEKLY_FROM_EMAIL` | The sender, on the verified domain, e.g. `Pallikaranai Toastmasters <weekly@your-domain>` |
| `NEXT_PUBLIC_SITE_URL` | Already set: the site's https address, used for the links in the emails |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Already set |

Without `RESEND_API_KEY`, `WEEKLY_FROM_EMAIL` or the site address, each run sends nothing and records
`not_configured`. Logs name a missing variable, never its value.

## Setup (Suresh, once)

1. **Verify the sending domain in Resend.** Resend, Domains, Add domain: add the DNS records it shows (SPF, DKIM, and
   the return-path MX) in Cloudflare as **DNS only**, and wait until Resend says Verified. Without this, Resend
   refuses the emails (`resend_403` or `resend_422`).
2. **Make the secret** on your own computer: `openssl rand -hex 32`. Do not paste it into the repo, a chat or a doc.
3. **Set the Vercel environment variables** above for Production (Project, Settings, Environment Variables), then
   redeploy so the cron and the new values take effect.
4. **Apply the migration** `supabase/migrations/20261219090000_weekly_emails.sql` to the live database (waits for
   Suresh's yes). It is safe to apply again.
5. **Store the secret's hash.** Hash it on your own computer: `printf '%s' 'THE_SECRET' | sha256sum` (64 hex
   characters; `printf '%s'` adds no line break). In the Supabase SQL editor run, pasting only the hash:

   ```sql
   insert into private.app_secrets (name, secret_hash) values ('weekly_job', 'PASTE_THE_64_CHARACTER_HASH')
   on conflict (name) do update set secret_hash = excluded.secret_hash, updated_at = now();
   ```

6. **Check before turning it on.** Sign in to the admin area. On the Dashboard, **This week** shows the next website
   meeting with all four WhatsApp texts and email previews. Use **Send test to me** on each and read them on your
   phone. The test goes only to your own admin email.
7. **Turn it on.** Settings, **Send weekly emails**, **Save weekly emails**. The next run is at 6:30 PM India time.
   The next day, **This week** shows the last run (time, outcome, counts, failure codes).

To stop all weekly emails at once, untick **Send weekly emails**. To rotate the secret, repeat steps 2, 3 and 5 between
two runs (the SQL replaces the old hash).

## Run outcomes

| Outcome | Meaning |
| --- | --- |
| `ok` | Today's message went to everyone due |
| `nothing_due` | No website meeting in the next 7 days, no message today, everyone already has it, or Still open with every main role booked |
| `some_failed` | Some sends failed; their rows are `failed` and later runs try them again (see Retries) |
| `partial` | The run stopped starting new sends after 40 seconds (code `out_of_time`); the people it did not reach were not claimed and the next run sends theirs |
| `off` | **Send weekly emails** is off |
| `not_configured` | `RESEND_API_KEY`, `WEEKLY_FROM_EMAIL` or the site address is missing |
| `failed` | The job could not read or claim (codes `state_failed`, `claim_failed`); nothing was sent. A claim that fails after some sends ends the run as `some_failed` with `claim_failed` |

## Error codes

| Code | Meaning, and what to do |
| --- | --- |
| `resend_401`, `resend_403` | Resend refused the key or the sender: check `RESEND_API_KEY` and that the domain is verified |
| `resend_422` | Resend refused the email (often the sender is not on the verified domain): check `WEEKLY_FROM_EMAIL` |
| `resend_429` | Too many requests: the job sends about 2 a second; the failed ones go again the next day |
| `resend_5xx` | Resend had a problem; the next run tries again |
| `timeout`, `network` | Resend did not answer in time; the next run tries again |
| `out_of_time` | The run reached its 40-second budget; the rest go at the next run |
| `state_failed`, `claim_failed` | The database refused or could not be reached. In the Vercel logs, `bad_secret` means the hash in `private.app_secrets` is not the sha256 of `CRON_SECRET`; `weekly_job_not_configured` means the hash was never stored |

A wrong or missing `Authorization` header gets 401 with no run row; with no `CRON_SECRET` set, the route answers 503 to
every call.

## Good to know

- Each run claims and sends one email at a time, about 1 to 2 a second (Resend allows 2), and stops starting new sends
  after 40 seconds, so it always records its run within the route's 60 seconds (`maxDuration` 60: the longest a Hobby
  function may run without fluid compute; raise it and the budget in `src/lib/weekly/job.ts` only once the plan and the
  fluid compute setting are confirmed). A club of about 40 members fits in one run; with more, the first day of each
  window sends the first part and the second day the rest (Still open and the final agenda have a second day; Add your
  speech details does not, so a very large club may miss some of those).
- A row left `sending` (the run was stopped in the middle of a send) is treated as failed after 15 minutes and tried
  again, so in the rare case that the email did leave before the stop, that person may get it twice.
- **This week** on the Dashboard shows per message how many were sent, failed (including rows left `sending` over 15
  minutes) and are being sent now.
- **Send test to me** is limited to 5 per admin in 10 minutes (`admin_weekly_test_slot`).
- The final agenda email has full names (it goes to members only). A guest an admin typed in always shows as "Guest".
- The stop link changes nothing when it is opened (mail scanners open links); only its button turns the emails off.
- Logs and `weekly_email_runs` hold counts and codes only, never names or emails. The send log keeps rows for 3 months
  after the meeting; runs for 90 days.
