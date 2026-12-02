# Crew state: PTC website

Machine-readable checkpoint. Any new session reads this first.
Spec: "PTC Website: Spec and Page Map" (Claude Doc, owner Suresh).

## Phase
Build. Checkpoint 1 (spec) approved. Checkpoint 2 (home page design) waiting on Suresh: option A or B.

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
| Scaffold + home page (A and B options) | built, all gates green, awaiting design pick | wip/build-snapshot |
| Database schema, access rules, tests | built, security review fix round 1 done, 591 checks pass | wip/build-snapshot |
| Guest form, contact, privacy | planned, after checkpoint 2 | |
| 100th Milestone Meeting page + RSVP, guestbook | planned | |
| Admin core | planned | |
| Launch checks, checkpoint 3 | planned | |
| Wave 2 pages | planned | |

## Decisions log
See the spec's "Decisions needed" table. Club facts confirmed 2 Dec: venue Little Millennium Preschool,
contact TM Guru R (VPM) +91 91599 81834 with consent, page name "100th Milestone Meeting".

## Open questions
- Footer wording check inside the Brand Portal (Suresh).
- Agenda and chief guests for 13 Dec (Suresh).
- Domain name (Suresh, by 3 Dec).

## Must verify on hosted Supabase before production
- postgres role can create triggers on storage.objects.
- Migration role sees every storage.objects row (storage migration refuses otherwise).
- pg_cron can be enabled.
