import { describe, expect, it } from "vitest";
import { LEADER_MESSAGE_MAX, OFFICER_NOTE_MAX, parseLeaderForm, parseMeetingForm, parseNewPassword, parseOfficerForm, parsePersonForm, parseSettingsForm, publicField, settingField } from "./validate";
import { SETTING_KEYS } from "@/lib/content/settings";

function form(values: Record<string, string | string[]>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) for (const one of [v].flat()) fd.append(k, one);
  return fd;
}

describe("parseMeetingForm agenda limits", () => {
  const base = { number: "105", date: "2026-12-20", start_time: "16:00", intent: "publish" };
  const rows = (n: number, row: { time?: string; item?: string; who?: string } = {}) => ({
    agenda_time: Array.from({ length: n }, () => row.time ?? "4:00 PM"),
    agenda_item: Array.from({ length: n }, (_, i) => row.item ?? `Segment ${i + 1}`),
    agenda_who: Array.from({ length: n }, () => row.who ?? "Test Leader"),
  });

  it("accepts 60 rows at the longest allowed text", () => {
    const r = parseMeetingForm(form({ ...base, ...rows(60, { time: "t".repeat(20), item: "s".repeat(120), who: "w".repeat(120) }) }));
    expect(r.ok && r.value.meeting.agenda).toHaveLength(60);
  });

  it("refuses more than 60 rows", () => {
    const r = parseMeetingForm(form({ ...base, ...rows(61) }));
    expect(!r.ok && r.fieldErrors.agenda).toBe("Keep the agenda to 60 rows or fewer.");
  });

  it("refuses more than 60 rows even when sent without blank-row padding", () => {
    // blank rows do not count, but a flood of filled rows is refused
    const r = parseMeetingForm(form({ ...base, ...rows(5000) }));
    expect(r.ok).toBe(false);
  });

  it.each([
    ["time", { time: "t".repeat(21) }, "Agenda row 1: keep the time to 20 characters or fewer."],
    ["segment", { item: "s".repeat(121) }, "Agenda row 1: keep the segment to 120 characters or fewer."],
    ["who", { who: "w".repeat(121) }, "Agenda row 1: keep who leads it to 120 characters or fewer."],
  ])("caps the %s of each row", (_name, row, message) => {
    const r = parseMeetingForm(form({ ...base, ...rows(1, row) }));
    expect(!r.ok && r.fieldErrors.agenda).toBe(message);
  });
});

describe("parseMeetingForm (A5)", () => {
  it("reads a meeting typed in India time, with two agenda rows, as UTC", () => {
    const r = parseMeetingForm(
      form({
        number: "105",
        date: "2026-12-20",
        start_time: "16:00",
        end_time: "18:00",
        theme: "Test Theme",
        kind: "milestone",
        intent: "publish",
        agenda_time: ["4:00 PM", "4:10 PM", ""],
        agenda_item: ["Opening", "Table Topics", ""],
        agenda_who: ["Sergeant at Arms", "", ""],
      }),
    );
    expect(r.ok && r.value.meeting).toEqual({
      number: 105,
      title: "Meeting #105",
      theme: "Test Theme",
      startsAt: "2026-12-20T10:30:00.000Z",
      endsAt: "2026-12-20T12:30:00.000Z",
      status: "published",
      kind: "milestone",
      agenda: [
        { time: "4:00 PM", item: "Opening", who: "Sergeant at Arms" },
        { time: "4:10 PM", item: "Table Topics", who: "" },
      ],
      recap: null,
      venueOverride: null,
    });
  });

  it("saves a draft when the draft button is pressed", () => {
    const r = parseMeetingForm(form({ number: "7", date: "2026-12-20", start_time: "16:00", intent: "draft" }));
    expect(r.ok && r.value.meeting.status).toBe("draft");
  });

  it("explains missing or wrong fields in plain words", () => {
    const r = parseMeetingForm(form({ number: "x", date: "", start_time: "16:00", end_time: "15:00", agenda_item: [""], agenda_time: ["4 PM"], agenda_who: [""] }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.fieldErrors.number).toMatch(/meeting number/);
      expect(r.fieldErrors.date).toMatch(/date/);
      expect(r.fieldErrors.agenda).toMatch(/row 1/);
    }
    const late = parseMeetingForm(form({ number: "5", date: "2026-12-20", start_time: "16:00", end_time: "15:00" }));
    expect(!late.ok && late.fieldErrors.end_time).toMatch(/after the start/);
  });

  it("refuses the same chief guest twice", () => {
    const id = "11111111-0000-4000-8000-000000000001";
    const r = parseMeetingForm(form({ number: "5", date: "2026-12-20", start_time: "16:00", guest_person: [id, id], guest_role: ["Chief Guest", ""] }));
    expect(!r.ok && r.fieldErrors.guests).toMatch(/only once/);
  });
});

