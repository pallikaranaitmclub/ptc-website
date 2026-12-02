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

## Test it

```bash
pnpm lint        # ESLint
pnpm typecheck   # route types, then tsc
pnpm test        # unit tests (Vitest)
pnpm test:e2e    # browser tests (Playwright); builds and starts the site on port 3100
```

Browser tests use the Chromium that Playwright already has. Do not run `playwright install`.

## Where things live

- `src/content/brand.ts`: the two Toastmasters footer statements, tagline and logo files. Never reword the statements.
- `src/content/seed.ts`: club facts and placeholder content. Items not yet approved are marked `isPlaceholder`.
- `src/lib/content/`: the getters pages use to read content. Swap the seed for the database here.
- `src/lib/datetime.ts`: the only date formatter. Data is stored in UTC and shown in India time.
- `src/components/home/`: home page sections, shared by both hero designs.
- `src/app/preview/home-b/`: design option B for the home page. Delete it once a design is chosen.
- `public/brand/`: official Toastmasters logo files. Use them as they are.
