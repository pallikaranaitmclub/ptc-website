import { describe, expect, it } from "vitest";
import { checkContactMessage, checkGuestRegistration, firstName, LIMITS, MESSAGES, normaliseIndianMobile } from "./fields";

const SUNDAYS = ["2026-12-06", "2026-12-13"];
const validGuest = {
  full_name: "Kavya Test",
  phone: "+91 90000 00001",
  email: "",
  visit_date: "2026-12-06",
  heard_from: "",
  consent: "yes",
};

describe("guest registration checks (F3)", () => {
  it("accepts a valid guest and normalises the phone", () => {
    const r = checkGuestRegistration({ ...validGuest, phone: "9000000001" }, SUNDAYS);
    expect(r).toEqual({
      ok: true,
      value: { full_name: "Kavya Test", phone: "+91 90000 00001", email: null, visit_date: "2026-12-06", heard_from: null, consent: true, email_opt_in: false, invite_code: null },
    });
  });

  it("keeps a well-formed invite code from the link and the opt-in tick; anything else in by is dropped without an error", () => {
    const code = "0123456789abcdef";
    const ok = checkGuestRegistration({ ...validGuest, email: "kavya@example.com", by: code, email_opt_in: "on" }, SUNDAYS);
    expect(ok).toMatchObject({ ok: true, value: { invite_code: code, email_opt_in: true } });
    for (const by of ["0123456789ABCDEF", "x", "<script>", "0123456789abcdef0"]) {
      expect(checkGuestRegistration({ ...validGuest, by }, SUNDAYS)).toMatchObject({ ok: true, value: { invite_code: null } });
    }
  });

  it.each(["+91 90000 00001", "+919000000001", "91 90000-00001", "090000 00001", "(+91) 90000 00001"])("accepts %s", (phone) => {
    expect(normaliseIndianMobile(phone)).toBe("+91 90000 00001");
  });

  it.each(["12345", "+1 202 555 0100", "5000000001", "+91 90000 0000", "abc"])("rejects %s", (phone) => {
    expect(normaliseIndianMobile(phone)).toBeNull();
  });

  it("accepts Tamil text and emoji in the name", () => {
    const r = checkGuestRegistration({ ...validGuest, full_name: "கவியா 🎤 Test" }, SUNDAYS);
    expect(r.ok).toBe(true);
  });

  it("counts emoji as one character, like Postgres", () => {
    expect(checkGuestRegistration({ ...validGuest, full_name: "😀".repeat(LIMITS.name) }, SUNDAYS).ok).toBe(true);
    const over = checkGuestRegistration({ ...validGuest, full_name: "😀".repeat(LIMITS.name + 1) }, SUNDAYS);
    expect(over).toEqual({ ok: false, errors: { full_name: MESSAGES.nameTooLong } });
  });

  it("reports every problem at once", () => {
    const r = checkGuestRegistration(
      { full_name: "  ", phone: "12", email: "not-an-email", visit_date: "2026-12-07", heard_from: "TV", consent: "" },
      SUNDAYS,
    );
    expect(r).toEqual({
      ok: false,
      errors: {
        full_name: MESSAGES.nameRequired,
        phone: MESSAGES.phoneInvalid,
        email: MESSAGES.emailInvalid,
        visit_date: MESSAGES.visitDate,
        heard_from: MESSAGES.heardFrom,
        consent: MESSAGES.guestConsent,
      },
    });
  });

  it("requires a phone and limits email length", () => {
    const r = checkGuestRegistration({ ...validGuest, phone: "", email: `${"a".repeat(250)}@example.com` }, SUNDAYS);
    expect(r).toEqual({ ok: false, errors: { phone: MESSAGES.phoneRequired, email: MESSAGES.emailInvalid } });
  });
});

describe("contact message checks (F6)", () => {
  const valid = { full_name: "Ravi Test", phone: "", email: "ravi@example.com", message: "Hello", consent: "yes" };

  it("needs a phone or an email", () => {
    expect(checkContactMessage({ ...valid, email: "" })).toEqual({ ok: false, errors: { phone_or_email: MESSAGES.phoneOrEmail } });
    expect(checkContactMessage({ ...valid, email: "", phone: "+91 90000 00002" }).ok).toBe(true);
  });

  it("limits the message to 1000 characters", () => {
    expect(checkContactMessage({ ...valid, message: "a".repeat(1000) }).ok).toBe(true);
    expect(checkContactMessage({ ...valid, message: "a".repeat(1001) })).toEqual({
      ok: false,
      errors: { message: MESSAGES.messageTooLong },
    });
  });

  it("accepts an international number that starts with +", () => {
    expect(checkContactMessage({ ...valid, phone: "+44 20 7946 0000" }).ok).toBe(true);
  });
});

describe("firstName", () => {
  it("takes the first word", () => {
    expect(firstName("  கவியா  Test ")).toBe("கவியா");
  });
});
