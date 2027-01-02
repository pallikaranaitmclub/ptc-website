# Pallikaranai Toastmasters Club website

The public website of Pallikaranai Toastmasters Club (club 28678120, District 229, Chennai).
Built with Next.js (App Router), TypeScript and Tailwind CSS. Read `CONSTITUTION.md` and
`DESIGN.md` before changing anything.

## Run it

Needs Node 22 and pnpm.

```bash
pnpm install
cp .env.example .env.local   # set NEXT_PUBLIC_SITE_URL to the public address
pnpm dev                     # http://localhost:3000
```

Production build: `pnpm build && pnpm start`.

### Try the forms without a database

The guest and contact forms (`/visit`, `/contact`) normally call the database write doors. To try them
locally with nothing set up, put these in `.env.local`:

```bash
PTC_BACKEND=fake                                       # keep form data in memory (refused in production)
FORMS_GATE_SECRET=any-local-test-value
IP_HASH_SALT=any-local-test-value
NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA   # Cloudflare test key, local use only: always passes
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA  # local use only; 2x0000000000000000000000000000000AA always fails
VPM_ALERT_EMAIL=vpm-alerts@example.com                 # the fake mail transport records alerts instead of sending
ALERT_FROM_EMAIL=website@example.com
PTC_FAKE_STORE_FILE=.fake-backend/store-dev.json       # optional: see what was saved
```

then run `pnpm dev`. Nothing leaves your computer except the Turnstile check. The fake backend is refused when
`VERCEL_ENV=production`, and when `NODE_ENV=production` unless `PTC_E2E_ALLOW_FAKE_BACKEND=1` (set only by the
browser tests). With any required setting missing the forms show "Sorry, the form is not working right now"
and save nothing; the server log names the missing settings.

Cloudflare's Turnstile test keys (site or secret key starting `1x0000`, `2x0000` or `3x0000`) always pass or
always fail, so they are for this local setup and the browser tests only. They are refused with the real
database, on a Vercel production deploy, and when `NODE_ENV=production` without `PTC_E2E_ALLOW_FAKE_BACKEND=1`:
the forms then show the "not working right now" message and the server log says `turnstile_test_key_refused`.
`.env.example` leaves both keys blank on purpose. Each form's widget sends its own action (`visit`, `contact`,
`rsvp`, `guestbook`; the admin forms `admin_login` and `admin_reset`; the member login `member_login`) and the server checks it; set `SITE_HOSTNAME` to also check the hostname.

### Visitor IP and the rate limit

The rate limit counts by a hash of the visitor's IP, so the server must read an IP the visitor cannot fake.
`x-forwarded-for` is never trusted. On Vercel (`VERCEL=1`) the forms read `x-vercel-forwarded-for`, then
`x-real-ip`, which Vercel's edge sets itself. This is trusted only while nothing proxies in front of Vercel:
keep the Cloudflare DNS record for the site "DNS only", not proxied. On another host, set `TRUSTED_IP_HEADER` to
a header that host sets and overwrites. With no trusted IP the forms refuse with the generic message (and the
server logs `no_trusted_ip_header` at start). Only the fake backend falls back to one fixed local value. The same
IP is sent to Turnstile as `remoteip`. Calls to the database give up after 8 seconds and show the generic message.

Every form submission runs, in order: Turnstile check, honeypot, input checks, IP hash (HMAC with
`IP_HASH_SALT`; the raw IP is never stored or logged), the database door (which also applies the rate limit of
5 per 10 minutes), then the alert email. See `src/lib/forms/pipeline.ts`.

## The admin pages

ExCom admins sign in at `/admin` (see `docs/admin-guide.md` for the one-page guide). Sign-in uses Supabase Auth
with cookie sessions (`@supabase/ssr`); every admin read and write goes through PostgREST with the anon key and the
admin's own session, so the database rules (RLS with `is_admin()`) decide. The service-role key is never used, and
there is no public sign-up: the owner invites admins in Supabase (Authentication, Users, Invite user) and adds the
first admin as `docs/database.md` describes. After that, admins add each other by email on the Team screen.

