import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DeleteButton, TestimonialForm } from "@/components/admin/ClubForms";
import { Notice, PageHeading, linkClass } from "@/components/admin/ui";
import { isUuid } from "@/lib/admin/validate";
import { deleteTestimonial, saveTestimonial } from "../../../_actions/club";
import { adminPageData, one } from "../../../_lib";

export const metadata: Metadata = { title: "Edit quote" };

export default async function EditTestimonialPage({ params, searchParams }: PageProps<"/admin/testimonials/[id]">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [testimonial, people] = await Promise.all([admin.data.getTestimonial(id), admin.data.listPeople()]);
  if (!testimonial) notFound();
  const saved = one((await searchParams).saved);
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/testimonials" className={linkClass}>
          Back to testimonials
        </Link>
      </p>
      <PageHeading title={`Quote from ${testimonial.personName ?? "a member"}`} />
      {saved && (
        <Notice tone="ok">
          Saved.{" "}
          <Link href="/testimonials" className={linkClass}>
            See What members say
          </Link>
        </Notice>
      )}
      <TestimonialForm
        key={saved ?? ""}
        testimonial={testimonial}
        action={saveTestimonial}
        people={people.map((p) => ({ id: p.id, fullName: p.fullName, isPublic: p.consentProfile }))}
      />
      <DeleteButton id={testimonial.id} action={deleteTestimonial} what="quote" />
    </div>
  );
}
