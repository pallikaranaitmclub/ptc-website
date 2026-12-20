import "server-only";
import { createClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { readAdminAuthConfig } from "@/lib/admin/auth-config";
import { supabaseForRequest } from "@/lib/admin/auth";
import { FAKE_SESSION_COOKIE, fakeSessionUser } from "@/lib/admin/fake-auth";
import type { FakeStore } from "@/lib/forms/backend/fake";
import { DOOR_TIMEOUT_MS, fetchWithTimeout } from "@/lib/forms/backend/supabase";
import { requestIp } from "@/lib/forms/ip";
import { formLog } from "@/lib/forms/log";
import { getFormsRuntime } from "@/lib/forms/runtime";
import { serverNow } from "@/lib/test-clock";
import { ballotJar, ballotKey } from "./ballot";
import { FakeRoomGate, FakeRoomSession } from "./fake";
import type { RoomDeps } from "./room-pipeline";
import { SupabaseRoomGate, SupabaseRoomSession } from "./supabase";
import type { RoomGateDoors, RoomSessionDoors } from "./types";

/**
 * Where the feedback and voting doors come from for one request: the guest
 * doors from the forms runtime (gate secret, anon key, Turnstile), and the
 * signed-in login's doors from the same session cookies as the member and
 * admin pages (src/lib/members/auth.ts). The fake store and fake sign-in in
 * tests and local runs; refused in production like the rest.
 */

const KEY = Symbol.for("ptc.feedback.gate");
type Holder = { [KEY]?: { url: string; doors: RoomGateDoors } };

/** The guest doors and what they need, or ok false when the forms are not set up. */
export function roomGate(): RoomDeps["gate"] {
  let runtime: ReturnType<typeof getFormsRuntime>;
  try {
    runtime = getFormsRuntime();
  } catch {
    return { ok: false };
  }
  if (!runtime.ok) return { ok: false };
  const { config } = runtime;
  let doors: RoomGateDoors;
  if (config.backend === "fake") {
    const store = (runtime.backend as { fakeStore?: FakeStore }).fakeStore;
    if (!store) return { ok: false };
    doors = new FakeRoomGate(store, config.gateSecret, () => serverNow());
  } else {
    const holder = globalThis as Holder;
    const url = config.supabase!.url;
    if (holder[KEY]?.url !== url) {
      const client = createClient(url, config.supabase!.anonKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: { fetch: fetchWithTimeout(DOOR_TIMEOUT_MS) },
      });
      holder[KEY] = { url, doors: new SupabaseRoomGate(client) };
    }
    doors = holder[KEY]!.doors;
  }
  return { ok: true, gateSecret: config.gateSecret, ipHashSalt: config.ipHashSalt, verifyTurnstile: runtime.verifyTurnstile, doors };
}

export type RoomSession =
  | { state: "not_configured" }
  | { state: "signed_out" }
  | { state: "unavailable" }
  | { state: "signed_in"; userId: string; doors: RoomSessionDoors };

/** The signed-in login's own doors (a member, the TMOD or an admin; the database decides what each may do). */
export async function roomSession(): Promise<RoomSession> {
  await connection();
  let cfg: ReturnType<typeof readAdminAuthConfig>;
  try {
    cfg = readAdminAuthConfig(process.env);
  } catch {
    formLog("error", "room_auth_refused", {});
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
    return { state: "signed_in", userId: user.id, doors: new FakeRoomSession(store, user.id, () => serverNow()) };
  }
  try {
    const supabase = await supabaseForRequest(cfg);
    const { data, error } = await supabase.auth.getClaims();
    const sub = data?.claims?.sub;
    if (error || typeof sub !== "string") return { state: "signed_out" };
    return { state: "signed_in", userId: sub, doors: new SupabaseRoomSession(supabase) };
  } catch {
    formLog("error", "room_session_failed", {});
    return { state: "unavailable" };
  }
}

/** A signed-in member who votes as themselves, or null (a guest, or a login with no person). */
export async function roomMember(): Promise<RoomSessionDoors | null> {
  const s = await roomSession();
  if (s.state !== "signed_in") return null;
  try {
    return (await s.doors.isLinkedMember()) ? s.doors : null;
  } catch {
    return null;
  }
}

/** Everything a /m/<code> Server Action needs for one request. */
export async function roomDeps(code: string): Promise<RoomDeps> {
  const gate = roomGate();
  const h = await headers();
  let backend: "fake" | "supabase" | null = null;
  try {
    const runtime = getFormsRuntime();
    backend = runtime.ok ? runtime.config.backend : null;
  } catch {
    backend = null;
  }
  const ip = requestIp(h, process.env, backend);
  if (!ip.ok && gate.ok) formLog("error", "client_ip_unavailable", { form: "room", reason: ip.reason });
  const store = await cookies();
  const key = gate.ok ? ballotKey(gate.gateSecret) : null;
  return { gate, member: await roomMember(), ip: ip.ok ? ip.ip : null, ballot: ballotJar(code, store, key), log: formLog };
}
