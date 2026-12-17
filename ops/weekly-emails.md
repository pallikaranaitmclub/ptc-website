# Weekly emails (announcement cycle)

The daily job that emails members about the next meeting booked on the website (spec "Weekly announcement cycle").
Vercel calls `/api/cron/weekly` once a day at 6:30 PM India time. The job picks the next published meeting with
"Book on website" that starts within 7 days, and sends the message whose day it is:

| Days before (India dates) | Message | To |
| --- | --- | --- |
| 6 (or 5, if day 6 was missed) | Roles open | every member with an email |
| 4 (or 3) | Still open | members with no role; not sent when no main role is open |
| 2 | Add your speech details | role holders whose speech title, theme or word of the day is missing |
| 1 (or the day itself, before the start) | Final agenda | every member with an email |

Only `kind` = member, with an email and **Meeting reminder emails** on. Never alumni, guests of honour or guests.
Each email goes at most once per person (the send log is unique per meeting, message and person). A failed send is
tried again by the next run. Every email ends with the member's own stop link.

Nothing is sent until an admin turns on **Send weekly emails** in Settings. With it off, each run records `off`.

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
| `some_failed` | Some sends failed; their rows are `failed` and the next run tries them again |
| `off` | **Send weekly emails** is off |
| `not_configured` | `RESEND_API_KEY`, `WEEKLY_FROM_EMAIL` or the site address is missing |
| `failed` | The job could not read or claim (codes `state_failed`, `claim_failed`); nothing was sent |

## Error codes

| Code | Meaning, and what to do |
| --- | --- |
| `resend_401`, `resend_403` | Resend refused the key or the sender: check `RESEND_API_KEY` and that the domain is verified |
| `resend_422` | Resend refused the email (often the sender is not on the verified domain): check `WEEKLY_FROM_EMAIL` |
| `resend_429` | Too many requests: the job sends about 2 a second; the failed ones go again the next day |
| `resend_5xx` | Resend had a problem; the next run tries again |
| `timeout`, `network` | Resend did not answer in time; the next run tries again |
| `state_failed`, `claim_failed` | The database refused or could not be reached. In the Vercel logs, `bad_secret` means the hash in `private.app_secrets` is not the sha256 of `CRON_SECRET`; `weekly_job_not_configured` means the hash was never stored |

A wrong or missing `Authorization` header gets 401 with no run row; with no `CRON_SECRET` set, the route answers 503 to
every call.

## Good to know

- Each run sends one email at a time, about 2 a second (Resend's limit), so 50 members take about 30 seconds. The route
  may run for 60 seconds.
- A row left `sending` by a crash in the middle of a send is never sent again, so nobody gets a copy. That person
  misses that one message.
- The final agenda email has full names (it goes to members only). A guest an admin typed in always shows as "Guest".
- The stop link changes nothing when it is opened (mail scanners open links); only its button turns the emails off.
- Logs and `weekly_email_runs` hold counts and codes only, never names or emails. The send log keeps rows for 3 months
  after the meeting; runs for 90 days.
