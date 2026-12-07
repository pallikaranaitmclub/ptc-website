import type { Metadata } from "next";
import Link from "next/link";
import { MoveButtons } from "@/components/admin/ClubForms";
import { ButtonLinkTo, EmptyState, Notice, PageHeading, cardClass, linkClass } from "@/components/admin/ui";
import { moveTestimonial } from "../../_actions/club";
import { adminPageData, one } from "../../_lib";

export const metadata: Metadata = { title: "Testimonials" };

export default async function TestimonialsAdminPage({ searchParams }: PageProps<"/admin/testimonials">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const [list, people] = await Promise.all([admin.data.listTestimonials(), admin.data.listPeople()]);
  const shown = new Set(people.filter((p) => p.consentProfile).map((p) => p.id));
  const deleted = one((await searchParams).deleted);
  return (
    <div className="space-y-8">
      <PageHeading
        title="Testimonials"
        intro="Members' own words on the What members say page and the home page, in this order. A quote shows only when the person said yes to it and their own switch is on in People."
        action={<ButtonLinkTo href="/admin/testimonials/new">Add a quote</ButtonLinkTo>}
      />
      {deleted && <Notice tone="ok">Deleted. It is no longer on the website.</Notice>}
      {list.length === 0 ? (
        <EmptyState action={<ButtonLinkTo href="/admin/testimonials/new">Add a quote</ButtonLinkTo>}>No quotes saved yet.</EmptyState>
      ) : (
        <ol className="space-y-3" aria-label="Quotes">
          {list.map((t, i) => {
            const live = t.consent && t.published && shown.has(t.personId);
            const why = !t.consent ? "Not shown: they have not said yes" : !t.published ? "Draft, not on the website" : !shown.has(t.personId) ? "Not shown: their People switch is off" : "On the website";
            return (
              <li key={t.id} className={`${cardClass} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`} data-testid="testimonial-row">
                <div className="min-w-0">
                  <Link href={`/admin/testimonials/${t.id}`} className={`${linkClass} font-heading`}>
                    {t.personName ?? "Unknown person"}
                  </Link>
                  <p className="line-clamp-2 text-small">&ldquo;{t.quote}&rdquo;</p>
                  <p className={`text-small font-semibold ${live ? "text-loyal-blue" : "text-true-maroon"}`}>{why}</p>
                </div>
                <MoveButtons id={t.id} action={moveTestimonial} label={t.personName ?? "quote"} first={i === 0} last={i === list.length - 1} />
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
