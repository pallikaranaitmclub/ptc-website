import { describe, expect, it } from "vitest";
import { directionsUrl, fullAddress, mapEmbedUrl, telUrl, whatsappUrl } from "./links";

const venue = {
  name: "Little Millennium Preschool, Pallikaranai",
  streetAddress: "9-29, 5th Cross Street, Kamakoti Nagar",
  locality: "Pallikaranai",
  city: "Chennai",
  postalCode: "600100",
  country: "IN",
};
const ADDRESS = "9-29, 5th Cross Street, Kamakoti Nagar, Pallikaranai, Chennai 600100";
const ENCODED = "9-29%2C%205th%20Cross%20Street%2C%20Kamakoti%20Nagar%2C%20Pallikaranai%2C%20Chennai%20600100";

describe("link helpers (AC5)", () => {
  it("builds the full street address", () => {
    expect(fullAddress(venue)).toBe(ADDRESS);
  });

  it("builds a wa.me link with the encoded message", () => {
    expect(whatsappUrl("919159981834", "Hi, I would like to visit Pallikaranai Toastmasters Club as a guest.")).toBe(
      "https://wa.me/919159981834?text=Hi%2C%20I%20would%20like%20to%20visit%20Pallikaranai%20Toastmasters%20Club%20as%20a%20guest.",
    );
  });

  it("rejects a WhatsApp number that is not digits only", () => {
    expect(() => whatsappUrl("+91 91599 81834", "Hi")).toThrow(/digits/);
  });

  it("builds a tel: link", () => {
    expect(telUrl("919159981834")).toBe("tel:+919159981834");
  });

  it("builds the Google Maps embed and directions URLs", () => {
    expect(mapEmbedUrl(venue)).toBe(`https://www.google.com/maps?q=${ENCODED}&output=embed`);
    expect(directionsUrl(venue)).toBe(`https://www.google.com/maps/dir/?api=1&destination=${ENCODED}`);
  });
});
