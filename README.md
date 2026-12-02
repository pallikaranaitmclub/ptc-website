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
NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA   # Cloudflare test key: always passes
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA  # use 2x0000000000000000000000000000000AA to see a failed check
VPM_ALERT_EMAIL=vpm-alerts@example.com                 # the fake mail transport records alerts instead of sending
ALERT_FROM_EMAIL=website@example.com
PTC_FAKE_STORE_FILE=.fake-backend/store-dev.json       # optional: see what was saved
```

then run `pnpm dev`. Nothing leaves your computer except the Turnstile check. The fake backend is refused when
`VERCEL_ENV=production`, and when `NODE_ENV=production` unless `PTC_E2E_ALLOW_FAKE_BACKEND=1` (set only by the
browser tests). With any required setting missing the forms show "Sorry, the form is not working right now"
and save nothing; the server log names the missing settings.

Every form submission runs, in order: Turnstile check, honeypot, input checks, IP hash (HMAC with
`IP_HASH_SALT`; the raw IP is never stored or logged), the database door (which also applies the rate limit of
5 per 10 minutes), then the alert email. See `src/lib/forms/pipeline.ts`.

## Test it

```bash
pnpm lint        # ESLint
pnpm typecheck   # route types, then tsc
pnpm test        # unit tests (Vitest)
pnpm test:e2e    # browser tests (Playwright); builds and starts the site on port 3100
```

Browser tests use the Chromium that Playwright already has. Do not run `playwright install`. They start two
servers from one build, both with the fake backend and Cloudflare's Turnstile test keys: port 3100 (check
passes) and port 3101 (check fails). The fake backend writes what it saved to `.fake-backend/` for the tests
to read.

`pnpm test` includes contract tests that run the same cases against the fake backend and, if a Postgres is
reachable at 127.0.0.1:54329 (override with `PTC_CONTRACT_PGHOST`, `PTC_CONTRACT_PGPORT`,
`PTC_CONTRACT_PGUSER`), against the real write doors built from `supabase/`. Without Postgres that half is
skipped and says so.

## Where things live

- `src/content/brand.ts`: the two Toastmasters footer statements, tagline and logo files. Never reword the statements.
- `src/content/seed.ts`: club facts and placeholder content. Items not yet approved are marked `isPlaceholder`.
- `src/lib/content/`: the getters pages use to read content. Swap the seed for the database here.
- `src/lib/forms/`: the public form pipeline, checks, Turnstile, alert email, and the two backends (`backend/supabase.ts`, `backend/fake.ts`).
- `src/app/visit`, `src/app/contact`, `src/app/privacy`: the guest form, contact form and privacy page.
- `src/lib/datetime.ts`: the only date formatter. Data is stored in UTC and shown in India time.
- `src/components/home/`: home page sections, shared by both hero designs.
- `src/app/preview/home-b/`: design option B for the home page. Delete it once a design is chosen.
- `public/brand/`: official Toastmasters logo files. Use them as they are.