describe("parsePersonForm (A6)", () => {
  it("every consent switch is off unless ticked", () => {
    const r = parsePersonForm(form({ full_name: "Test Person", kind: "member", phone: "+91 90000 00001" }));
    expect(r.ok && r.value).toMatchObject({ consentProfile: false, consentPhoto: false, consentPhone: false, consentEmail: false });
    const on = parsePersonForm(form({ full_name: "Test Person", kind: "member", consent_profile: "on", consent_phone: "on" }));
    expect(on.ok && [on.value.consentProfile, on.value.consentPhone, on.value.consentEmail]).toEqual([true, true, false]);
  });
  it("checks the name, phone and email", () => {
    const r = parsePersonForm(form({ full_name: "", kind: "member", phone: "abc", email: "not-an-email" }));
    expect(!r.ok && Object.keys(r.fieldErrors).sort()).toEqual(["email", "full_name", "phone"]);
  });
});

describe("parsePersonForm: Name in T360 (AC9)", () => {
  const base = { full_name: "Test Person", kind: "member" };

  it("is optional: empty or spaces only is no name", () => {
    expect(parsePersonForm(form(base))).toMatchObject({ ok: true, value: { t360Name: null } });
    expect(parsePersonForm(form({ ...base, t360_name: "   " }))).toMatchObject({ ok: true, value: { t360Name: null } });
  });

  it("is trimmed and kept as typed otherwise (matching ignores case and extra spaces in the database)", () => {
    expect(parsePersonForm(form({ ...base, t360_name: "  Invented  T360 Name  " }))).toMatchObject({ ok: true, value: { t360Name: "Invented  T360 Name" } });
  });

  it("takes 100 characters, refuses 101", () => {
    expect(parsePersonForm(form({ ...base, t360_name: "é".repeat(100) })).ok).toBe(true);
    const r = parsePersonForm(form({ ...base, t360_name: "n".repeat(101) }));
    expect(!r.ok && r.fieldErrors).toEqual({ t360_name: "Keep the name in T360 to 100 characters or fewer." });
  });

  it.each(["Two\nLines", "Tab\there", "Bell\u0007", "Del\u007f", "C1\u0085", "Bidi\u202eemaN", "Zero\u200bwidth", "Isolate\u2066d\u2069", "Mark\u200f"])("refuses control and format characters: %j", (name) => {
    const r = parsePersonForm(form({ ...base, t360_name: name }));
    expect(!r.ok && r.fieldErrors.t360_name).toBe("Write the name in T360 on one line, without special characters.");
  });
});

describe("parseSettingsForm (A7)", () => {
  const filled = () => {
    const values: Record<string, string> = {};
    for (const k of SETTING_KEYS) if (!k.optional && k.kind !== "switch") values[settingField(k.key)] = k.kind === "phone" ? "+91 90000 00055" : "Some text";
    return values;
  };
  it("saves every key, public except the contact phone when its switch is off", () => {
    const r = parseSettingsForm(form(filled()));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.map((x) => x.key)).toEqual(SETTING_KEYS.map((k) => k.key));
      expect(r.value.find((x) => x.key === "contact.phone")?.isPublic).toBe(false);
      expect(r.value.find((x) => x.key === "venue.name")?.isPublic).toBe(true);
    }
    const on = parseSettingsForm(form({ ...filled(), [publicField("contact.phone")]: "on" }));
    expect(on.ok && on.value.find((x) => x.key === "contact.phone")?.isPublic).toBe(true);
  });
  it("refuses a phone without digits and a link that is not https", () => {
    const r = parseSettingsForm(form({ ...filled(), [settingField("contact.phone")]: "call me", [settingField("social.facebook")]: "http://example.com" }));
    expect(!r.ok && Object.keys(r.fieldErrors).sort()).toEqual([settingField("contact.phone"), settingField("social.facebook")].sort());
  });
});

