# Build Crew lessons: PTC website

Written on 1 Jan 2027, after the fact. Sources: `.crew/STATE.md` and the commit messages. The PR texts were not read. What nobody wrote down at the time is marked "not recorded".
From here on, an entry is added before the last PR of a run is merged.
Slice scores are not given: blockers were not written down, and no workflow here runs the tests. Sizes are judged from the work.

## 2026-12-10 ptc-website first release: home, database, forms, 100th meeting, admin, public pages, gallery (size L, PRs #1 to #10)
Numbers: slices 7 in STATE's table before the launch, plus meeting photos by kind, blockers: not recorded, overridden: not recorded, review fix rounds 5 recorded, CI: none (on 7 Dec 831 unit, 174 browser and 691 database checks were run by hand), corrections after gate 2 (the times of the 100th meeting, 3 and 7 Dec), escapes 3 (the two texts in L5, and the WhatsApp channel setting). Live on 7 Dec 2026. The 24-hour and 72-hour checks were clean.
User verdict: not recorded.
- L1 [friction][Phase 5] On 2 Dec the migrations were applied to the live database while a Builder was still editing `supabase/`. The two matched by luck. Rule: apply to live only from a committed tree, with nobody working in `supabase/`. Scope: crew. Confidence: high. Severe: production database.
- L2 [friction][Phase 1] The hosting project was created when the repo held only a README. It got the wrong preset, and previews came up empty. The server region stayed at its default until 24 Dec (#35), while the database is in Mumbai. Rule: the first slice commits the hosting settings (framework, build command, region next to the database), then opens a preview page and checks the region. Scope: crew. Confidence: high.
- L3 [rework][Phase 3] Browser tests used the real date and broke when the calendar moved (3 and 7 Dec). They were then pinned to a test clock. Rule: an app that shows dates gets a test clock in its first slice. Scope: crew. Confidence: high.
- L4 [correction][Phase 0] The event's facts changed before the day: the end time twice, the start time once. After that the page read them from the meeting's own record. Rule: times, places, prices and numbers that the client may change come from the database or the settings from the first build. Scope: crew. Confidence: high.
- L5 [escape][Phase 4] Two texts on the 100th meeting page kept saying "to be announced" and "coming soon" after the facts and the photos were there (#8, and #15 the day after the event). Rule: every placeholder text gets a test for its filled state in the same slice. Scope: crew. Confidence: high.
- L6 [win][Phase 5b] Both follow-up checks after the launch were done and written down. One limit: this hosting plan keeps no history of past runtime errors. Rule: before a launch, decide where past errors can be read. Scope: crew. Confidence: high.
- L7 [friction][Phase 3] Early work was pushed as backup commits after a machine restart had lost some of it. Rule: push the work branch after every finished step. Scope: crew. Confidence: high.

## 2026-12-17 ptc-website role board, member login, photos, role booking, agenda, visitor stats, emails, guest invites (size L, PRs #11 to #27)
Numbers: PRs 16 merged (#17 was closed as a duplicate of #16), review fixes named in 4 (#11, #12, #18, #20), blockers: not recorded, CI: none, corrections after gate: not recorded, escapes 1 (L9).
User verdict: not recorded.
- L8 [win][Phase 4] The review of member login found that the new email-code sign-in also opened doors built for the old one: admin pages and password reset. Fixed before the merge (#18). Rule: when a second way to sign in is added, every existing guard is read again. Scope: crew. Confidence: high. Severe: admin access, caught before the merge.
- L9 [escape][Phase 3] The sync script was tested on made-up results. Real ones start with a notice line, so the first dry run refused every file (12 Dec, #16). Rule: save one real answer from an outside tool, with private data removed, and use it as the first fixture. Scope: crew. Confidence: high.
- L10 [friction][Phase 3] Two sessions fixed that fault at the same time (#16 and #17). Rule: look at the open PRs and branches first, and write in STATE who has it. Scope: crew. Confidence: medium.
- L11 [friction][Phase 5] The notes for #12 said two browser test files must pass before the merge. It was merged first, and they ran the next day (all passed). Rule: a check that must come before the merge is a gate. The PR stays a draft until its result is in the PR. Scope: crew. Confidence: high.
- L12 [rework][Phase 4] #27's guest form sent two new values to a database function that did not have them yet. Had the app gone live first, every guest registration would have failed. Caught before the merge. Rule: when a database function gains a parameter, one test runs the new app against the old function. Scope: crew. Confidence: high.
- L13 [win][Phase 3] Six contract test files run the same cases against the fake data layer and the real SQL functions. The SQL half is skipped when no local Postgres is running. Rule: keep this for every app that tests on a fake back end, and let the run before a merge fail when the SQL half is skipped. Scope: crew. Confidence: high.

## 2027-01-01 ptc-website meeting tools, recaps, birthdays, password login, reports, terms, flyers (size L, PRs #28 to #47)
Numbers: PRs 20, review fixes named in 3 (#28, #29, #31), blockers: not recorded, CI: none, corrections after gate 2 (the Timer's times taken out of voting, #29, and guest visits free with no count, #45), escapes 3 (#34, #35, #44).
User verdict: not recorded.
- L14 [win][Phase 4] The review of #28 found that a made-up cookie skipped the human check for guest voting. The cookie is now signed by the server. Rule: anything the browser sends back as proof is signed by the server or checked in the database. Scope: crew. Confidence: high.
- L15 [escape][Phase 4] `wa.me` links broke the emoji in shared text (#34). An earlier share link already used `api.whatsapp.com/send`. Rule: one helper builds every WhatsApp link, with a test that an emoji survives. Scope: crew. Confidence: high.
- L16 [escape][Phase 4] On a phone the open admin menu ran off the bottom of the screen and could not be scrolled (#44). Rule: when a menu gains an item, open it in a test on a short phone (375 by 667). Scope: crew. Confidence: high.
- L17 [friction][Phase 4] Most of these PRs name no review in their commit message, so nobody can tell later what was checked and by whom. Rule: every PR text says "Reviewed by" with the verdict, or says why there was none. A change to sign-in or personal data is never size S. Scope: crew. Confidence: high.
- L18 [friction][Phase 1] 46 PRs were merged with no workflow that runs the tests. Rule: a repo with tests gets a workflow (lint, type check, tests, build) on every PR, before its second slice. Scope: crew. Confidence: high.
- L19 [friction][Phase 7] No entry was written here in a month, and STATE stops at 14 Dec. Rule: a run is not closed until its entry is in this file, on the last PR's branch. Scope: crew. Confidence: high.
