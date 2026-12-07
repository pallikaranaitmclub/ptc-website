import type { Metadata } from "next";
import Link from "next/link";
import { NewsletterForm } from "@/components/admin/NewsletterForm";
import { PageHeading, linkClass } from "@/components/admin/ui";
import { adminPageData } from "../../../_lib";

export const metadata: Metadata = { title: "Add an issue" };

export default async function NewIssuePage() {
  const admin = await adminPageData();
  if (!admin) return null;
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/newsletters" className={linkClass}>
          Back to Newsletters
        </Link>
      </p>
      <PageHeading title="Add an issue" intro="The PDF stays private until you turn on Published." />
      <NewsletterForm issue={null} />
    </div>
  );
}
