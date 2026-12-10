# Constitution: PTC Website

Public website for Pallikaranai Toastmasters Club (club 28678120).
Every Planner, Builder and Reviewer obeys this. A violation is a
blocker. Amend only with Suresh's explicit approval.
Drafted 1 Dec 2026 from the approved spec. Awaiting Suresh's yes.

## 1. Product truths
- Users: guests on phones (about 90%), club members, ExCom admins
  who do not write code.
- Never break: guest registration, RSVP, guestbook approval, the
  consent rules, the footer statements.
- The site speaks for the club. Nothing unrelated to the club's
  mission goes on it.

## 2. Security and privacy
- RLS on every table, explicitly. A visitor (anon) never reads an
  unpublished row or a field without consent, by page or by API.
- Phone, email and photo of a person are public only when that
  person's consent flag is on. Every consent flag defaults to off.
- A photo without `consent_confirmed` has no public URL.
- Guest registrations, RSVPs, contact messages, pending guestbook
  wishes and admin tables are admin-only.
- Admin means a row in `admin_users` for `auth.uid()`. Being logged
  in is not enough. Checked in RLS and on the server.
- Public forms write through the server only: Turnstile check, then
  honeypot, then rate limit, then save.
- The service-role key never reaches the browser, the repo or logs.
  Use it server-side only where no narrower path exists.
- No secrets in the repo, in chat or in docs. No real personal data
  in the repo, tests, logs or PRs. Placeholders use invented names.
- Functions: `search_path = ''`, revoke from public and anon, then
  explicit grants. No SECURITY DEFINER view in an exposed schema.

## 3. Data rules
- Schema changes are forward-only migrations in
  `supabase/migrations`, each with tests.
- Times are stored in UTC and shown in Asia/Kolkata.
- Retention: guest registrations and contact messages 12 months,
  RSVPs 3 months after the celebration.
- Every admin change writes to `audit_log`.

## 4. Brand rules (Toastmasters Brand Manual v2.0, Protocol 4.0)
- The two footer statements live in one file and are never
  reworded. They show on every page.
- Only the official logo files, unaltered: no recolour, no stretch,
  no overlap, at least 72px wide, clear space kept.
- No club-made logo. No tagline other than "Where Leaders Are Made".
  One exception, decided by Suresh on 10 Dec 2026: the favicon is a
  generic symbol (a speech bubble with rising bars) in brand colours,
  never the logo or a club name mark (src/app/icon.svg).
- Colours and fonts come from DESIGN.md. No other gradients.
- The logo is never generated or changed with AI. AI images carry
  a label.
- No Toastmasters paid or member-only material is re-hosted.

## 5. Engineering rules
- Next.js App Router, TypeScript strict, Tailwind, pnpm.
- Test-first. Vitest for units, Playwright for flows, SQL tests for
  access rules. A behaviour change needs a test that failed first.
- Mobile first at 375px. Lighthouse mobile 90+ on key pages.
- Reuse the platform and installed packages before adding a
  dependency. A new dependency needs a stated reason.
- One slice, one pull request, squash merge. Explicit `git add`.
- No model names in commits, PRs or code.

## 6. Checkpoints (always stop and ask Suresh)
- Any production deploy, domain or DNS change.
- Merging to main. Suresh clicks Merge.
- Anything applied to the production database.
- Deletes, force pushes, data resets.
- Product or wording decisions the spec does not answer.

## 7. Out of bounds
- Every other project's GitHub repo, Supabase project, Vercel
  project and connector. PTC work touches PTC resources only.
