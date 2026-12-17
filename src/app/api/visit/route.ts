import { formLog } from "@/lib/forms/log";
import { getFormsRuntime } from "@/lib/forms/runtime";
import { serverNow } from "@/lib/test-clock";
import { MAX_VISIT_BODY_BYTES, readBodyCapped } from "@/lib/visits/body";
import { handleVisit } from "@/lib/visits/record";

/**
 * The visit beacon (src/components/site/VisitBeacon.tsx). Always answers 204
 * with no body, whatever happened: the page never waits on it or sees an
 * error. Every check is in handleVisit (src/lib/visits/record.ts).
 */
export async function POST(request: Request): Promise<Response> {
  try {
    // Read with a byte counter and dropped past the cap; Content-Length is not trusted.
    const text = await readBodyCapped(request.body, MAX_VISIT_BODY_BYTES);
    if (text === null) return noContent();
    let runtime: ReturnType<typeof getFormsRuntime>;
    try {
      runtime = getFormsRuntime();
    } catch {
      runtime = { ok: false, missing: [] };
    }
    await handleVisit(request.headers, text, { runtime, env: process.env, now: serverNow(), log: formLog });
  } catch {
    formLog("error", "visit_failed", { step: "route" });
  }
  return noContent();
}

function noContent(): Response {
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