describe("parseSettingsForm: the President's message (president.*)", () => {
  const filled = () => {
    const values: Record<string, string> = {};
    for (const k of SETTING_KEYS) if (!k.optional && k.kind !== "switch") values[settingField(k.key)] = k.kind === "phone" ? "+91 90000 00055" : "Some text";
    return values;
  };
  const row = (r: ReturnType<typeof parseSettingsForm>, key: string) => (r.ok ? r.value.find((x) => x.key === key) : undefined);
  const MESSAGE = "First line.\r\nSecond line.\r\n\r\nA new paragraph.";

  it("keeps the message's line breaks, and the message and name stay private until the consent switch is on", () => {
    const off = parseSettingsForm(form({ ...filled(), [settingField("president.message")]: MESSAGE, [settingField("president.name")]: "Test President" }));
    expect(off.ok).toBe(true);
    expect(row(off, "president.message")).toEqual({ key: "president.message", value: "First line.\nSecond line.\n\nA new paragraph.", isPublic: false });
    expect(row(off, "president.name")).toEqual({ key: "president.name", value: "Test President", isPublic: false });
    expect(row(off, "president.consent")).toEqual({ key: "president.consent", value: false, isPublic: true });

    const on = parseSettingsForm(
      form({ ...filled(), [settingField("president.message")]: MESSAGE, [settingField("president.name")]: "Test President", [settingField("president.consent")]: "on" }),
    );
    expect(row(on, "president.message")?.isPublic).toBe(true);
    expect(row(on, "president.name")?.isPublic).toBe(true);
    expect(row(on, "president.consent")).toEqual({ key: "president.consent", value: true, isPublic: true });
  });

  it("can be cleared: an empty message and name are saved as empty", () => {
    const r = parseSettingsForm(form({ ...filled(), [settingField("president.consent")]: "on" }));
    expect(r.ok).toBe(true);
    expect(row(r, "president.message")?.value).toBe("");
    expect(row(r, "president.name")?.value).toBe("");
  });

  it("allows 800 characters in the message and 100 in the name, and no more", () => {
    const ok = parseSettingsForm(form({ ...filled(), [settingField("president.message")]: "m".repeat(800), [settingField("president.name")]: "n".repeat(100) }));
    expect(ok.ok).toBe(true);
    const long = parseSettingsForm(form({ ...filled(), [settingField("president.message")]: "m".repeat(801), [settingField("president.name")]: "n".repeat(101) }));
    expect(!long.ok && long.fieldErrors).toEqual({
      [settingField("president.message")]: "Keep this to 800 characters or fewer.",
      [settingField("president.name")]: "Keep this to 100 characters or fewer.",
    });
  });

  it("labels the consent switch with the agreed words", () => {
    expect(SETTING_KEYS.find((k) => k.key === "president.consent")?.label).toBe(
      "The President agreed to this message, name and photo being on the website",
    );
  });
});

describe("parseNewPassword", () => {
  it("needs 10 characters (what Supabase Auth asks for) and the same password twice", () => {
    expect(parseNewPassword(form({ password: "nine-char", password_again: "nine-char" })).ok).toBe(false);
    expect(parseNewPassword(form({ password: "short", password_again: "short" })).ok).toBe(false);
    expect(parseNewPassword(form({ password: "long-enough", password_again: "different" })).ok).toBe(false);
    expect(parseNewPassword(form({ password: "long-enough", password_again: "long-enough" }))).toEqual({ ok: true, value: "long-enough" });
  });
});

