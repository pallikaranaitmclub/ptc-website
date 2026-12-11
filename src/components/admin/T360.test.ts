import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AdminMeetingRole, T360Meeting, T360SyncSummary } from "@/lib/admin/types";
import { T360RolesPanel, T360SyncStatus } from "./T360";

/** AC8 and AC11 on the meeting screen: what the read-only "Roles from T360" panel and the sync line render. */

const T1 = "aaaaaaaa-0000-4000-8000-000000000001";
const meeting: T360Meeting = {
  t360MeetingId: T1,
  meetingDate: "2026-12-20",
  number: 105,
  startTime: "16:00:00",
  endTime: "18:00:00",
  agendaUrl: `https://app.t360.in/weblogin/pallikaranai-toastmasters-club/agenda/105/${T1}`,
};
let n = 0;
const role = (roleName: string, status: "open" | "booked", t360Name: string | null = null, personName: string | null = null): AdminMeetingRole => ({
  id: `bbbbbbbb-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  t360RoleId: `cccccccc-0000-4000-8000-${String(n).padStart(12, "0")}`,
  t360MeetingId: T1,
  roleName,
  classification: null,
  status,
  t360Name,
  personId: personName ? "dddddddd-0000-4000-8000-000000000001" : null,
  personName,
});
const now = new Date("2026-12-11T05:30:00.000Z");
const summary: T360SyncSummary = { lastOkAt: "2026-12-11T02:31:00.000Z", lastRun: { ranAt: "2026-12-11T02:31:00.000Z", outcome: "ok", errorCode: null }, wrongSecretLastHour: 0 };
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ");

describe("T360RolesPanel", () => {
  it("lists every role in board order with the raw T360 name and a not linked marker, the T360 link and the last update", () => {
    const html = renderToStaticMarkup(
      createElement(T360RolesPanel, {
        match: { kind: "one", meeting },
        roles: [
          role("Table Topics Speaker 3", "open"),
          role("Timer", "booked", "Unlinked <b>Name</b> Test"),
          role("Toastmaster of the Day", "booked", "Raw T360 Name Test", "Site Person Test"),
        ],
        summary,
        now,
      }),
    );
    const t = text(html);
    expect(t).toMatch(/Key roles Toastmaster of the Day Booked: Raw T360 Name Test \(linked to Site Person Test\) .*TAG and support Timer Booked: Unlinked <b>Name<\/b> Test \(not linked\) .*Other roles Table Topics Speaker 3 Open/);
    expect(html).not.toContain("<b>Name</b>"); // T360 text is text, never markup
    expect(html).toContain(`href="${meeting.agendaUrl}"`);
    // the link opens a new tab, and says so to screen readers
    expect(html).toMatch(/target="_blank"[^>]*>Open this meeting in T360<span class="sr-only"> \(opens in a new tab\)<\/span><\/a>/);
    expect(t).toContain("Last T360 update: Friday, 11 December 2026, 8:01 AM (2 hours ago).");
  });

  it("says when T360 has no meeting on the date, two meetings, or could not be read; never links a URL off T360", () => {
    expect(text(renderToStaticMarkup(createElement(T360RolesPanel, { match: { kind: "none" }, roles: [], summary, now })))).toContain("T360 has no meeting on this date yet");
    expect(text(renderToStaticMarkup(createElement(T360RolesPanel, { match: { kind: "several", count: 2 }, roles: [], summary, now })))).toContain("T360 has 2 meetings on this date");
    expect(text(renderToStaticMarkup(createElement(T360RolesPanel, { match: null, roles: [], summary: null, now })))).toContain("could not be read right now");
    const off = renderToStaticMarkup(createElement(T360RolesPanel, { match: { kind: "one", meeting: { ...meeting, agendaUrl: "https://evil.example/" } }, roles: [], summary, now }));
    expect(off).not.toContain("evil.example");
  });
});

describe("T360SyncStatus", () => {
  it("is an alert once the sync is late", () => {
    const html = renderToStaticMarkup(createElement(T360SyncStatus, { summary, now: new Date("2026-12-11T06:31:00.000Z") }));
    expect(html).toContain('role="alert"');
    expect(text(html)).toContain("The T360 update is late");
  });
});
