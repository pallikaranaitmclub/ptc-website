import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DeleteButton, FaqForm } from "@/components/admin/ClubForms";
import { Notice, PageHeading, linkClass } from "@/components/admin/ui";
import { isUuid } from "@/lib/admin/validate";
import { deleteFaq, saveFaq } from "../../../_actions/club";
import { adminPageData, one } from "../../../_lib";

export const metadata: Metadata = { title: "Edit question" };

export default async function EditFaqPage({ params, searchParams }: PageProps<"/admin/faqs/[id]">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const faq = await admin.data.getFaq(id);
  if (!faq) notFound();
  const saved = one((await searchParams).saved);
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/faqs" className={linkClass}>
          Back to FAQs
        </Link>
      </p>
      <PageHeading title="Edit question" intro={faq.published ? "On the website (New to Toastmasters)." : "Draft: only admins can see this question."} />
      {saved && (
        <Notice tone="ok">
          Saved.{" "}
          <Link href="/new-to-toastmasters" className={linkClass}>
            See New to Toastmasters
          </Link>
        </Notice>
      )}
      <FaqForm key={saved ?? ""} faq={faq} action={saveFaq} />
      <DeleteButton id={faq.id} action={deleteFaq} what="question" />
    </div>
  );
}
