import { describe, expect, it } from "vitest";
import type { MeetingRoleDoorRow } from "@/lib/forms/backend/types";
import { meetingWhen, roleBoard, rolesShareUrl, roleStatus, syncedText, t360AgendaUrl } from "./board";

const UUID = "0f1e2d3c-4b5a-4968-8776-655443322110";
const GOOD = `https://app.t360.in/weblogin/pallikaranai-toastmasters-club/agenda/1234/${UUID}`;

const row = (over: Partial<MeetingRoleDoorRow> = {}): MeetingRoleDoorRow => ({
  role_name: "Timer",
  classification: null,
  status: "open",
  display_name: null,
  agenda_url: GOOD,
  last_synced_at: "2026-12-02T02:30:00.000Z",
  ...over,
});

describe("t360AgendaUrl (AC5)", () => {
  it("accepts the club's T360 agenda page", () => {
    expect(t360AgendaUrl(GOOD)).toBe(GOOD);
    expect(t360AgendaUrl(`https://app.t360.in/weblogin/pallikaranai-toastmasters-club/agenda/7/${UUID}`)).toBe(
      `https://app.t360.in/weblogin/pallikaranai-toastmasters-club/agenda/7/${UUID}`,
    );
  });

  it.each([
    ["no link", null],
    ["empty", ""],
    ["http, not https", GOOD.replace("https:", "http:")],
    ["another host", GOOD.replace("app.t360.in", "app.t360.in.example.com")],
    ["a look-alike host", GOOD.replace("app.t360.in", "app-t360.in")],
    ["another club", GOOD.replace("pallikaranai-toastmasters-club", "another-club")],
    ["a seven digit number", GOOD.replace("/1234/", "/1234567/")],
    ["no number", GOOD.replace("/1234/", "//")],
    ["upper case uuid", GOOD.replace(UUID, UUID.toUpperCase())],
    ["short uuid", GOOD.slice(0, -1)],
    ["a query", `${GOOD}?next=https://example.com`],
    ["a fragment", `${GOOD}#x`],
    ["a trailing slash", `${GOOD}/`],
    ["a path after", `${GOOD}/edit`],
    ["user info", GOOD.replace("https://", "https://someone@")],
    ["a line break", `${GOOD}\n`],
    ["javascript", `javascript:alert(1)//${GOOD}`],
  ])("refuses %s", (_label, url) => {
    expect(t360AgendaUrl(url)).toBeNull();
  });
});

describe("roleStatus (AC3)", () => {
  it("an open role says Open", () => {
    expect(roleStatus({ status: "open", display_name: null })).toEqual({ kind: "open", text: "Open" });
  });

  it("a booked role shows the site name the door allowed, else Booked", () => {
    expect(roleStatus({ status: "booked", display_name: "Kavin Example" })).toEqual({ kind: "named", text: "Kavin Example" });
    expect(roleStatus({ status: "booked", display_name: null })).toEqual({ kind: "booked", text: "Booked" });
    expect(roleStatus({ status: "booked", display_name: "  \n " })).toEqual({ kind: "booked", text: "Booked" });
  });

  it("an open role never shows a name, even if one is sent", () => {
    expect(roleStatus({ status: "open", display_name: "Kavin Example" })).toEqual({ kind: "open", text: "Open" });
  });

  it("a name is cleaned to one line", () => {
    expect(roleStatus({ status: "booked", display_name: " Kavin\n Example\u0007 " })).toEqual({ kind: "named", text: "Kavin Example" });
  });
});

describe("syncedText (AC4)", () => {
  const NOW = new Date("2026-12-02T05:30:00.000Z"); // 11:00 AM in India

  it("gives the time in India when the update was today in India", () => {
    expect(syncedText("2026-12-02T02:30:00.000Z", NOW)).toBe("From T360, updated 8:00 AM");
    // 12:05 AM on 2 Dec in India is still today there, though it was 1 Dec in UTC
    expect(syncedText("2026-12-01T18:35:00.000Z", NOW)).toBe("From T360, updated 12:05 AM");
  });

  it("adds the date when the update was on an earlier day in India", () => {
    expect(syncedText("2026-12-01T14:30:00.000Z", NOW)).toBe("From T360, updated 8:00 PM, 1 Dec 2026");
  });

  it("says only where the roles come from when there has been no good update", () => {
    expect(syncedText(null, NOW)).toBe("From T360");
  });
});

