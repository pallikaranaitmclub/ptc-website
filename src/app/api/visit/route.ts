import { formLog } from "@/lib/forms/log";
import { getFormsRuntime } from "@/lib/forms/runtime";
import { serverNow } from "@/lib/test-clock";
import { handleVisit, MAX_VISIT_BODY } from "@/lib/visits/record";

/**
 * The visit beacon (src/components/site/VisitBeacon.tsx). Always answers 204
 * with no body, whatever happened: the page never waits on it or sees an
 * error. Every check is in handleVisit (src/lib/visits/record.ts).
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const text = await readCapped(request, MAX_VISIT_BODY + 1);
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
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

/** At most `max` characters of the body, so a huge body is never read whole. */
async function readCapped(request: Request, max: number): Promise<string> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > max * 4) return "";
  const text = await request.text();
  return text.length > max ? text.slice(0, max) : text;
}
