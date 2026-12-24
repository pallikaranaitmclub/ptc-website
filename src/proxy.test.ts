import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "./proxy";

/**
 * Fix 2: the session cookies the proxy writes when it refreshes a session are
 * HttpOnly and SameSite=Lax, and Secure in production. Runs the real
 * @supabase/ssr client; only Supabase Auth's HTTP replies are stand-ins.
 */

const URL_BASE = "https://exampleref.supabase.co";
const COOKIE = "sb-exampleref-auth-token";
const SUB = "ad000000-0000-4000-8000-000000000001";

const b64url = (v: string) => Buffer.from(v).toString("base64url");
function jwt(payload: Record<string, unknown>): string {
  return `${b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64url(JSON.stringify(payload))}.not-a-real-signature`;
}

const now = () => Math.floor(Date.now() / 1000);
const user = { id: SUB, aud: "authenticated", role: "authenticated", email: "admin.test@example.com", app_metadata: {}, user_metadata: {} };

/** A session whose access token has expired, so getClaims() refreshes it and writes new cookies. */
function expiredSessionCookie(): string {
  const session = {
    access_token: jwt({ sub: SUB, role: "authenticated", exp: now() - 60, aud: "authenticated" }),
    refresh_token: "old-refresh-token-not-real",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: now() - 60,
    user,
  };
  return `base64-${b64url(JSON.stringify(session))}`;
}

function stubAuthServer() {
  const fresh = jwt({ sub: SUB, role: "authenticated", exp: now() + 3600, aud: "authenticated", amr: [{ method: "password", timestamp: now() }] });
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("/auth/v1/token")) {
      return Response.json({ access_token: fresh, refresh_token: "new-refresh-token-not-real", token_type: "bearer", expires_in: 3600, expires_at: now() + 3600, user });
    }
    if (url.includes("/auth/v1/user")) return Response.json(user);
    return new Response("not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function request(): NextRequest {
  return new NextRequest(`http://localhost:3000/admin`, { headers: { cookie: `${COOKIE}=${expiredSessionCookie()}` } });
}

function sessionSetCookies(res: Response): string[] {
  return res.headers.getSetCookie().filter((c) => c.startsWith(COOKIE));
}

beforeEach(() => {
  vi.stubEnv("PTC_BACKEND", "");
  vi.stubEnv("PTC_ADMIN_AUTH", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_BASE);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key-not-real");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("proxy session cookies (fix 2)", () => {
  it("a refreshed session cookie is HttpOnly and SameSite=Lax, path /, not Secure outside production", async () => {
    const fetchMock = stubAuthServer();
    const res = await proxy(request());
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("grant_type=refresh_token"))).toBe(true);
    const cookies = sessionSetCookies(res);
    expect(cookies.length).toBeGreaterThan(0);
    for (const c of cookies) {
      expect(c).toMatch(/;\s*HttpOnly/i);
      expect(c).toMatch(/;\s*SameSite=Lax/i);
      expect(c).toMatch(/;\s*Path=\//i);
      expect(c).not.toMatch(/;\s*Secure/i);
    }
    // signed in, so no redirect to the login page
    expect(res.headers.get("location")).toBeNull();
  });

  it("in production the cookie is also Secure", async () => {
    vi.stubEnv("NODE_ENV", "production");
    stubAuthServer();
    const cookies = sessionSetCookies(await proxy(request()));
    expect(cookies.length).toBeGreaterThan(0);
    for (const c of cookies) {
      expect(c).toMatch(/;\s*HttpOnly/i);
      expect(c).toMatch(/;\s*SameSite=Lax/i);
      expect(c).toMatch(/;\s*Secure/i);
    }
  });
});

