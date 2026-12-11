import { describe, expect, it } from "vitest";
import {
  adminRoleGroups,
  latestScheduledRun,
  matchT360,
  openRolesLine,
  roleStatusText,
  syncHealth,
  syncStatusNotice,
  t360WithoutSiteMeetingLine,
  t360WithoutSiteMeeting,
  timeAgo,
} from "./role-board";
import { T360_AGENDA_URL } from "@/lib/roles/board";
import * as roleBoardModule from "./role-board";
import type { AdminMeetingRole, T360Meeting, T360SyncSummary } from "./types";

const T1 = "aaaaaaaa-0000-4000-8000-000000000001";
const T2 = "aaaaaaaa-0000-4000-8000-000000000002";
const T3 = "aaaaaaaa-0000-4000-8000-000000000003";

const t360 = (t360MeetingId: string, meetingDate: string, number: number | null = null): T360Meeting => ({
  t360MeetingId,
  meetingDate,
  number,
  startTime: "16:00:00",
  endTime: "18:00:00",
  agendaUrl: null,
});

let n = 0;
const role = (roleName: string, status: "open" | "booked" = "open", t360Name: string | null = null, personId: string | null = null): AdminMeetingRole => ({
  id: `bbbbbbbb-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  t360RoleId: `cccccccc-0000-4000-8000-${String(n).padStart(12, "0")}`,
  t360MeetingId: T1,
  roleName,
  classification: null,
  status,
  t360Name,
  personId,
  personName: personId ? "Linked Person Test" : null,
});

describe("matchT360: a site meeting and T360 meetings meet on the India date (spec decision 4)", () => {
  it("matches the T360 meeting on the site meeting's India date", () => {
    // 4:00 PM India on Sunday 20 Dec is 10:30 UTC the same day
    expect(matchT360("2026-12-20T10:30:00.000Z", [t360(T1, "2026-12-13"), t360(T2, "2026-12-20")])).toEqual({ kind: "one", meeting: t360(T2, "2026-12-20") });
  });

  it("uses the India date, not the UTC date", () => {
    // 2:00 AM India on 21 Dec is still 20 Dec in UTC
    expect(matchT360("2026-12-20T20:30:00.000Z", [t360(T1, "2026-12-20"), t360(T2, "2026-12-21")])).toMatchObject({ kind: "one", meeting: { t360MeetingId: T2 } });
  });

  it("no T360 meeting that day, and two T360 meetings that day (the public board then shows nothing either)", () => {
    expect(matchT360("2026-12-20T10:30:00.000Z", [t360(T1, "2026-12-13")])).toEqual({ kind: "none" });
    expect(matchT360("2026-12-20T10:30:00.000Z", [t360(T1, "2026-12-20"), t360(T2, "2026-12-20")])).toEqual({ kind: "several", count: 2 });
  });
});

describe("t360WithoutSiteMeeting (scenario 7)", () => {
  const now = new Date("2026-12-11T05:30:00.000Z"); // Friday 11 Dec, 11:00 AM India

  it("lists upcoming T360 meetings with no published site meeting on that India date, soonest first", () => {
    const site = [{ startsAt: "2026-12-13T10:30:00.000Z", status: "published" as const }, { startsAt: "2026-12-20T10:30:00.000Z", status: "published" as const }];
    const list = [t360(T3, "2027-01-03"), t360(T1, "2026-12-27"), t360(T2, "2026-12-20")];
    expect(t360WithoutSiteMeeting(list, site, now).map((m) => [m.t360MeetingId, m.siteDraft])).toEqual([
      [T1, false],
      [T3, false],
    ]);
  });

  it("flags a date whose only site meeting is a draft; a published meeting that day covers it", () => {
    const draft20 = { startsAt: "2026-12-20T10:30:00.000Z", status: "draft" as const };
    const published20 = { startsAt: "2026-12-20T11:30:00.000Z", status: "published" as const };
    expect(t360WithoutSiteMeeting([t360(T2, "2026-12-20")], [draft20], now)).toEqual([{ ...t360(T2, "2026-12-20"), siteDraft: true }]);
    expect(t360WithoutSiteMeeting([t360(T2, "2026-12-20")], [draft20, published20], now)).toEqual([]);
  });

  it("counts today as upcoming and leaves out earlier dates", () => {
    const list = [t360(T1, "2026-12-10"), t360(T2, "2026-12-11")];
    expect(t360WithoutSiteMeeting(list, [], now).map((m) => m.t360MeetingId)).toEqual([T2]);
  });

  it("today is the India date: 11 PM India on 11 Dec is 17:30 UTC", () => {
    expect(t360WithoutSiteMeeting([t360(T1, "2026-12-11")], [], new Date("2026-12-11T18:29:00.000Z"))).toHaveLength(1);
    expect(t360WithoutSiteMeeting([t360(T1, "2026-12-11")], [], new Date("2026-12-11T18:30:00.000Z"))).toHaveLength(0);
  });
});

describe("openRolesLine (AC8)", () => {
  it("counts open main roles out of the main roles T360 has; extras never count", () => {
    const roles = [
      role("Toastmaster of the Day", "booked", "Booked Member Test"),
      role("General Evaluator"),
      role("Timer"),
      role("Table Topics Speaker 3"),
      role("Listener", "booked", "Other Member Test"),
    ];
    expect(openRolesLine(roles)).toBe("Open roles: 2 of 3");
  });

  it("says when T360 has no main roles", () => {
    expect(openRolesLine([role("Listener")])).toBe("No main roles in T360 yet");
  });
});

describe("adminRoleGroups: every role, in the board's group order (AC8)", () => {
  it("keeps open extras that the public board hides, and keeps each role's own status and names", () => {
    const tts = role("Table Topics Speaker 3");
    const timer = role("Timer");
    const tmod = role("Toastmaster of the Day", "booked", "Raw T360 Name Test", "dddddddd-0000-4000-8000-000000000001");
    const ps2 = role("Prepared Speaker 2", "booked", "Unlinked Name Test");
    const ps1 = role("Prepared Speaker 1");
    const groups = adminRoleGroups([tts, timer, ps2, tmod, ps1]);
    expect(groups.map((g) => [g.label, g.roles.map((r) => r.id)])).toEqual([
      ["Key roles", [tmod.id]],
      ["Speakers", [ps1.id, ps2.id]],
      ["TAG and support", [timer.id]],
      ["Other roles", [tts.id]],
    ]);
    expect(groups[0].roles[0]).toEqual(tmod);
    expect(groups[3].roles[0].status).toBe("open");
  });

  it("is empty with no roles", () => {
    expect(adminRoleGroups([])).toEqual([]);
  });
});

describe("latestScheduledRun: 8, 11 AM, 2, 5, 8 PM India time (AC11)", () => {
  it.each([
    ["2026-12-11T05:30:00.000Z", "2026-12-11T05:30:00.000Z"], // 11:00 India exactly
    ["2026-12-11T05:29:59.000Z", "2026-12-11T02:30:00.000Z"], // 10:59:59 India -> 8:00
    ["2026-12-11T14:40:00.000Z", "2026-12-11T14:30:00.000Z"], // 8:10 PM India -> 8:00 PM
    ["2026-12-11T18:40:00.000Z", "2026-12-11T14:30:00.000Z"], // 00:10 India on 12 Dec -> 8:00 PM on 11 Dec
    ["2026-12-12T02:29:00.000Z", "2026-12-11T14:30:00.000Z"], // 7:59 AM India -> 8:00 PM the day before
    ["2026-12-12T02:30:00.000Z", "2026-12-12T02:30:00.000Z"], // 8:00 AM India
  ])("at %s the latest run was due at %s", (now, due) => {
    expect(latestScheduledRun(new Date(now)).toISOString()).toBe(due);
  });
});

describe("syncHealth (AC11, scenario 8)", () => {
  const ok = (lastOkAt: string | null, lastRanAt = lastOkAt ?? "2026-12-11T02:31:00.000Z"): T360SyncSummary => ({
    lastOkAt,
    lastRun: { ranAt: lastRanAt, outcome: lastOkAt === lastRanAt ? "ok" : "refused", errorCode: lastOkAt === lastRanAt ? null : "bad_agenda_url" },
    wrongSecretLastHour: 0,
  });

  it("no run ever: the sync is not switched on yet, so no warning", () => {
    expect(syncHealth(new Date("2026-12-11T05:30:00.000Z"), { lastOkAt: null, lastRun: null, wrongSecretLastHour: 0 })).toEqual({ state: "never" });
  });

  it("fine while the latest scheduled run is less than an hour late", () => {
    // 8:01 AM ok; now 11:59 AM: the 11:00 run is 59 minutes late, the 8:00 run is done
    expect(syncHealth(new Date("2026-12-11T06:29:00.000Z"), ok("2026-12-11T02:31:00.000Z"))).toEqual({ state: "ok", lastOkAt: "2026-12-11T02:31:00.000Z" });
  });

  it("exactly an hour late is not yet more than an hour late", () => {
    expect(syncHealth(new Date("2026-12-11T06:30:00.000Z"), ok("2026-12-11T02:31:00.000Z")).state).toBe("ok");
  });

  it("warns once the latest scheduled run is more than an hour late with no ok run since it", () => {
    expect(syncHealth(new Date("2026-12-11T06:30:01.000Z"), ok("2026-12-11T02:31:00.000Z"))).toEqual({
      state: "late",
      lastOkAt: "2026-12-11T02:31:00.000Z",
      dueAt: "2026-12-11T05:30:00.000Z",
    });
  });

  it("a refused run is not a successful one", () => {
    expect(syncHealth(new Date("2026-12-11T07:00:00.000Z"), ok("2026-12-11T02:31:00.000Z", "2026-12-11T05:31:00.000Z")).state).toBe("late");
  });

  it("an older due run with no ok run since it still warns while the newest is under an hour late (T360 down overnight)", () => {
    // last ok 8:01 PM yesterday, now 11:30 AM: the 8:00 AM run is long overdue
    expect(syncHealth(new Date("2026-12-11T06:00:00.000Z"), ok("2026-12-10T14:31:00.000Z"))).toEqual({
      state: "late",
      lastOkAt: "2026-12-10T14:31:00.000Z",
      dueAt: "2026-12-11T02:30:00.000Z",
    });
  });

  it("runs only ever refused: late, with no successful time", () => {
    expect(syncHealth(new Date("2026-12-11T07:00:00.000Z"), ok(null, "2026-12-11T05:31:00.000Z"))).toMatchObject({ state: "late", lastOkAt: null });
  });

  it("no warning overnight after the 8 PM run succeeded", () => {
    expect(syncHealth(new Date("2026-12-12T01:00:00.000Z"), ok("2026-12-11T14:31:00.000Z")).state).toBe("ok");
  });
});

describe("timeAgo", () => {
  const now = new Date("2026-12-11T05:30:00.000Z");
  it.each([
    ["2026-12-11T05:29:40.000Z", "just now"],
    ["2026-12-11T05:29:00.000Z", "1 minute ago"],
    ["2026-12-11T05:05:00.000Z", "25 minutes ago"],
    ["2026-12-11T04:30:00.000Z", "1 hour ago"],
    ["2026-12-10T20:30:00.000Z", "9 hours ago"],
    ["2026-12-09T06:00:00.000Z", "47 hours ago"],
    ["2026-12-09T05:30:00.000Z", "2 days ago"],
    ["2026-12-11T06:00:00.000Z", "just now"], // a clock a little ahead never says "in the future"
  ])("%s is %s", (iso, text) => {
    expect(timeAgo(iso, now)).toBe(text);
  });
});

describe("roleStatusText: what the admin roles panel says for each role (AC8)", () => {
  it("open, booked and linked, booked and not linked, booked with no name", () => {
    expect(roleStatusText(role("Timer"))).toBe("Open");
    expect(roleStatusText(role("Timer", "booked", "  Raw  T360 Name ", "dddddddd-0000-4000-8000-000000000001"))).toBe("Booked: Raw T360 Name (linked to Linked Person Test)");
    expect(roleStatusText(role("Timer", "booked", "Unlinked Name Test"))).toBe("Booked: Unlinked Name Test (not linked)");
    expect(roleStatusText(role("Timer", "booked"))).toBe("Booked (no name in T360, not linked)");
  });
});

describe("t360WithoutSiteMeetingLine (scenario 7)", () => {
  it("names the India date in words", () => {
    expect(t360WithoutSiteMeetingLine({ ...t360(T1, "2026-12-27"), siteDraft: false })).toBe("T360 has a meeting on Sunday, 27 December 2026 with no site meeting.");
  });

  it("says when the site meeting that day is only a draft", () => {
    expect(t360WithoutSiteMeetingLine({ ...t360(T1, "2026-12-27"), siteDraft: true })).toBe(
      "T360 has a meeting on Sunday, 27 December 2026, but the site meeting that day is a draft.",
    );
  });
});

describe("syncStatusNotice: the sync line on the admin screens (AC4 admin side, AC11)", () => {
  const now = new Date("2026-12-11T05:30:00.000Z"); // 11:00 AM India

  it("never run", () => {
    expect(syncStatusNotice(now, { lastOkAt: null, lastRun: null, wrongSecretLastHour: 0 })).toEqual({
      tone: "info",
      text: "No T360 update yet. Roles show here once the T360 sync is switched on.",
    });
  });

  it("on time", () => {
    expect(syncStatusNotice(now, { lastOkAt: "2026-12-11T02:31:00.000Z", lastRun: { ranAt: "2026-12-11T02:31:00.000Z", outcome: "ok", errorCode: null }, wrongSecretLastHour: 0 })).toEqual({
      tone: "info",
      text: "Last T360 update: Friday, 11 December 2026, 8:01 AM (2 hours ago).",
    });
  });

  it("late, with the last try's error code (scenario 8)", () => {
    const at = new Date("2026-12-11T11:31:00.000Z"); // 5:01 PM India; 2:00 PM run not done
    expect(
      syncStatusNotice(at, { lastOkAt: "2026-12-11T02:31:00.000Z", lastRun: { ranAt: "2026-12-11T08:31:00.000Z", outcome: "refused", errorCode: "bad_agenda_url" }, wrongSecretLastHour: 0 }),
    ).toEqual({
      tone: "error",
      text:
        "The T360 update is late: the one due at 2:00 PM on Friday, 11 December 2026 has not worked. Last T360 update: Friday, 11 December 2026, 8:01 AM (9 hours ago). The website keeps showing the roles from that update. The last try was refused (bad_agenda_url).",
    });
  });

  it("late with no successful update ever", () => {
    expect(syncStatusNotice(new Date("2026-12-11T07:00:00.000Z"), { lastOkAt: null, lastRun: { ranAt: "2026-12-11T05:31:00.000Z", outcome: "refused", errorCode: "no_roles" }, wrongSecretLastHour: 0 })).toEqual({
      tone: "error",
      text: "The T360 update is late: the one due at 11:00 AM on Friday, 11 December 2026 has not worked. No T360 update has worked yet. The last try was refused (no_roles).",
    });
  });

  it("wrong-secret calls alone never start the warning: with no real run the sync has not started", () => {
    expect(syncStatusNotice(now, { lastOkAt: null, lastRun: null, wrongSecretLastHour: 3 })).toEqual({
      tone: "info",
      text:
        "No T360 update yet. Roles show here once the T360 sync is switched on. 3 calls with a wrong secret in the last hour. Anyone with the website's public key can make these calls, so they are not by themselves a reason to change the sync secret.",
    });
  });

  it("names the wrong-secret calls of the last hour only when there are some, one or the logged most", () => {
    const summary = { lastOkAt: "2026-12-11T02:31:00.000Z", lastRun: { ranAt: "2026-12-11T02:31:00.000Z", outcome: "ok" as const, errorCode: null } };
    expect(syncStatusNotice(now, { ...summary, wrongSecretLastHour: 0 }).text).not.toContain("wrong secret");
    expect(syncStatusNotice(now, { ...summary, wrongSecretLastHour: 1 }).text).toContain(" 1 call with a wrong secret in the last hour.");
    expect(syncStatusNotice(now, { ...summary, wrongSecretLastHour: 30 }).text).toContain(" 30 or more calls with a wrong secret in the last hour.");
    expect(syncStatusNotice(now, { ...summary, wrongSecretLastHour: 1 }).tone).toBe("info");
  });
});

describe("T360_AGENDA_URL (one pattern, from src/lib/roles/board.ts)", () => {
  it("the admin module keeps no copy of its own", () => {
    expect(roleBoardModule).not.toHaveProperty("T360_AGENDA_URL");
  });

  it("is the club's T360 agenda page only", () => {
    expect(T360_AGENDA_URL.test(`https://app.t360.in/weblogin/pallikaranai-toastmasters-club/agenda/105/${T1}`)).toBe(true);
    expect(T360_AGENDA_URL.test(`https://app.t360.in/weblogin/another-club/agenda/105/${T1}`)).toBe(false);
    expect(T360_AGENDA_URL.test(`javascript:alert(1)//https://app.t360.in/weblogin/pallikaranai-toastmasters-club/agenda/105/${T1}`)).toBe(false);
  });
});