describe("leaders' messages and officer notes (L3)", () => {
  const base = { number: "105", date: "2026-12-20", start_time: "16:00", intent: "publish" };
  const A = "11111111-0000-4000-8000-000000000001";
  const B = "11111111-0000-4000-8000-000000000002";

  it("reads each chief guest's message in the guest's row: line breaks kept, Windows line ends made plain, empty means none", () => {
    const r = parseMeetingForm(
      form({ ...base, guest_person: [A, B], guest_role: ["District Director", ""], guest_message: ["  First line\r\nSecond line  ", "   "] }),
    );
    expect(r.ok && r.value.guests).toEqual([
      { personId: A, roleLabel: "District Director", message: "First line\nSecond line" },
      { personId: B, roleLabel: "Chief Guest", message: null },
    ]);
  });

  it("allows 1000 characters (emoji count as one) and refuses 1001, naming the guest", () => {
    const ok = parseMeetingForm(form({ ...base, guest_person: [A], guest_role: [""], guest_message: ["🎉".repeat(1000)] }));
    expect(ok.ok).toBe(true);
    const long = parseMeetingForm(form({ ...base, guest_person: [A], guest_role: [""], guest_message: ["m".repeat(1001)] }));
    expect(!long.ok && long.fieldErrors.guests).toBe("Chief guest 1: keep the message to 1000 characters or fewer.");
    expect(LEADER_MESSAGE_MAX).toBe(1000);
  });

  it("a form without message boxes (an older page) keeps working with no messages", () => {
    const r = parseMeetingForm(form({ ...base, guest_person: [A], guest_role: ["Chief Guest"] }));
    expect(r.ok && r.value.guests).toEqual([{ personId: A, roleLabel: "Chief Guest", message: null }]);
  });

  it("reads the officer's note: optional, line breaks kept, 400 characters at most", () => {
    const officer = { term_label: "2026-27", role: "President", person_id: A, sort_order: "" };
    const r = parseOfficerForm(form({ ...officer, note: " Line one\r\nLine two " }));
    expect(r.ok && r.value).toEqual({ personId: A, role: "President", termLabel: "2026-27", sortOrder: 0, note: "Line one\nLine two" });
    const none = parseOfficerForm(form(officer));
    expect(none.ok && none.value.note).toBeNull();
    expect(parseOfficerForm(form({ ...officer, note: "n".repeat(400) })).ok).toBe(true);
    const long = parseOfficerForm(form({ ...officer, note: "n".repeat(401) }));
    expect(!long.ok && long.fieldErrors.note).toBe("Keep the note to 400 characters or fewer.");
    expect(OFFICER_NOTE_MAX).toBe(400);
  });

  it("takes a program year or a half-year term, and explains anything else", () => {
    const officer = { role: "President", person_id: A, sort_order: "" };
    for (const term of ["2026-27", "2026-07", "2027-01"]) {
      const r = parseOfficerForm(form({ ...officer, term_label: term }));
      expect(r.ok && r.value.termLabel, term).toBe(term);
    }
    for (const term of ["2026-28", "2027-02", "Jan 2027", ""]) {
      const bad = parseOfficerForm(form({ ...officer, term_label: term }));
      expect(!bad.ok && bad.fieldErrors.term_label, term).toBe("Write the term like 2026-27, or 2027-01 for a term that starts in January 2027.");
    }
  });

  it("reads a new leader added from the meeting screen: a name and a role", () => {
    const r = parseLeaderForm(form({ meeting_id: A, full_name: "  New Leader Test ", role_label: " District Director " }));
    expect(r).toEqual({ ok: true, value: { meetingId: A, fullName: "New Leader Test", roleLabel: "District Director" } });
    const blankRole = parseLeaderForm(form({ meeting_id: A, full_name: "New Leader Test", role_label: "" }));
    expect(blankRole.ok && blankRole.value.roleLabel).toBe("Chief Guest");
    const bad = parseLeaderForm(form({ meeting_id: "x", full_name: "", role_label: "r".repeat(101) }));
    expect(!bad.ok && bad.fieldErrors).toEqual({
      meeting_id: "That meeting was not found. Please reload the page.",
      leader_name: "Enter the leader's full name.",
      leader_role: "Keep the role to 100 characters or fewer.",
    });
    const longName = parseLeaderForm(form({ meeting_id: A, full_name: "n".repeat(101), role_label: "" }));
    expect(!longName.ok && longName.fieldErrors.leader_name).toBe("Keep the name to 100 characters or fewer.");
  });
});
