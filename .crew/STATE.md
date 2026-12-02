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
| Slice | Status | Branch |
| --- | --- | --- |
| Scaffold + home page (option A) | done, all gates green | wip/build-snapshot |
| Database schema, access rules, tests | done, security review fix round 1, 591 checks | wip/build-snapshot |
| Guest form, contact, privacy | done, security + UX reviews, fix round 1 | wip/build-snapshot |
| 100th Milestone Meeting + RSVP, guestbook | done, review, fix round 1 | wip/build-snapshot |
| Admin core + public pages read the database | building | wip/build-snapshot |
| Supabase project setup + verify on hosted DB | waiting on Suresh (org + project) | |
| Launch checks, checkpoint 3 | planned | |
| Wave 2 pages (journey, FAQ, meetings, gallery, wall of fame, testimonials, newsletter, ExCom) | planned | |

Tests at c48a92d: 376 unit, 72 browser, 591 SQL checks.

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
