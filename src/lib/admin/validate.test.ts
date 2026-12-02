import { describe, expect, it } from "vitest";
import { parseMeetingForm, parseNewPassword, parsePersonForm, parseSettingsForm, publicField, settingField } from "./validate";
import { SETTING_KEYS } from "@/lib/content/settings";

function form(values: Record<string, string | string[]>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) for (const one of [v].flat()) fd.append(k, one);
  return fd;
}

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

describe("parseSettingsForm (A7)", () => {
  const filled = () => {
    const values: Record<string, string> = {};
    for (const k of SETTING_KEYS) if (!k.optional) values[settingField(k.key)] = k.kind === "phone" ? "+91 90000 00055" : "Some text";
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

describe("parseNewPassword", () => {
  it("needs 8 characters and the same password twice", () => {
    expect(parseNewPassword(form({ password: "short", password_again: "short" })).ok).toBe(false);
    expect(parseNewPassword(form({ password: "long-enough", password_again: "different" })).ok).toBe(false);
    expect(parseNewPassword(form({ password: "long-enough", password_again: "long-enough" }))).toEqual({ ok: true, value: "long-enough" });
  });
});
