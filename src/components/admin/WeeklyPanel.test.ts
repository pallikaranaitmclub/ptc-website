import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import type { WeeklyPanel as Panel } from "@/lib/weekly/admin-panel";
import { WeeklyPanel } from "./WeeklyPanel";

/** The dashboard's "This week": the send counts per message (sent, failed incl. stuck rows, in progress) and the last run. */

const email = { subject: "Roles open for Meeting #106", text: "Hello" };
const panel = (over: Partial<Panel> = {}): Panel => ({
  enabled: true,
  meeting: { id: "m106", number: 106, title: "Meeting #106", theme: null, startsAt: "2027-01-03T10:30:00.000Z", endsAt: null, status: "published", roleBooking: "site", venueOverride: null, agendaPlan: null },
  today: "roles_open",
  lastRun: null,
  counts: [],
  messages: [{ message: "roles_open", label: "Roles open", sendsOn: "28 Dec 2026", recipients: 30, whatsapp: "*Roles open*", email }],
  previewFor: () => email,
  ...over,
});
const text = (p: Panel) => renderToStaticMarkup(createElement(WeeklyPanel, { panel: p, testAction: async () => IDLE })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("WeeklyPanel", () => {
  it("shows sent, failed (to be tried again) and sending counts for each message", () => {
    const t = text(panel({ counts: [{ message: "roles_open", sent: 25, failed: 3, sending: 2 }] }));
    expect(t).toContain("Sent so far: 25. Failed: 3 (tried again at the next run). Sending now: 2.");
  });

  it("leaves out the zero failed and sending parts", () => {
    expect(text(panel({ counts: [{ message: "roles_open", sent: 25, failed: 0, sending: 0 }] }))).toContain("Sent so far: 25.");
    expect(text(panel({ counts: [{ message: "roles_open", sent: 25, failed: 0, sending: 0 }] }))).not.toContain("Failed");
  });

  it("names a run that stopped at its time budget", () => {
    const t = text(panel({ lastRun: { ranAt: "2026-12-28T13:00:40.000Z", outcome: "partial", meetingNumber: 106, message: "roles_open", sent: 40, failed: 0, codes: ["out_of_time"] } }));
    expect(t).toContain("Ran out of time; the rest go at the next run");
  });
});
