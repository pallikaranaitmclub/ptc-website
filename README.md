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
`rsvp`, `guestbook`) and the server checks it; set `SITE_HOSTNAME` to also check the hostname.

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
first admin as `docs/database.md` describes. After that, admins add each other on the Team screen.

- `src/proxy.ts` refreshes the session, sends signed-out visitors to `/admin/login`, and marks admin responses
  `no-store` and `noindex`. Every admin page and Server Action checks the session and `is_admin()` again on the server.
- `src/lib/admin/`: the data layer (`types.ts`) with two implementations, `supabase-data.ts` (the admin's session) and
  `fake-data.ts` (tests), the sign-in (`auth.ts`, `auth-config.ts`), form checks and plain-words messages.
- `src/app/admin/`: the screens; `src/app/admin/_actions/`: the Server Actions.
- Saves refresh the public pages at once with `updateTag`; public reads are cached for at most a minute
  (`src/lib/content/cache.ts`).

Supabase settings the admin pages need on a real project: email sign-ups off; the site URL and
`https://<site>/admin/auth/confirm` in the redirect allow list; and the "Reset password" email template linking to
`{{ .SiteURL }}/admin/auth/confirm?token_hash={{ .TokenHash }}&type=recovery` (the default link also works through the
same page).

To try the admin pages locally, add `PTC_ADMIN_AUTH=fake` to the fake-backend settings above and sign in as
`admin.test@example.com` with `test-admin-password` (a non-admin login and a second login are in
`src/lib/admin/fake-users.ts`). The fake sign-in is refused wherever the fake backend is refused.

## Test it

```bash
pnpm lint        # ESLint
pnpm typecheck   # route types, then tsc
pnpm test        # unit tests (Vitest)
pnpm test:e2e    # browser tests (Playwright); builds and starts the site on port 3100
```

Browser tests use the Chromium that Playwright already has. Do not run `playwright install`. They start
servers from one build, all with the fake backend and Cloudflare's Turnstile test keys: port 3100 (check
passes) and port 3101 (check fails); 3102 and 3103 fix the clock for the 100th Milestone Meeting tests, and 3104
is the admin server (fake sign-in, its own store). Tests name the visitor IP in the header `x-ptc-test-client-ip`, which
those servers trust through `TRUSTED_IP_HEADER`. The fake backend writes what it saved to `.fake-backend/` for the tests
to read.

`pnpm test` includes contract tests that run the same cases against the fake backend and, if a Postgres is
reachable at 127.0.0.1:54329 (override with `PTC_CONTRACT_PGHOST`, `PTC_CONTRACT_PGPORT`,
`PTC_CONTRACT_PGUSER`), against the real write doors built from `supabase/`. Without Postgres that half is
skipped and says so.

## Where things live

- `src/content/brand.ts`: the two Toastmasters footer statements, tagline and logo files. Never reword the statements.
- `src/content/seed.ts`: club facts and placeholder content. Items not yet approved are marked `isPlaceholder`.
- `src/lib/content/`: the getters pages use to read content. Each reads a database read door (`public_settings`,
  `public_meetings`, `public_testimonials`, `public_guestbook`, `public_celebration`) through the forms backend and falls
  back to the seed only when there is no backend, the read fails, or the database has nothing yet. `getCelebration()`
  is read per request by the RSVP action, so the RSVP always sends the meeting number the database holds. The site
  settings keys are listed in `src/lib/content/settings.ts` and `docs/database.md`.
- `src/lib/forms/`: the public form pipeline, checks, Turnstile, alert email, and the two backends (`backend/supabase.ts`, `backend/fake.ts`).
- `src/app/visit`, `src/app/contact`, `src/app/privacy`: the guest form, contact form and privacy page.
- `src/lib/datetime.ts`: the only date formatter. Data is stored in UTC and shown in India time.
- `src/components/home/`: home page sections, shared by both hero designs.
- `src/app/preview/home-b/`: design option B for the home page. Delete it once a design is chosen.
- `public/brand/`: official Toastmasters logo files. Use them as they are.
