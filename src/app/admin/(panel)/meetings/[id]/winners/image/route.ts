import { getAdminContext } from "@/lib/admin/auth";
import { isUuid } from "@/lib/admin/validate";
import { renderWinners } from "@/lib/flyer/winners-image";
import { winnersFileName } from "@/lib/flyer/winners";
import { getWinnersFlyer } from "@/lib/flyer/winners-load";

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

/** The winners picture (PNG) of one published meeting, for signed-in admins. No winners to show is not found. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const ctx = await getAdminContext();
  if (ctx.state !== "admin" || !isUuid(id)) return notFound();
  const meeting = await ctx.data.getMeeting(id);
  const flyer = meeting?.status === "published" ? await getWinnersFlyer(meeting, ctx.data) : null;
  if (!flyer || flyer.winners.length === 0) return notFound();
  const image = await renderWinners(flyer);
  return new Response(image.body, {
    headers: { "Content-Type": "image/png", "Content-Disposition": `inline; filename="${winnersFileName(flyer.number)}"`, "Cache-Control": "private, no-store" },
  });
}
