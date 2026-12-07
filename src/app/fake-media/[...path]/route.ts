import { FakeStore } from "@/lib/forms/backend/fake";
import { getFormsRuntime } from "@/lib/forms/runtime";
import { MEDIA_LIMITS } from "@/lib/media/files";
import { fakeRead, fakeUpload } from "@/lib/media/fake-storage";
import { serverNow } from "@/lib/test-clock";

/**
 * The fake storage's file addresses, for the browser tests and local runs with
 * PTC_BACKEND=fake only (src/lib/media/fake-storage.ts). With the real
 * database every address here is 404: files then live in Supabase Storage.
 */

function fakeStore(): FakeStore | null {
  try {
    const runtime = getFormsRuntime();
    if (!runtime.ok || runtime.config.backend !== "fake") return null;
    return (runtime.backend as { fakeStore?: FakeStore }).fakeStore ?? null;
  } catch {
    return null;
  }
}

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

async function parts(ctx: RouteContext<"/fake-media/[...path]">): Promise<string[]> {
  return (await ctx.params).path.map((p) => decodeSafe(p));
}

function decodeSafe(p: string): string {
  try {
    return decodeURIComponent(p);
  } catch {
    return "\u0000";
  }
}

/** GET /fake-media/public/public-media/<name> or /fake-media/sign/<bucket>/<name>?token=... */
export async function GET(request: Request, ctx: RouteContext<"/fake-media/[...path]">) {
  const store = fakeStore();
  if (!store) return notFound();
  const [mode, bucket, ...rest] = await parts(ctx);
  if (mode !== "public" && mode !== "sign") return notFound();
  const token = new URL(request.url).searchParams.get("token");
  const file = fakeRead(store.state, { mode, bucket, name: rest.join("/"), token, now: serverNow() });
  if (!file) return notFound();
  return new Response(Buffer.from(file.data, "base64"), {
    headers: {
      "Content-Type": file.content_type ?? "application/octet-stream",
      "Content-Length": String(file.size),
      "Cache-Control": mode === "public" ? `public, max-age=${MEDIA_LIMITS.publicCacheSeconds}` : "private, no-store",
    },
  });
}

/** HEAD for the newsletter file size, like the real storage. */
export async function HEAD(request: Request, ctx: RouteContext<"/fake-media/[...path]">) {
  const res = await GET(request, ctx);
  return new Response(null, { status: res.status, headers: res.headers });
}

/** PUT /fake-media/upload/sign/private-media/<name>?token=...: the browser's upload to a signed URL. */
export async function PUT(request: Request, ctx: RouteContext<"/fake-media/[...path]">) {
  const store = fakeStore();
  if (!store) return notFound();
  const [upload, sign, bucket, ...rest] = await parts(ctx);
  if (upload !== "upload" || sign !== "sign" || bucket !== "private-media") return notFound();
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MEDIA_LIMITS.pdfBytes + 1024 * 1024) return Response.json({ error: "too_large" }, { status: 413 });
  const result = fakeUpload(store, {
    name: rest.join("/"),
    token: new URL(request.url).searchParams.get("token") ?? "",
    bytes,
    contentType: request.headers.get("content-type"),
    cacheControl: request.headers.get("cache-control"),
    now: serverNow(),
  });
  return Response.json(result.status === 200 ? { Key: `private-media/${rest.join("/")}` } : { error: result.message }, { status: result.status });
}
