import { getAdminContext } from "@/lib/admin/auth";
import { isUuid } from "@/lib/admin/validate";
import { flyerFileName } from "@/lib/flyer/flyer";
import { renderFlyer } from "@/lib/flyer/image";
import { getFlyer } from "@/lib/flyer/load";

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

/** The flyer picture (PNG) of one published meeting, for signed-in admins. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const ctx = await getAdminContext();
  if (ctx.state !== "admin" || !isUuid(id)) return notFound();
  const meeting = await ctx.data.getMeeting(id);
  const flyer = meeting?.status === "published" ? await getFlyer(meeting.number) : null;
  if (!flyer) return notFound();
  const image = await renderFlyer(flyer);
  return new Response(image.body, {
    headers: { "Content-Type": "image/png", "Content-Disposition": `inline; filename="${flyerFileName(flyer.number)}"`, "Cache-Control": "private, no-store" },
  });
}
