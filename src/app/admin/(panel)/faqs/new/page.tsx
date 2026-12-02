import type { Metadata } from "next";
import Link from "next/link";
import { FaqForm } from "@/components/admin/ClubForms";
import { PageHeading, linkClass } from "@/components/admin/ui";
import { saveFaq } from "../../../_actions/club";
import { adminPageData } from "../../../_lib";

export const metadata: Metadata = { title: "Add a question" };

export default async function NewFaqPage() {
  const admin = await adminPageData();
  if (!admin) return null;
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/faqs" className={linkClass}>
          Back to FAQs
        </Link>
      </p>
      <PageHeading title="Add a question" intro="New questions go to the end of the list. Move them on the FAQs page." />
      <FaqForm faq={null} action={saveFaq} />
    </div>
  );
}
