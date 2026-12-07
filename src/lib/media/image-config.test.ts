import { describe, expect, it } from "vitest";
import { imageRemotePatterns, imagesConfig } from "./image-config";

describe("next/image remote patterns (G1)", () => {
  it("allows only the Supabase project's public-media bucket", () => {
    expect(imageRemotePatterns({ NEXT_PUBLIC_SUPABASE_URL: "https://abcd.supabase.co/" }).map(String)).toEqual([
      "https://abcd.supabase.co/storage/v1/object/public/public-media/**",
    ]);
  });
  it("allows nothing without a valid https Supabase URL", () => {
    expect(imageRemotePatterns({})).toEqual([]);
    expect(imageRemotePatterns({ NEXT_PUBLIC_SUPABASE_URL: "http://abcd.supabase.co" })).toEqual([]);
    expect(imageRemotePatterns({ NEXT_PUBLIC_SUPABASE_URL: "not a url" })).toEqual([]);
    expect(imageRemotePatterns({ NEXT_PUBLIC_SUPABASE_URL: "https://abcd.supabase.co/other" })).toEqual([]);
  });
  it("keeps optimized photos only a few minutes, so withdrawn consent takes effect quickly", () => {
    expect(imagesConfig({}).minimumCacheTTL).toBeLessThanOrEqual(300);
  });
});
