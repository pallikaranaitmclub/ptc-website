import "server-only";
import { headers } from "next/headers";
import { after } from "next/server";
import { requestIp } from "./ip";
import { formLog } from "./log";
import type { DoorsBackend } from "./backend/types";
import type { PipelineDeps } from "./pipeline";
import { getFormsRuntime } from "./runtime";
import { serverNow } from "@/lib/test-clock";
import { conversionTracker } from "@/lib/visits/record";
import { guestWelcomeSender } from "@/lib/guests/runtime";

/** What a Server Action needs to run the form pipeline for one request. */
export async function actionDeps(form: string): Promise<PipelineDeps<DoorsBackend>> {
  const h = await headers();
  let runtime: PipelineDeps<DoorsBackend>["runtime"];
  try {
    runtime = getFormsRuntime();
  } catch {
    // Only the fake backend in production throws here; startup refuses that too.
    formLog("error", "backend_refused", { form });
    runtime = { ok: false, missing: [] };
  }
  // Only a header the host sets is trusted; without one the pipeline refuses (ip.ts).
  const ip = requestIp(h, process.env, runtime.ok ? runtime.config.backend : null);
  if (!ip.ok && runtime.ok) formLog("error", "client_ip_unavailable", { form, reason: ip.reason });
  const now = serverNow();
  // A saved form also counts as a conversion in the visitor stats, with the same day's visitor code.
  const track = conversionTracker(h, { runtime, env: process.env, now, log: formLog });
  // The guest form sends the welcome at once. after() keeps the send running
  // past the answer when it is slow, so a claimed welcome is always marked.
  const send = form === "guest_registration" ? guestWelcomeSender() : null;
  const welcome = send
    ? (id: string) => {
        const sending = send(id);
        after(() => sending.then(() => undefined));
        return sending;
      }
    : null;
  return { runtime, ip: ip.ok ? ip.ip : null, now, log: formLog, track, welcome };
}
