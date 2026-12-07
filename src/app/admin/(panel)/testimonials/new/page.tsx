import type { Metadata } from "next";
import Link from "next/link";
import { TestimonialForm } from "@/components/admin/ClubForms";
import { PageHeading, linkClass } from "@/components/admin/ui";
import { saveTestimonial } from "../../../_actions/club";
import { adminPageData } from "../../../_lib";

export const metadata: Metadata = { title: "Add a quote" };

export default async function NewTestimonialPage() {
  const admin = await adminPageData();
  if (!admin) return null;
  const people = await admin.data.listPeople();
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/testimonials" className={linkClass}>
          Back to testimonials
        </Link>
      </p>
      <PageHeading title="Add a quote" />
      <TestimonialForm testimonial={null} action={saveTestimonial} people={people.map((p) => ({ id: p.id, fullName: p.fullName, isPublic: p.consentProfile }))} />
    </div>
  );
}
