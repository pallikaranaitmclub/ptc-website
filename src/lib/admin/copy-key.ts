/**
 * "Copy key" on the two-step setup page: puts the setup key on the
 * clipboard. A browser that refuses, or has no clipboard, gets the line
 * that says how to copy the key by hand. Runs in the browser; it holds
 * nothing and sends nothing.
 */
export type CopyKeyResult = "idle" | "copied" | "failed";

export const COPY_KEY_STATUS: Record<CopyKeyResult, string> = {
  idle: "",
  copied: "Key copied.",
  failed: "Could not copy. Press and hold the key to copy it.",
};

export async function copyKey(value: string, clipboard: Pick<Clipboard, "writeText"> | undefined): Promise<Exclude<CopyKeyResult, "idle">> {
  if (typeof clipboard?.writeText !== "function") return "failed";
  try {
    await clipboard.writeText(value);
    return "copied";
  } catch {
    return "failed";
  }
}
