import { describe, expect, it } from "vitest";
import {
  checkGuestbookEntry,
  checkRsvp,
  CELEBRATION_MESSAGES,
  GUESTBOOK_LIMITS,
  RELATION_OPTIONS,
  rsvpThanks,
} from "./celebration-fields";
import { MESSAGES } from "./fields";

const validRsvp = {
  full_name: "Meena Test",
  phone: "90000 00003",
  email: "",
  attendee_type: "guest",
  party_size: "3",
  consent: "yes",
};

describe("RSVP checks (H3, H4)", () => {
  it("accepts a valid RSVP and normalises it for the door", () => {
    expect(checkRsvp(validRsvp)).toEqual({
      ok: true,
      value: { full_name: "Meena Test", phone: "+91 90000 00003", email: null, attendee_type: "guest", party_size: 3, consent: true },
    });
  });

  it("uses the /visit phone rules", () => {
    expect(checkRsvp({ ...validRsvp, phone: "+1 202 555 0100" })).toEqual({ ok: false, errors: { phone: MESSAGES.phoneInvalid } });
    expect(checkRsvp({ ...validRsvp, phone: "" })).toEqual({ ok: false, errors: { phone: MESSAGES.phoneRequired } });
  });

  it.each(["0", "11", "2.5", "", "ten", "-1"])("refuses party size %j", (party_size) => {
    expect(checkRsvp({ ...validRsvp, party_size })).toEqual({ ok: false, errors: { party_size: CELEBRATION_MESSAGES.partySize } });
  });

  it.each(["1", "10"])("accepts party size %s", (party_size) => {
    expect(checkRsvp({ ...validRsvp, party_size }).ok).toBe(true);
  });

  it("reports every problem at once", () => {
    expect(checkRsvp({ full_name: " ", phone: "12", email: "nope", attendee_type: "friend", party_size: "0", consent: "" })).toEqual({
      ok: false,
      errors: {
        full_name: MESSAGES.nameRequired,
        phone: MESSAGES.phoneInvalid,
        email: MESSAGES.emailInvalid,
        attendee_type: CELEBRATION_MESSAGES.attendeeType,
        party_size: CELEBRATION_MESSAGES.partySize,
        consent: CELEBRATION_MESSAGES.rsvpConsent,
      },
    });
  });

  it("thanks with the right number of places", () => {
    expect(rsvpThanks("Meena", 1)).toBe("Thank you, Meena. We have saved 1 place for the 100th Milestone Meeting.");
    expect(rsvpThanks("Meena", 3)).toBe("Thank you, Meena. We have saved 3 places for the 100th Milestone Meeting.");
  });
});

const validWish = { display_name: "Arul Test", relation: "Member", message: "Congratulations on 100 meetings!" };

describe("guestbook checks (H5)", () => {
  it("accepts a wish with or without a relation", () => {
    expect(checkGuestbookEntry(validWish)).toEqual({ ok: true, value: { display_name: "Arul Test", relation: "Member", message: validWish.message } });
    expect(checkGuestbookEntry({ ...validWish, relation: "" })).toMatchObject({ ok: true, value: { relation: null } });
  });

  it("offers exactly the five relations", () => {
    expect(RELATION_OPTIONS).toEqual(["Member", "Former member", "Guest", "Toastmaster from another club", "Family or friend"]);
    expect(checkGuestbookEntry({ ...validWish, relation: "Boss" })).toEqual({ ok: false, errors: { relation: MESSAGES.heardFrom } });
  });

  it("limits the wish to 300 characters, counting emoji once", () => {
    expect(GUESTBOOK_LIMITS.message).toBe(300);
    expect(checkGuestbookEntry({ ...validWish, message: "🎉".repeat(300) }).ok).toBe(true);
    expect(checkGuestbookEntry({ ...validWish, message: "a".repeat(301) })).toEqual({
      ok: false,
      errors: { message: CELEBRATION_MESSAGES.wishTooLong },
    });
  });

  it("keeps line breaks, Tamil and HTML exactly as typed", () => {
    const message = "வாழ்த்துகள்!\n<b>100</b> meetings 🎉";
    expect(checkGuestbookEntry({ ...validWish, message })).toMatchObject({ ok: true, value: { message } });
  });

  it("needs a name and a wish", () => {
    expect(checkGuestbookEntry({ display_name: "", relation: "", message: " " })).toEqual({
      ok: false,
      errors: { display_name: MESSAGES.nameRequired, message: CELEBRATION_MESSAGES.wishRequired },
    });
    expect(checkGuestbookEntry({ ...validWish, display_name: "a".repeat(101) })).toEqual({
      ok: false,
      errors: { display_name: MESSAGES.nameTooLong },
    });
  });
});
