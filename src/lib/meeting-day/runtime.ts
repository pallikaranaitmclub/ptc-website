import "server-only";
import { createClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { readAdminAuthConfig } from "@/lib/admin/auth-config";
import { supabaseForRequest } from "@/lib/admin/auth";
import { FAKE_SESSION_COOKIE, fakeSessionUser } from "@/lib/admin/fake-auth";
import { roomMember } from "@/lib/feedback/runtime";
import type { FakeStore } from "@/lib/forms/backend/fake";
import { DOOR_TIMEOUT_MS, fetchWithTimeout } from "@/lib/forms/backend/supabase";
import { requestIp } from "@/lib/forms/ip";
import { formLog } from "@/lib/forms/log";
import { getFormsRuntime } from "@/lib/forms/runtime";
import { serverNow } from "@/lib/test-clock";
import type { CheckInDeps } from "./check-in";
import { FakeDayGate, FakeDaySession } from "./fake";
import { SupabaseDayGate, SupabaseDaySession } from "./supabase";
import type { DayGateDoors, DaySessionDoors } from "./types";

/**
 * Where the meeting-day doors come from for one request, the same way as the
 * feedback doors (src/lib/feedback/runtime.ts): the guest door from the forms
 * runtime, and the signed-in login's doors from the session cookies. The fake
 * store and fake sign-in in tests and local runs.
 */

const KEY = Symbol.for("ptc.meeting-day.gate");
type Holder = { [KEY]?: { url: string; doors: DayGateDoors } };

export function dayGate(): CheckInDeps["gate"] {
  let runtime: ReturnType<typeof getFormsRuntime>;
  try {
    runtime = getFormsRuntime();
  } catch {
    return { ok: false };
  }
  if (!runtime.ok) return { ok: false };
  const { config } = runtime;
  let doors: DayGateDoors;
  if (config.backend === "fake") {
    const store = (runtime.backend as { fakeStore?: FakeStore }).fakeStore;
    if (!store) return { ok: false };
    doors = new FakeDayGate(store, config.gateSecret, () => serverNow());
  } else {
    const holder = globalThis as Holder;
    const url = config.supabase!.url;
    if (holder[KEY]?.url !== url) {
      const client = createClient(url, config.supabase!.anonKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: { fetch: fetchWithTimeout(DOOR_TIMEOUT_MS) },
      });
      holder[KEY] = { url, doors: new SupabaseDayGate(client) };
    }
    doors = holder[KEY]!.doors;
  }
  return { ok: true, gateSecret: config.gateSecret, ipHashSalt: config.ipHashSalt, verifyTurnstile: runtime.verifyTurnstile, doors };
}

export type DaySession =
  | { state: "not_configured" }
  | { state: "signed_out" }
  | { state: "unavailable" }
  | { state: "signed_in"; userId: string; doors: DaySessionDoors };

/** The signed-in login's own meeting-day doors (a member, a role holder, the TMOD or an admin). */
export async function daySession(): Promise<DaySession> {
  await connection();
  let cfg: ReturnType<typeof readAdminAuthConfig>;
  try {
    cfg = readAdminAuthConfig(process.env);
  } catch {
    formLog("error", "day_auth_refused", {});
    return { state: "not_configured" };
  }
  if (!cfg) return { state: "not_configured" };
  if (cfg.kind === "fake") {
    let store: FakeStore | undefined;
    try {
      const runtime = getFormsRuntime();
      store = runtime.ok && runtime.config.backend === "fake" ? (runtime.backend as { fakeStore?: FakeStore }).fakeStore : undefined;
    } catch {
      store = undefined;
    }
    if (!store) return { state: "not_configured" };
    const user = fakeSessionUser(cfg.signingKey, (await cookies()).get(FAKE_SESSION_COOKIE)?.value);
    if (!user) return { state: "signed_out" };
    return { state: "signed_in", userId: user.id, doors: new FakeDaySession(store, user.id, () => serverNow()) };
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { data, error } = await supabase.auth.getClaims();
    const sub = data?.claims?.sub;
    if (error || typeof sub !== "string") return { state: "signed_out" };
    return { state: "signed_in", userId: sub, doors: new SupabaseDaySession(supabase) };
  } catch {
    formLog("error", "day_session_failed", {});
    return { state: "unavailable" };
  }
}

/** The signed-in login's doors, or null. */
export async function dayDoors(): Promise<DaySessionDoors | null> {
  const s = await daySession();
  return s.state === "signed_in" ? s.doors : null;
}

/** Everything the check-in Server Actions need for one request. */
export async function checkInDeps(): Promise<CheckInDeps> {
  const gate = dayGate();
  const h = await headers();
  let backend: "fake" | "supabase" | null = null;
  try {
    const runtime = getFormsRuntime();
    backend = runtime.ok ? runtime.config.backend : null;
  } catch {
    backend = null;
  }
  const ip = requestIp(h, process.env, backend);
  if (!ip.ok && gate.ok) formLog("error", "client_ip_unavailable", { form: "room_check_in", reason: ip.reason });
  // A member checks in as themselves only when their login is linked to a member.
  const member = (await roomMember()) ? await dayDoors() : null;
  return { gate, member, ip: ip.ok ? ip.ip : null, log: formLog };
}