describe("R3 meeting and album numbers in the address are never decoded", () => {
  const rewrite = (res: Response) => res.headers.get("x-middleware-rewrite") ?? "";

  it.each(["/meetings/%", "/meetings/%E0%A4%A", "/meetings/%31%30%35", "/meetings/105abc", "/gallery/%", "/gallery/%31"])(
    "%s gets the 404 rewrite without an error or a database call",
    async (path) => {
      const fetchMock = vi.fn(async () => Response.json([]));
      vi.stubGlobal("fetch", fetchMock);
      const res = await proxy(new NextRequest(`http://localhost:3000${path}`));
      expect(rewrite(res)).toContain("/_not-found-meeting");
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});

describe("/gallery/before-we-chartered is a real album, not a meeting number", () => {
  it("goes on to the page; near misses still get the 404 rewrite", async () => {
    const rewrite = (res: Response) => res.headers.get("x-middleware-rewrite") ?? "";
    const ok = await proxy(new NextRequest("http://localhost:3000/gallery/before-we-chartered"));
    expect(rewrite(ok)).toBe("");
    for (const path of ["/gallery/before-we-chartered/x", "/gallery/Before-we-chartered", "/meetings/before-we-chartered"]) {
      expect(rewrite(await proxy(new NextRequest(`http://localhost:3000${path}`)))).toContain("/_not-found-meeting");
    }
  });
});

describe("/table-topics/<n>: only the practice topics 1 to 50 exist", () => {
  const rewrite = (res: Response) => res.headers.get("x-middleware-rewrite") ?? "";

  it.each(["/table-topics/0", "/table-topics/51", "/table-topics/05", "/table-topics/abc", "/table-topics/%35"])("%s gets the 404 rewrite", async (path) => {
    const res = await proxy(new NextRequest(`http://localhost:3000${path}`));
    expect(rewrite(res)).toContain("/_not-found-meeting");
  });

  it.each(["/table-topics/1", "/table-topics/50"])("%s goes on to the page", async (path) => {
    const res = await proxy(new NextRequest(`http://localhost:3000${path}`));
    expect(rewrite(res)).toBe("");
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(res.headers.get("X-Robots-Tag")).toBeNull();
  });
});

describe("A4 /members: signed out goes to the member login page", () => {
  const noStoreAndNoindex = (res: Response) => {
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  };

  it.each(["/members", "/members/anything"])("%s without a session redirects to /members/login, not cached, not indexed", async (path) => {
    const fetchMock = vi.fn(async () => new Response("not found", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await proxy(new NextRequest(`http://localhost:3000${path}?x=1`));
    expect(res.headers.get("location")).toBe("http://localhost:3000/members/login");
    noStoreAndNoindex(res);
  });

  it.each(["/members/login", "/members/password"])("%s is open while signed out, and never cached or indexed", async (path) => {
    const res = await proxy(new NextRequest(`http://localhost:3000${path}`));
    expect(res.headers.get("location")).toBeNull();
    noStoreAndNoindex(res);
  });

  it("/members with a session goes on and the session cookie is refreshed like on /admin", async () => {
    const fetchMock = stubAuthServer();
    const res = await proxy(new NextRequest("http://localhost:3000/members", { headers: { cookie: `${COOKIE}=${expiredSessionCookie()}` } }));
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("grant_type=refresh_token"))).toBe(true);
    expect(res.headers.get("location")).toBeNull();
    expect(sessionSetCookies(res).length).toBeGreaterThan(0);
    noStoreAndNoindex(res);
  });

  it("an admin path still sends a signed-out visitor to /admin/login", async () => {
    const res = await proxy(new NextRequest("http://localhost:3000/admin/people"));
    expect(res.headers.get("location")).toBe("http://localhost:3000/admin/login");
  });

  it("the matcher covers /members and everything under it", async () => {
    const { config } = await import("./proxy");
    expect(config.matcher).toEqual(expect.arrayContaining(["/members", "/members/:path*"]));
  });
});

describe("the agenda page's 404 (meeting agenda, scenario 6)", () => {
  it("a published meeting booked in T360 has no agenda page; one booked on the website goes on", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.endsWith("/rpc/public_meetings")) return Response.json([{ number: 204 }, { number: 206 }]);
        if (url.endsWith("/rpc/public_meeting_agenda")) {
          const { p_number } = JSON.parse(String(init?.body)) as { p_number: number };
          return Response.json(p_number === 206 ? { number: 206, title: "Meeting #206", theme: null, starts_at: "2027-03-07T10:15:00+00:00", ends_at: null, plan: null, slots: [] } : null);
        }
        return new Response("not found", { status: 404 });
      }),
    );
    const rewrite = async (path: string) => (await proxy(new NextRequest(`http://localhost:3000${path}`))).headers.get("x-middleware-rewrite") ?? "";
    expect(await rewrite("/meetings/204/agenda")).toContain("/_not-found-meeting");
    expect(await rewrite("/meetings/206/agenda")).toBe("");
    expect(await rewrite("/meetings/204")).toBe("");
    const { config } = await import("./proxy");
    expect(config.matcher).toContain("/meetings/:number/agenda");
  });

  it("an agenda page comes down once its meeting has ended (ends_at, else starts_at)", async () => {
    const past = { title: "Meeting #210", theme: null, plan: null, slots: [] };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.endsWith("/rpc/public_meetings")) return Response.json([{ number: 210 }, { number: 211 }, { number: 212 }]);
        if (url.endsWith("/rpc/public_meeting_agenda")) {
          const { p_number } = JSON.parse(String(init?.body)) as { p_number: number };
          if (p_number === 210) return Response.json({ ...past, number: 210, starts_at: "2020-01-05T10:15:00+00:00", ends_at: "2020-01-05T12:30:00+00:00" });
          if (p_number === 211) return Response.json({ ...past, number: 211, starts_at: "2020-01-12T10:15:00+00:00", ends_at: null });
          return Response.json({ ...past, number: 212, starts_at: "2099-01-05T10:15:00+00:00", ends_at: "2099-01-05T12:30:00+00:00" });
        }
        return new Response("not found", { status: 404 });
      }),
    );
    vi.resetModules(); // a fresh proxy, so the earlier tests' meeting lists and answers are not kept
    const { proxy: freshProxy } = await import("./proxy");
    const rewrite = async (path: string) => (await freshProxy(new NextRequest(`http://localhost:3000${path}`))).headers.get("x-middleware-rewrite") ?? "";
    expect(await rewrite("/meetings/210/agenda")).toContain("/_not-found-meeting");
    expect(await rewrite("/meetings/211/agenda")).toContain("/_not-found-meeting");
    expect(await rewrite("/meetings/212/agenda")).toBe("");
    expect(await rewrite("/meetings/210")).toBe("");
  });
});