- Gallery and newsletter files: the browser makes photos and covers smaller (`src/lib/media/resize.ts`), asks the server for
  a signed upload URL into `private-media` (made with the admin's session) and sends the file straight to Supabase Storage
  (`src/components/admin/upload.ts`), so large PDFs never pass through the website's server. Publishing then moves files
  to `public-media` in the order `docs/database.md` ("Storage") gives. Public images come only from `public-media` through
  `next/image` (`images.remotePatterns` is built from `NEXT_PUBLIC_SUPABASE_URL`); optimized images and public files are
  cached for at most 5 minutes, so a photo whose consent is withdrawn stops showing within that time. With the fake backend
  the files live in the fake store and are served under `/fake-media` (404 with the real database).
- `src/proxy.ts` refreshes the session, sends signed-out visitors to `/admin/login`, and marks admin responses
  `no-store` and `noindex`. Every admin page and Server Action checks the session and `is_admin()` again on the server.
- `src/lib/admin/`: the data layer (`types.ts`) with two implementations, `supabase-data.ts` (the admin's session) and
  `fake-data.ts` (tests), the sign-in (`auth.ts`, `auth-config.ts`), form checks and plain-words messages.
- `src/app/admin/`: the screens; `src/app/admin/_actions/`: the Server Actions.
- Two-step sign-in: an admin can add an authenticator app to their login at `/admin/two-step` (Supabase Auth MFA,
  TOTP). After the password, `/admin/login/code` asks for the app's 6 digit code, and the admin pages and every Server
  Action open only in a session that has passed it (`src/lib/admin/auth.ts` reads `admin_second_step_state()`, then
  `is_admin()`; `src/lib/admin/second-step.ts` holds the code and setup steps). Each code check is counted in the
  database first (`admin_second_step_begin_try`, 5 in 15 minutes per login) and recorded after
  (`admin_second_step_passed`), both called with `FORMS_GATE_SECRET`; a device enters the code again after 30 days.
  The Team screen shows each admin's
  status and lets an admin confirm another admin's app; Settings has the switch "Require two-step sign-in for all
  admins", which the website can turn on and not off. `/admin/reset` and `/members/password` ask a login that has an
  app for its code before the new password form. The QR picture is drawn on the server (`qrcode`) and it and the key
  are sent only to the setup page of the admin's own login. On a database without the migration
  (`20270102090000_admin_second_step.sql`) the admin pages work as before and the setup page says it is not available
  yet. `docs/database.md` ("Two-step sign-in for admins") has the database side and the owner's SQL.
- Saves refresh the public pages at once with `updateTag`; public reads are cached for at most a minute
  (`src/lib/content/cache.ts`).

### Supabase setup for the admin pages

On the real Supabase project (dashboard), before anyone signs in:

1. Authentication, Sign In / Providers: turn off "Allow new users to sign up" and turn off anonymous sign-ins. Admins
   are only ever invited (Authentication, Users, Invite user).
2. Authentication, URL Configuration: set the Site URL to the site's address (for example `https://<site>`), and put
   the site's addresses in the redirect allow list, including `https://<site>/admin/auth/confirm`. Add a preview
   address only if admins must sign in there.
3. Authentication, Attack Protection: enable CAPTCHA protection, choose Turnstile as the provider, and paste the
   Turnstile secret key (the same Cloudflare widget whose site key is `NEXT_PUBLIC_TURNSTILE_SITE_KEY`). The sign-in
   and "Forgot password" forms show the Turnstile widget (actions `admin_login` and `admin_reset`) and pass its token
   to Supabase Auth as `captchaToken`; Supabase Auth checks it. The forms refuse without a token and never call Auth.
   Without a site key the sign-in page says the admin area is not set up.
4. Authentication, Emails: the "Reset password" template links to
   `{{ .SiteURL }}/admin/auth/confirm?token_hash={{ .TokenHash }}&type=recovery` (the default link also works through the
   same page).

Sessions live in cookies set by the server only (HttpOnly, SameSite=Lax, Secure in production; there is no browser
Supabase client). The admin pages open only for a session signed in with the password (the session's `amr` claim must
include `password`); a member email code or a reset link signs in the same login but gets "sign in with your admin
password" on `/admin`. A new password can be set only within 15 minutes of opening a reset link: the `amr` claim must say
`recovery` or `otp`, and `/admin/auth/confirm` must have set the `ptc-admin-recovery` cookie for that user (HttpOnly,
SameSite=Lax, Secure in production, 15 minutes, signed with HMAC using `FORMS_GATE_SECRET`, the server-only secret every
deploy already has for the public forms; without it nobody can set a password). After saving, the person is signed out
and signs in with the new password. A signed-in admin who wants a new password uses "Forgot password".

Two-step sign-in needs nothing else set up in Supabase: authenticator apps (TOTP) are on by default for a project.
Keep phone, WebAuthn and recovery-code MFA off. Optional: Authentication, Hooks, "MFA verification attempt", choose
`public.hook_mfa_verification_attempt`, which holds an app for 15 minutes after 5 wrong codes (only where the Supabase
plan offers that hook).

To try the admin pages locally, add `PTC_ADMIN_AUTH=fake` to the fake-backend settings above and sign in as
`admin.test@example.com` with `test-admin-password` (a non-admin login, a second login and an invited login that never
confirmed its email are in `src/lib/admin/fake-users.ts`, with two admins for two-step sign-in and their test
authenticator keys). The fake sign-in checks the Turnstile token the way the
public forms do (Cloudflare's test keys locally). It is refused wherever the fake backend is refused.

## Member login

Club members sign in at `/members/login` (link "Member login" in the main menu and the footer) with their email and password, then
change their own profile at `/members` ("My profile"): the text about them and the four switches (show my profile, photo,
phone, email). Name, phone and email are shown read only; ExCom changes them in the admin. Saves go live at once, like an admin
save. There is no sign-up. The page reads and writes only through `member_my_profile()` and
`member_update_profile()` (see `docs/database.md`, "Member login"); code in `src/lib/members/`, `src/app/members/`,
`src/components/members/`. While a member's photo file is on the public site, the photo and profile switches cannot be turned off
from My profile (same rule as for admins). A save that tries is saved again with those two switches as they were, so bio,
phone and email changes still save, and the page says photo and profile could not be switched off and to ask ExCom to take
the photo down.

A member sets, resets or changes that password at `/members/password`: a 6 digit code goes to their email, the right code signs
them in, and within 15 minutes they choose a password (at least 10 characters, Supabase Auth's minimum for this project). It
needs a session whose `amr` claim says `otp` and the `ptc-member-password` cookie the code step set for that login (HttpOnly,
only sent to `/members`, 15 minutes, used once, signed with `FORMS_GATE_SECRET`), so an open session alone cannot change a
password. It is the same login as the admin pages: an admin who sets a password here signs in to `/admin` with it too.

### Supabase setup for member login

Uses the same Supabase Auth setup as the admin pages (above): sign-ups stay off, CAPTCHA protection with Turnstile stays on.
In addition:

1. Authentication, Emails, the "Magic Link" template must show the code: include `{{ .Token }}` (the 6 digit code), for example
   "Your code for the club website is {{ .Token }}". Without it members get a link but no code, and the login page cannot use
   a link. Keep the email OTP length at 6 digits (Authentication, Providers, Email).
2. Create each member's login: Authentication, Users, Add user, with the member's email (tick "Auto Confirm User"; the
   member sets their own password). Never turn sign-ups on for this.
3. Before go-live: Authentication, Attack Protection: CAPTCHA protection must stay on (Turnstile). The member login form
   sends the Turnstile token (action `member_login`) to Supabase Auth with every sign-in and code request.
4. Before go-live: Authentication, Sign In / Providers, Email: set the email OTP expiry ("Email OTP Expiration") to 600
   seconds (10 minutes).
5. Link the login to the member's row in the SQL editor (a production write: needs Suresh's yes):

```sql
update public.people set auth_user_id = (select id from auth.users where email = 'their-address@example.com')
 where id = 'THE_PERSON_ID';
```

An email with no login gets "This email isn't set up for member login. Ask ExCom." and no email is sent. A login with no linked
row sees "Your login isn't linked to a member profile yet. Ask ExCom." An admin can also sign in here with their email; it is
the same login. The password opens the admin pages too; a code sign-in alone does not.

To try it locally with the fake sign-in (`PTC_ADMIN_AUTH=fake`, above), use `member.profile@example.com` with a people row whose
`auth_user_id` is that fake login (the browser tests' admin seed has one); the code is "sent" to the fake outbox
(`PTC_FAKE_STORE_FILE`).

## Test it

```bash
pnpm lint        # ESLint
pnpm typecheck   # route types, then tsc
pnpm test        # unit tests (Vitest)
pnpm test:e2e    # browser tests (Playwright); builds and starts the site on port 3100
```

Browser tests use the Chromium that Playwright already has. Do not run `playwright install`. They start
servers from one build, all with the fake backend and Cloudflare's Turnstile test keys: port 3100 (check
passes) and port 3101 (check fails); 3102 and 3103 are before and during the 100th Milestone Meeting, and 3104
is the admin server (fake sign-in, its own store). Every server, and the build, runs on a fixed clock (`PTC_TEST_NOW`,
2 Dec 2026 unless a server sets its own), and tests on pages that work out dates in the browser pin the browser's clock
too (`pinBrowserClock` in `e2e/forms-helpers.ts`), so the results never depend on the real date. Tests name the visitor IP in the header `x-ptc-test-client-ip`, which
those servers trust through `TRUSTED_IP_HEADER`. The fake backend writes what it saved to `.fake-backend/` for the tests
to read.

`pnpm test` includes contract tests that run the same cases against the fake backend and, if a Postgres is
reachable at 127.0.0.1:54329 (override with `PTC_CONTRACT_PGHOST`, `PTC_CONTRACT_PGPORT`,
`PTC_CONTRACT_PGUSER`), against the real write doors built from `supabase/`. Without Postgres that half is
skipped and says so.

## Where things live

- `src/content/brand.ts`: the two Toastmasters footer statements, tagline and logo files. Never reword the statements.
- `src/content/seed.ts`: club facts and placeholder content. Items not yet approved are marked `isPlaceholder`.
- `src/content/table-topics.ts`: the 50 practice questions for `/table-topics` (rules checked in `src/lib/table-topics/practice.test.ts`).
- `src/lib/content/`: the getters pages use to read content. Each reads a database read door (`public_settings`,
  `public_meetings`, `public_testimonials`, `public_guestbook`, `public_celebration`; and in `club.ts` `public_meeting`,
  `public_awards`, `public_milestones`, `public_faqs`, `public_excom`, `public_photos`) through the forms backend and falls
  back to the seed only when there is no backend, the read fails, or the database has nothing yet. `getCelebration()`
  is read per request by the RSVP action, so the RSVP always sends the meeting number the database holds.
  `roles.ts` reads `public_meeting_roles` for the role board and shows no board (never the seed) when it cannot read. The site
  settings keys are listed in `src/lib/content/settings.ts` and `docs/database.md`.
- `src/lib/forms/`: the public form pipeline, checks, Turnstile, alert email, and the two backends (`backend/supabase.ts`, `backend/fake.ts`).
- `src/app/visit`, `src/app/contact`, `src/app/privacy`: the guest form, contact form and privacy page.
- `src/app/meetings`, `journey`, `new-to-toastmasters`, `wall-of-fame`, `testimonials`, `excom`: the club pages. An unknown or
  draft `/meetings/<n>` gets a real 404 from `src/proxy.ts` (`src/lib/content/meeting-gate.ts`).
- `src/lib/roles/`: the role board's rules (which T360 roles show, in which group, the WhatsApp roles call, the T360
  link check); `src/components/club/RoleBoard.tsx` shows it on an upcoming meeting's page. The fake backend's role
  rows are in `src/lib/forms/backend/fake-roles.ts`.
- Role board (admin side): `src/lib/admin/role-board.ts` (matching by India date, open roles line, sync schedule and
  late warning), `src/components/admin/T360.tsx`, and the T360 sync job: `scripts/t360-sync.mjs` with its routine and
  secret setup in `ops/t360-sync.md`.
- `src/lib/datetime.ts`: the only date formatter. Data is stored in UTC and shown in India time.
- `src/components/home/`: home page sections, shared by both hero designs.
- `src/app/preview/home-b/`: design option B for the home page. Delete it once a design is chosen.
- `public/brand/`: official Toastmasters logo files. Use them as they are.
