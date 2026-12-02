import "server-only";
import { headers } from "next/headers";
import { clientIp } from "./ip";
import { formLog } from "./log";
import type { DoorsBackend } from "./backend/types";
import type { PipelineDeps } from "./pipeline";
import { getFormsRuntime } from "./runtime";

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
  return { runtime, ip: clientIp(h), now: new Date(), log: formLog };
}
