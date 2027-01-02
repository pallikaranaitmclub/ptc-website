import { describe, expect, it, vi } from "vitest";
import { COPY_KEY_STATUS, copyKey } from "./copy-key";

describe("Copy key on the two-step setup page", () => {
  it("copies the key and says so", async () => {
    const writeText = vi.fn(async () => {});
    expect(await copyKey("TESTKEYTESTKEY23", { writeText })).toBe("copied");
    expect(writeText).toHaveBeenCalledExactlyOnceWith("TESTKEYTESTKEY23");
    expect(COPY_KEY_STATUS.copied).toBe("Key copied.");
  });

  it("a refused copy says how to copy by hand", async () => {
    const writeText = vi.fn(async () => {
      throw new DOMException("Write permission denied.", "NotAllowedError");
    });
    expect(await copyKey("TESTKEYTESTKEY23", { writeText })).toBe("failed");
    expect(COPY_KEY_STATUS.failed).toBe("Could not copy. Press and hold the key to copy it.");
  });

  it("a browser with no clipboard says the same", async () => {
    expect(await copyKey("TESTKEYTESTKEY23", undefined)).toBe("failed");
    expect(await copyKey("TESTKEYTESTKEY23", {} as never)).toBe("failed");
  });

  it("nothing is shown before the button is used", () => {
    expect(COPY_KEY_STATUS.idle).toBe("");
  });
});
