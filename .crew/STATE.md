# Crew state: PTC website

Machine-readable checkpoint. Any new session reads this first.
Spec: "PTC Website: Spec and Page Map" (Claude Doc, owner Suresh).

## Phase
Build. Checkpoint 1 (spec) approved 1 Dec. Checkpoint 2 (home page, option A) approved 2 Dec. Next: checkpoint 3 (first production release).

## Accounts
- GitHub: pallikaranaitmclub/ptc-website (public). hnchennai is a collaborator.
- Vercel: team `ptc-4793`, project `ptc-website`. Production branch must be `production`
  (only moves with Suresh's yes, checkpoint 3). main and feature branches build previews.
- Supabase: not created yet. Plan: club-owned org, project `ptc-website`, Mumbai.
- Cloudflare: domain, DNS, Turnstile. Not created yet.
- Resend: not created yet. Needs the domain.

## Slices
| Slice | Status |
| --- | --- |
| Scaffold + home page (option A) | done |
| Database schema, access rules, tests | done, reviewed, applied to live Supabase 2 Dec |
| Guest form, contact, privacy | done, reviewed, fixed |
| 100th Milestone Meeting + RSVP, guestbook | done, reviewed, fixed |
| Admin core + public pages read the database | done, reviewed, fixed |
| Wave 2 pages (meetings, recaps, journey, FAQ, wall of fame, testimonials, ExCom) | done, reviewed, fixed |
| Gallery + newsletter | done, reviewed, fixed; storage limits applied live |
| Vercel preview env vars, form gate hash, Supabase Auth (sign-up off, redirects) | done 2 Dec |
| Turnstile, Resend, CAPTCHA on Auth, production env | waiting on Suresh (Cloudflare, Resend) |
| Launch checks, checkpoint 3 | planned |

All work is on branch wip/build-snapshot (no PR yet). Tests at 6aabf62: 744 unit, 157 browser, 648 SQL.

## Live Supabase (project Ptc, Mumbai)
- 9 migrations applied through the Management API (token on the ptc-website cloud environment).
- Loaded: meetings #100 (13 Dec, milestone, agenda) and #104 (6 Dec); 2026-27 ExCom (only TM Guru R shown).
- Loaded: 56 meetings from T360 (#45 to #103, no names), 18 members and 61 awards from The Pulse Issue 1
  (all consent off), 6 milestones, 3 FAQs, social links. Security advisors: 0 errors.

## Lessons
- 2 Dec: migrations were applied live while a builder was still editing supabase/. It matched by luck.
  Rule: apply to live only from a committed tree with no builder touching supabase/.

## Decisions log
See the spec's "Decisions needed" table. Club facts confirmed 2 Dec: venue Little Millennium Preschool,
contact TM Guru R (VPM) +91 91599 81834 with consent, page name "100th Milestone Meeting".

## Open questions
- Number of the 13 Dec meeting (T360 says #104 is 6 Dec).
- Arrive-by time for the celebration.
- Keep "you may be invited to say a few words" on /visit?
- Footer wording check inside the Brand Portal (Suresh).
- Agenda and chief guests for 13 Dec (Suresh).
- Domain name (Suresh, by 3 Dec).

## Must verify on hosted Supabase before production
- postgres role can create triggers on storage.objects.
- Migration role sees every storage.objects row (storage migration refuses otherwise).
- pg_cron can be enabled.

## 72h post-launch check (10 Dec 2026, 07:55 UTC): clean
- 19 public pages, sitemap.xml, robots.txt and llms.txt return 200 in a real browser.
- Production deploys READY (latest 085a603, PR #8). Alert sender switched to noreply@pallikaranaitoastmasters.org (Resend domain verified); test guest alert delivered and marked sent.
- Supabase advisors: 0 errors (same intended SECURITY DEFINER warnings, leaked-password protection, unused indexes).
- Alerts: no new failures. One old 'failed' guest alert from 2 Dec (before mail was set up).
- pg_cron ptc-retention: 3 runs in 72h, all succeeded.
- Not checked: Supabase log queries (Management API logs endpoint changed; old query format refused). Vercel has no historical runtime error view without Observability.

## 24h post-launch check (8 Dec 2026, 07:55 UTC): clean
- All 14 public pages, sitemap.xml and robots.txt return 200 in a real browser on the domain. Plain curl from the sandbox gets Vercel's bot "Security Checkpoint" (403); browsers pass.
- Production deploy 591a718 READY. Vercel runtime logs API only streams live logs (nothing in a 15s window); no historical error view without Observability.
- Supabase security advisors: 0 errors; warnings are the intended SECURITY DEFINER doors plus leaked-password protection (plan feature).
- pg_cron ptc-retention: 2 runs, both succeeded. Forms in last 24h: 2 RSVPs; no failed alerts.
- Since go-live: PR #2 (leaders' messages, officer notes, President photo, migration 20261207090000 applied live) and PR #3 (RSVP alert email) merged. WhatsApp channel setting fixed (UmI7B, capital I).

## Role board (T360 roles on meeting pages), started 11 Dec 2026
Spec: "PTC role board: spec" (Claude Doc, approved by Suresh 11 Dec). Plan: "PTC club app: phased plan to grow past T360" (Claude Doc), phase 1 of 6.
- Merged to main (PR #12, f974f73). Migration 20261211090000_role_board.sql applied live 12 Dec from the committed tree (13 migrations recorded).
- Reviews: spec compliance, security + DB, UX + code, reality check. All findings fixed in round 1.
- Tests at branch head: 1142 unit (contract tests against local Postgres included), 1081 SQL. Playwright not run (no browser in that sandbox): e2e/role-board.spec.ts and e2e/admin-role-board.spec.ts must pass before merge.
- 12 Dec, main at f974f73: Playwright 198 passed, 0 failed, 5 skipped (screenshot specs, opt-in); admin-role-board 4/4, role-board 9/9.
- 12 Dec live checks after the migration: 3 new tables with RLS on and empty; t360_apply_snapshot runs for anon and service_role, not authenticated; public_meeting_roles returns no rows; advisors 0 errors; 196 sitemap pages load.
- 12 Dec dry run (by hand, not inside a scheduled run): files saved exactly as the T360 tools return them were refused with bad_json, because each result starts with a notice line before the JSON. With that line removed: dry-run meetings=1 roles=38 open=34 booked=4. Fixed in PR #16 (merged, ffb7b97): the parser drops the notice and still refuses any other text around the JSON. PR #17 made the same fix and was closed as a duplicate.
- 12 Dec: T360's only open meeting is #104 dated 6 Dec (already past); no open T360 meeting for 13 Dec.
- Next, each with Suresh's yes: dry run again inside a scheduled run; set the sync secret and turn on the routine (main chat sets it); release via the production branch.
- Open: does $HOME persist between scheduled runs (two-failure alert); does the T360 agenda link take a member to booking.

## Two-step sign-in for admins, started 2 Jan 2027
- status: PR open, waiting on Suresh (merge, then the rollout steps in docs/admin-guide.md and docs/database.md)
- branch: crew/admin-two-step
- Slices: database (migration 20270102090000_admin_second_step.sql, not applied anywhere) and website (sign-in code step, setup page, Team, Settings, password pages, docs), in one PR.
- Reviews: spec compliance, security, database, UX with browser checks, then a reality check (ready). 3 fix rounds on the website, 4 on the database (the last one tests and docs only).
- Checks at the branch head, 2 Jan: 2436 unit tests (0 skipped, local Postgres), SQL 3277, lint, typecheck, build; e2e admin-two-step 11 passed, admin-flows, member-login and admin-a11y passed, admin-auth passed with one worker.
- Not checked: anything on hosted Supabase Auth or the live site. The owner's checks before the switch is turned on are listed in docs/database.md.
- lessons: pending (the entry goes into .crew/lessons.md in a small docs PR once that file is on main)