describe("roleBoard (AC1, AC7)", () => {
  const rows = [
    row({ role_name: "General Evaluator" }),
    row({ role_name: "Toastmaster of the Day", status: "booked", display_name: "Kavin Example" }),
    row({ role_name: "Table Topics Speaker 2" }),
    row({ role_name: "Table Topics Speaker 1", status: "booked" }),
    row({ role_name: "Timer", status: "booked" }),
  ];

  it("is shown for an upcoming meeting with roles: groups, the T360 link and the update time", () => {
    const board = roleBoard({ upcoming: true, rows });
    expect(board).not.toBeNull();
    expect(board!.groups.map((g) => [g.label, g.roles.map((r) => `${r.role_name}: ${roleStatus(r).text}`)])).toEqual([
      ["Key roles", ["Toastmaster of the Day: Kavin Example", "General Evaluator: Open"]],
      ["TAG and support", ["Timer: Booked"]],
      ["Other roles", ["Table Topics Speaker 1: Booked"]],
    ]);
    expect(board!.agendaUrl).toBe(GOOD);
    expect(board!.lastSyncedAt).toBe("2026-12-02T02:30:00.000Z");
    expect(board!.roles).toBe(rows);
  });

  it("is not shown for a meeting that is over", () => {
    expect(roleBoard({ upcoming: false, rows })).toBeNull();
  });

  it("is not shown without roles, or when every role is a hidden extra", () => {
    expect(roleBoard({ upcoming: true, rows: [] })).toBeNull();
    expect(roleBoard({ upcoming: true, rows: [row({ role_name: "Table Topics Speaker 3" }), row({ role_name: "Listener" })] })).toBeNull();
  });

  it("has no T360 link when the link is not the club's T360 agenda page", () => {
    expect(roleBoard({ upcoming: true, rows: rows.map((r) => ({ ...r, agenda_url: "https://example.com/agenda" })) })!.agendaUrl).toBeNull();
    expect(roleBoard({ upcoming: true, rows: rows.map((r) => ({ ...r, agenda_url: null })) })!.agendaUrl).toBeNull();
  });

  it("takes the newest update time the rows carry", () => {
    const mixed = [row({ last_synced_at: null }), row({ role_name: "Grammarian", last_synced_at: "2026-12-02T02:30:00.000Z" })];
    expect(roleBoard({ upcoming: true, rows: mixed })!.lastSyncedAt).toBe("2026-12-02T02:30:00.000Z");
    expect(roleBoard({ upcoming: true, rows: [row({ last_synced_at: null })] })!.lastSyncedAt).toBeNull();
  });
});

describe("rolesShareUrl (AC6)", () => {
  const meeting = { number: 104, startsAt: "2026-12-06T10:30:00.000Z", endsAt: "2026-12-06T12:30:00.000Z" };
  const rows = [
    row({ role_name: "General Evaluator" }),
    row({ role_name: "Toastmaster of the Day", status: "booked", display_name: "Kavin Example" }),
    row({ role_name: "Table Topics Speaker 2" }),
  ];

  it("is an api.whatsapp.com share link with the roles call for the meeting as the page shows it", () => {
    const url = rolesShareUrl({ meeting, pageUrl: "https://example.org/meetings/104", roles: rows });
    expect(url.startsWith("https://api.whatsapp.com/send?text=")).toBe(true);
    const text = decodeURIComponent(url.slice("https://api.whatsapp.com/send?text=".length));
    expect(text).toBe(
      [
        "🎤 *Roles open for Meeting #104*",
        "📅 Sunday, 6 December 2026, 4:00 PM to 6:00 PM",
        "",
        "*Key roles*",
        "• General Evaluator",
        "",
        "👉 Book your role in T360. Details: https://example.org/meetings/104",
      ].join("\n"),
    );
    expect(text).not.toContain("Kavin Example");
    expect(text).not.toContain("Table Topics Speaker 2");
  });

  it("says all roles are booked when none is open", () => {
    const url = rolesShareUrl({ meeting, pageUrl: "https://example.org/meetings/104", roles: [rows[1]] });
    expect(decodeURIComponent(url)).toContain("All roles are booked for Meeting #104");
  });
});

describe("meetingWhen", () => {
  it("is the date and the time range in India, as the meeting page shows them", () => {
    expect(meetingWhen({ startsAt: "2026-12-13T10:15:00.000Z", endsAt: "2026-12-13T12:30:00.000Z" })).toBe("Sunday, 13 December 2026, 3:45 PM to 6:00 PM");
  });
});
