/**
 * One run of the Thursday flyer email (src/app/api/cron/flyer/route.ts). The
 * database picks the next published meeting within 7 days and claims it, so
 * its flyer is emailed at most once; a failed send is marked and the later
 * run that day tries again. Logs hold outcomes and short codes only.
 */
import type { FormLogger } from "@/lib/forms/log";
import type { MailTransport } from "@/lib/forms/mail";
import { sendErrorCode } from "@/lib/weekly/job";
import { flyerEmail, flyerFileName, type Flyer } from "./flyer";

export type FlyerClaim = { status: "off" | "no_meeting" | "already_sent" } | { status: "send"; to: string; meetingId: string; number: number };

export interface FlyerStore {
  claim(): Promise<FlyerClaim>;
  mark(meetingNumber: number, ok: boolean, code: string | null): Promise<void>;
}

export type FlyerOutcome = "off" | "no_meeting" | "already_sent" | "sent" | "failed" | "not_configured";

/** The email with the picture attached, to one address. */
export async function sendFlyer(deps: {
  mail: MailTransport;
  from: string;
  to: string;
  flyer: Flyer;
  png: (f: Flyer) => Promise<Buffer>;
  pageUrl: string;
}): Promise<void> {
  const { mail, from, to, flyer, png, pageUrl } = deps;
  const content = (await png(flyer)).toString("base64");
  await mail.send({ from, to, ...flyerEmail(flyer, pageUrl), attachments: [{ filename: flyerFileName(flyer.number), content }] });
}

export async function runFlyerJob(deps: {
  store: FlyerStore;
  mail: MailTransport | null;
  from: string | null;
  siteUrl: string | null;
  load: (meetingNumber: number) => Promise<Flyer | null>;
  png: (f: Flyer) => Promise<Buffer>;
  log: FormLogger;
}): Promise<FlyerOutcome> {
  const { store, mail, from, siteUrl, load, png, log } = deps;
  const end = (outcome: FlyerOutcome, code?: string) => {
    log(outcome === "failed" || outcome === "not_configured" ? "error" : "info", "flyer_run", { outcome, ...(code ? { code } : {}) });
    return outcome;
  };
  // Checked before the claim, so a meeting is never used up by a run that cannot send.
  if (!mail || !from || !siteUrl) return end("not_configured");
  const claim = await store.claim();
  if (claim.status !== "send") return end(claim.status);
  let code: string | null = "flyer_unreadable";
  try {
    const flyer = await load(claim.number);
    if (flyer) {
      code = "flyer_image";
      const bytes = await png(flyer);
      code = null;
      await sendFlyer({ mail, from, to: claim.to, flyer, png: async () => bytes, pageUrl: `${siteUrl}/admin/meetings/${claim.meetingId}/flyer` });
    }
  } catch (e) {
    code ??= sendErrorCode(e);
  }
  // Outside the try: an email that left is never marked failed.
  await store.mark(claim.number, code === null, code);
  return code === null ? end("sent") : end("failed", code);
}
